export const AI_PROVIDERS: Record<string, { baseUrl: string; model: string; type?: 'openai' | 'claude' }> = {
  deepseek: { baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', type: 'openai' },
  openai: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', type: 'openai' },
  kimi: { baseUrl: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k', type: 'openai' },
  qwen: { baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus', type: 'openai' },
  minimax: { baseUrl: 'https://api.minimaxi.com/v1', model: 'MiniMax-M2.5', type: 'openai' },
  gemini: { baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.5-flash', type: 'openai' },
  zhipu: { baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4-flash', type: 'openai' },
  doubao: { baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', model: 'doubao-seed-1-6-250615', type: 'openai' },
  claude: { baseUrl: 'https://api.anthropic.com', model: 'claude-haiku-4-5-20251001', type: 'claude' },
};
export function isAiProvider(value: string) { return value in AI_PROVIDERS; }
