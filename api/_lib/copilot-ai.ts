import type { SupabaseClient } from '@supabase/supabase-js';
import { AI_PROVIDERS } from './ai-providers';
import { decryptSecret } from './crypto';

export interface ResolvedAiCredential {
  providerKey: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  type: 'openai' | 'claude';
}

export interface AiOverrideInput {
  provider?: unknown;
  baseUrl?: unknown;
  apiKey?: unknown;
  model?: unknown;
}

export function sanitizePiiText(raw: string, maxChars = 24000): string {
  return String(raw || '')
    .replace(/\b\d{17}[\dXx]\b/g, '[证件号已脱敏]')
    .replace(/\b(?:\+?86[- ]?)?1[3-9]\d{9}\b/g, '[手机号已脱敏]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[邮箱已脱敏]')
    .slice(0, maxChars);
}

export function summarizeResumeForAi(profile: unknown): string {
  if (!profile || typeof profile !== 'object') return '';
  const clone = structuredClone(profile) as Record<string, unknown>;
  const stripSections: Array<[string, string[]]> = [
    ['personal', ['phoneNumber', 'alternatePhone', 'email', 'alternateEmail', 'wechatId', 'idNumber', 'passportNumber']],
    ['contactAndLocation', ['currentAddressLine1', 'currentAddressLine2', 'permanentAddress', 'emergencyContactName', 'emergencyContactPhone']],
    ['identityAndAuthorization', ['idNumber', 'passportNumber', 'socialSecurityNumber']],
  ];
  for (const [section, keys] of stripSections) {
    const target = clone[section];
    if (target && typeof target === 'object' && !Array.isArray(target)) {
      for (const k of keys) delete (target as Record<string, unknown>)[k];
    }
  }
  const pruneEmpty = (val: unknown): unknown => {
    if (typeof val === 'string') return val.trim() ? sanitizePiiText(val.trim(), 1200) : undefined;
    if (Array.isArray(val)) {
      const items = val.map(pruneEmpty).filter((item) => item !== undefined);
      return items.length ? items : undefined;
    }
    if (val && typeof val === 'object') {
      const entries = Object.entries(val as Record<string, unknown>)
        .map(([k, v]) => [k, pruneEmpty(v)] as const)
        .filter(([, v]) => v !== undefined);
      return entries.length ? Object.fromEntries(entries) : undefined;
    }
    return val ?? undefined;
  };
  const compact = pruneEmpty(clone);
  return compact ? JSON.stringify(compact) : '';
}

export function extractJsonFromModelText(text: string): Record<string, unknown> {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1] ?? text;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('AI 未返回有效 JSON 对象');
  }
  return JSON.parse(candidate.slice(start, end + 1)) as Record<string, unknown>;
}

