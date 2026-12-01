import { verifyCatalogSignature } from './feishu-signature';

export async function handleRecruitmentWrite(request: Request, url: string, serviceKey: string) {
  const reply = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'no-store' } });
  if (request.method !== 'POST') return reply({ error: 'METHOD' }, 405);
  if (Number(request.headers.get('content-length')) > 1_600_000) return reply({ error: 'PAYLOAD_TOO_LARGE' }, 413);
  const body = await request.text();
  if (new TextEncoder().encode(body).length > 1_600_000) return reply({ error: 'PAYLOAD_TOO_LARGE' }, 413);
  if (!(await verifyCatalogSignature(request, body))) return reply({ error: 'SIGNATURE_REQUIRED' }, 401);
  let payload;
  try { payload = JSON.parse(body); } catch { return reply({ error: 'INVALID_JSON' }, 400); }
  const db = await fetch(url + '/rest/v1/rpc/feishu_recruitment_write', {
    method: 'POST', headers: { apikey: serviceKey, authorization: 'Bearer ' + serviceKey, 'content-type': 'application/json' },
    body: JSON.stringify({ p: payload }), signal: AbortSignal.timeout(55_000),
  });
  const result = await db.json();
  if (!db.ok) return reply({ error: /^[A-Z_]{3,80}$/u.test(result.message) ? result.message : 'PUBLISH_REJECTED' }, 409);
  return reply(result);
}
