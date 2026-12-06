import { getServiceSupabase, requireUserOrDevice } from './_lib/auth';
import { handleOptions, json } from './_lib/cors';
import { AI_PROVIDERS } from './_lib/ai-providers';

export const config = { runtime: 'edge' };

export default async function handler(request: Request) {
  if (request.method === 'OPTIONS') return handleOptions(request);
  if (request.method !== 'GET') return json(request, { error: 'Method not allowed' }, 405);

  try {
    const auth = await requireUserOrDevice(request);
    const userId = auth.user.id;
    const service = getServiceSupabase();
    const url = new URL(request.url);
    const downloadResumeId = url.searchParams.get('downloadResumeId')?.trim();

    if (downloadResumeId) {
      const { data: resumeRow } = await service
        .from('resumes')
        .select('id,resume_name,user_id')
        .eq('id', downloadResumeId)
        .eq('user_id', userId)
        .maybeSingle();

      if (!resumeRow) {
        return json(request, { error: '未找到对应的云端简历' }, 404);
      }

      const { data: fileRow } = await service
        .from('resume_files')
        .select('id,file_name,file_path,size,created_at')
        .eq('user_id', userId)
        .eq('resume_id', downloadResumeId)
        .eq('kind', 'resume')
        .not('file_path', 'is', null)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!fileRow?.file_path) {
        return json(request, { error: '该简历尚未上传 PDF/DOCX 附件，请先在 Sugar「简历库」上传附件' }, 404);
      }

      const { data: signed, error: signError } = await service.storage
        .from('resumes')
        .createSignedUrl(fileRow.file_path, 180);

      if (signError || !signed?.signedUrl) {
        return json(request, { error: '生成简历下载签名链接失败' }, 502);
      }

      return json(request, {
        resumeId: resumeRow.id,
        resumeName: resumeRow.resume_name,
        fileName: fileRow.file_name,
        size: fileRow.size ?? null,
        signedUrl: signed.signedUrl,
      });
    }

    const [
      profileRes,
      resumesRes,
      resumeFilesRes,
      privateCodesRes,
      sharedCodesRes,
      queuedAppsRes,
      historyAppsRes,
      aiCredRes,
      legacyKeyRes,
    ] = await Promise.all([
      service
        .from('autofill_profiles')
        .select('id,profile,revision,schema_version,sync_scope,updated_at')
        .eq('user_id', userId)
        .maybeSingle(),
      service
        .from('resumes')
        .select('id,resume_name,target_position,file_url,notes,updated_at')
        .eq('user_id', userId)
        .order('updated_at', { ascending: false })
        .limit(30),
      service
        .from('resume_files')
        .select('id,resume_id,file_name,file_path,size,kind,created_at')
        .eq('user_id', userId)
        .eq('kind', 'resume')
        .order('created_at', { ascending: false })
        .limit(60),
      service
        .from('referral_codes')
        .select('id,company_name,position_name,referral_code,status,notes,updated_at')
        .eq('user_id', userId)
        .neq('status', '已使用')
        .order('updated_at', { ascending: false })
        .limit(150),
      service
        .from('shared_referral_codes')
        .select('id,company_name,referral_code,status,notes,updated_at')
        .neq('status', '已失效')
        .order('updated_at', { ascending: false })
        .limit(200),
      service
        .from('applications')
        .select('id,company_name,position_name,city,channel,salary_range,job_url,resume_id,jd_text,jd_keywords,match_score,match_summary,notes,priority,status,updated_at')
        .eq('user_id', userId)
        .eq('status', '待投递')
        .order('match_score', { ascending: false, nullsFirst: false })
        .order('updated_at', { ascending: false })
        .limit(50),
      service
        .from('applications')
        .select('id,company_name,position_name,city,channel,status,apply_date,job_url,resume_id,updated_at')
        .eq('user_id', userId)
        .neq('status', '待投递')
        .order('updated_at', { ascending: false })
        .limit(180),
      service
        .from('ai_credentials')
        .select('provider,model,last4,updated_at')
        .eq('user_id', userId)
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      service
        .from('user_api_keys')
        .select('provider,updated_at')
        .eq('user_id', userId)
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    if (auth.device?.deviceId) {
      await service
        .from('extension_devices')
        .update({
          last_seen_at: new Date().toISOString(),
          last_sync_revision: profileRes.data?.revision ?? null,
        })
        .eq('id', auth.device.deviceId);
    }

    const latestFileByResume = new Map<string, { id: string; file_name: string; size: number | null; has_blob: boolean }>();
    for (const file of resumeFilesRes.data ?? []) {
      if (!latestFileByResume.has(file.resume_id)) {
        latestFileByResume.set(file.resume_id, {
          id: file.id,
          file_name: file.file_name,
          size: file.size ?? null,
          has_blob: Boolean(file.file_path),
        });
      }
    }

    const resumes = (resumesRes.data ?? []).map((item) => ({
      ...item,
      latest_file: latestFileByResume.get(item.id) ?? null,
    }));

    const referralCodes = [
      ...(privateCodesRes.data ?? []).map((row) => ({
        company_name: row.company_name,
        position_name: row.position_name ?? null,
        referral_code: row.referral_code,
        status: row.status,
        notes: row.notes ?? null,
        scope: 'private' as const,
      })),
      ...(sharedCodesRes.data ?? []).map((row) => ({
        company_name: row.company_name,
        position_name: null,
        referral_code: row.referral_code,
        status: row.status,
        notes: row.notes ?? null,
        scope: 'shared' as const,
      })),
    ];

    const configuredProvider = aiCredRes.data?.provider
      ?? legacyKeyRes.data?.provider
      ?? (process.env.DEEPSEEK_API_KEY ? 'deepseek' : null);

    return json(request, {
      user: { id: userId, email: auth.user.email ?? null },
      autofillProfile: profileRes.data ?? null,
      resumes,
      referralCodes,
      queuedJobs: queuedAppsRes.data ?? [],
      appliedHistory: historyAppsRes.data ?? [],
      cloudAi: {
        configured: Boolean(configuredProvider && configuredProvider in AI_PROVIDERS),
        provider: configuredProvider,
        model: aiCredRes.data?.model ?? (configuredProvider ? AI_PROVIDERS[configuredProvider]?.model ?? null : null),
      },
      cloudSearch: {
        tavilyConfigured: Boolean(process.env.TAVILY_API_KEY),
        serperConfigured: Boolean(process.env.SERPER_API_KEY),
      },
    });
  } catch (error) {
    const unauthorized = error instanceof Error && /Unauthorized/.test(error.message);
    return json(
      request,
      { error: unauthorized ? 'Unauthorized' : '同步云端上下文失败' },
      unauthorized ? 401 : 503,
    );
  }
}
