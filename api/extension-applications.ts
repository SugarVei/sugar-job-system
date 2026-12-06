import { getServiceSupabase, requireUserOrDevice } from './_lib/auth';
import { handleOptions, json } from './_lib/cors';

export const config = { runtime: 'edge' };

const ALLOWED_STATUS = new Set([
  '待投递',
  '已投递',
  '在线测评',
  'AI面',
  'HR面',
  '一面',
  '二面',
  'Offer',
  '已拒绝',
  '已放弃',
  '人才库',
  '待跟进',
]);

function todayBeijingDate(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export default async function handler(request: Request) {
  if (request.method === 'OPTIONS') return handleOptions(request);
  if (request.method !== 'POST') return json(request, { error: 'Method not allowed' }, 405);

  try {
    const auth = await requireUserOrDevice(request, 'run:write');
    const userId = auth.user.id;
    const service = getServiceSupabase();
    const body = await request.json() as Record<string, unknown>;
    const action = typeof body.action === 'string' ? body.action : 'upsert_application';

    if (action === 'dismiss_lead') {
      const applicationId = typeof body.applicationId === 'string' ? body.applicationId.trim() : '';
      if (!applicationId) return json(request, { error: '缺少待处理记录 ID' }, 400);

      if (body.hardDelete === true) {
        await service
          .from('applications')
          .delete()
          .eq('id', applicationId)
          .eq('user_id', userId)
          .eq('status', '待投递');
      } else {
        await service
          .from('applications')
          .update({ status: '已放弃' })
          .eq('id', applicationId)
          .eq('user_id', userId);
      }
      return json(request, { ok: true });
    }

    const companyName = String(body.companyName ?? '').trim().slice(0, 120);
    const positionName = String(body.positionName ?? '').trim().slice(0, 120) || '网申投递岗位';
    if (!companyName) {
      return json(request, { error: '请填写公司名称后再记录投递' }, 400);
    }

    const requestedStatus = typeof body.status === 'string' && ALLOWED_STATUS.has(body.status)
      ? body.status
      : '已投递';
    const jobUrl = typeof body.jobUrl === 'string' && /^https?:\/\//i.test(body.jobUrl.trim())
      ? body.jobUrl.trim().slice(0, 1000)
      : null;
    const city = typeof body.city === 'string' && body.city.trim() ? body.city.trim().slice(0, 80) : null;
    const channel = typeof body.channel === 'string' && body.channel.trim() ? body.channel.trim().slice(0, 80) : '插件辅助网申';
    const resumeId = typeof body.resumeId === 'string' && /^[0-9a-f-]{36}$/i.test(body.resumeId.trim())
      ? body.resumeId.trim()
      : null;
    const referralCode = typeof body.referralCode === 'string' && body.referralCode.trim()
      ? body.referralCode.trim().slice(0, 80)
      : null;
    const jdText = typeof body.jdText === 'string' && body.jdText.trim()
      ? body.jdText.trim().slice(0, 15_000)
      : null;
    const rawNotes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 2000) : '';
    const mergedNotes = [
      referralCode ? `使用内推码：${referralCode}` : '',
      rawNotes,
    ].filter(Boolean).join('\n') || null;

    // Ensure or link company_id in public.companies
    let companyId: string | null = null;
    const { data: existingCompany } = await service
      .from('companies')
      .select('id')
      .eq('user_id', userId)
      .ilike('company_name', companyName)
      .limit(1)
      .maybeSingle();

    if (existingCompany?.id) {
      companyId = existingCompany.id;
    } else if (requestedStatus === '已投递') {
      const { data: createdCompany } = await service
        .from('companies')
        .insert({
          user_id: userId,
          company_name: companyName,
          city,
          website: jobUrl ? new URL(jobUrl).origin : null,
        })
        .select('id')
        .maybeSingle();
      companyId = createdCompany?.id ?? null;
    }

    const applicationId = typeof body.applicationId === 'string' && /^[0-9a-f-]{36}$/i.test(body.applicationId.trim())
      ? body.applicationId.trim()
      : '';

    let targetId = applicationId;
    if (!targetId && jobUrl) {
      const { data: queuedByUrl } = await service
        .from('applications')
        .select('id')
        .eq('user_id', userId)
        .eq('status', '待投递')
        .eq('job_url', jobUrl)
        .limit(1)
        .maybeSingle();
      if (queuedByUrl?.id) targetId = queuedByUrl.id;
    }

    const applyDate = requestedStatus === '已投递' ? todayBeijingDate() : null;

    if (targetId) {
      const updatePayload: Record<string, unknown> = {
        company_name: companyName,
        position_name: positionName,
        status: requestedStatus,
        channel,
      };
      if (companyId) updatePayload.company_id = companyId;
      if (applyDate) updatePayload.apply_date = applyDate;
      if (city) updatePayload.city = city;
      if (jobUrl) updatePayload.job_url = jobUrl;
      if (resumeId) updatePayload.resume_id = resumeId;
      if (jdText) updatePayload.jd_text = jdText;
      if (mergedNotes) updatePayload.notes = mergedNotes;

      const { data: updated, error } = await service
        .from('applications')
        .update(updatePayload)
        .eq('id', targetId)
        .eq('user_id', userId)
        .select('id,company_name,position_name,status,apply_date,job_url')
        .single();

      if (error) throw error;
      return json(request, { ok: true, application: updated, mode: 'updated' });
    }

    const { data: created, error } = await service
      .from('applications')
      .insert({
        user_id: userId,
        company_id: companyId,
        company_name: companyName,
        position_name: positionName,
        city,
        channel,
        apply_date: applyDate,
        status: requestedStatus,
        job_url: jobUrl,
        resume_id: resumeId,
        jd_text: jdText,
        notes: mergedNotes,
        priority: 'normal',
      })
      .select('id,company_name,position_name,status,apply_date,job_url')
      .single();

    if (error) throw error;
    return json(request, { ok: true, application: created, mode: 'inserted' }, 201);
  } catch (error) {
    const unauthorized = error instanceof Error && /Unauthorized/.test(error.message);
    return json(
      request,
      { error: unauthorized ? 'Unauthorized' : '保存投递记录失败' },
      unauthorized ? 401 : 503,
    );
  }
}