export async function resolveUserAiCredential(
  service: SupabaseClient,
  userId: string,
  override?: AiOverrideInput | null,
): Promise<ResolvedAiCredential> {
  if (override && typeof override.apiKey === 'string' && override.apiKey.trim()) {
    const providerKey = typeof override.provider === 'string' && override.provider in AI_PROVIDERS
      ? override.provider
      : 'custom';
    const preset = AI_PROVIDERS[providerKey];
    const rawBaseUrl = typeof override.baseUrl === 'string' && override.baseUrl.trim()
      ? override.baseUrl.trim().replace(/\/+$/, '').replace(/\/chat\/completions$/i, '')
      : preset?.baseUrl ?? 'https://api.deepseek.com/v1';
    const parsedUrl = new URL(rawBaseUrl);
    if (parsedUrl.protocol !== 'https:') {
      throw new Error('AI Base URL 必须使用 HTTPS');
    }
    return {
      providerKey,
      baseUrl: rawBaseUrl,
      apiKey: override.apiKey.trim(),
      model: (typeof override.model === 'string' && override.model.trim()) || preset?.model || 'deepseek-chat',
      type: preset?.type === 'claude' || parsedUrl.hostname.includes('anthropic.com') ? 'claude' : 'openai',
    };
  }

  const { data: encryptedRows } = await service
    .from('ai_credentials')
    .select('provider,encrypted_secret,model')
    .eq('user_id', userId)
    .order('updated_at', { ascending: false })
    .limit(3);

  if (encryptedRows?.length) {
    for (const row of encryptedRows) {
      const preset = AI_PROVIDERS[row.provider];
      if (!preset) continue;
      try {
        const apiKey = await decryptSecret(row.encrypted_secret);
        if (apiKey.trim()) {
          return {
            providerKey: row.provider,
            baseUrl: preset.baseUrl,
            apiKey: apiKey.trim(),
            model: row.model?.trim() || preset.model,
            type: preset.type ?? 'openai',
          };
        }
      } catch {
        // Continue trying fallback credentials if master key rotated
      }
    }
  }

  const { data: legacyRows } = await service
    .from('user_api_keys')
    .select('provider,api_key')
    .eq('user_id', userId)
    .order('updated_at', { ascending: false })
    .limit(3);

  if (legacyRows?.length) {
    for (const row of legacyRows) {
      const preset = AI_PROVIDERS[row.provider];
      if (preset && typeof row.api_key === 'string' && row.api_key.trim()) {
        return {
          providerKey: row.provider,
          baseUrl: preset.baseUrl,
          apiKey: row.api_key.trim(),
          model: preset.model,
          type: preset.type ?? 'openai',
        };
      }
    }
  }

  if (process.env.DEEPSEEK_API_KEY?.trim()) {
    return {
      providerKey: 'deepseek',
      baseUrl: AI_PROVIDERS.deepseek.baseUrl,
      apiKey: process.env.DEEPSEEK_API_KEY.trim(),
      model: AI_PROVIDERS.deepseek.model,
      type: 'openai',
    };
  }

  throw new Error('NO_AI_CREDENTIAL');
}

export async function invokeChatCompletion(
  credential: ResolvedAiCredential,
  systemPrompt: string,
  userPrompt: string,
  options: { temperature?: number; maxTokens?: number; jsonMode?: boolean } = {},
): Promise<string> {
  const temperature = options.temperature ?? 0.2;
  const maxTokens = options.maxTokens ?? 2400;

  if (credential.type === 'claude') {
    const upstream = await fetch(`${credential.baseUrl}/v1/messages`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': credential.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: credential.model,
        max_tokens: maxTokens,
        temperature,
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }],
      }),
    });
    if (!upstream.ok) {
      throw new Error(`AI 服务请求失败 (${upstream.status})`);
    }
    const payload = await upstream.json() as { content?: Array<{ text?: string }> };
    const text = payload.content?.map((item) => item.text ?? '').join('\n').trim() ?? '';
    if (!text) throw new Error('AI 返回内容为空');
    return text;
  }

  const body: Record<string, unknown> = {
    model: credential.model,
    temperature,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
  };

  if (credential.providerKey === 'minimax') {
    body.max_completion_tokens = Math.min(maxTokens, 2048);
    if (/^minimax-m3$/i.test(credential.model)) {
      body.thinking = { type: 'disabled' };
    }
  } else {
    body.max_tokens = maxTokens;
  }

  if (options.jsonMode && ['deepseek', 'openai', 'qwen', 'kimi'].includes(credential.providerKey)) {
    body.response_format = { type: 'json_object' };
  }

  const endpoint = credential.baseUrl.endsWith('/chat/completions')
    ? credential.baseUrl
    : `${credential.baseUrl.replace(/\/+$/, '')}/chat/completions`;

  const upstream = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${credential.apiKey}`,
    },
    body: JSON.stringify(body),
  });

  if (!upstream.ok) {
    throw new Error(`AI 服务请求失败 (${upstream.status})`);
  }

  const payload = await upstream.json() as { choices?: Array<{ message?: { content?: string } }> };
  const text = payload.choices?.[0]?.message?.content?.trim() ?? '';
  if (!text) throw new Error('AI 返回内容为空');
  return text;
}
