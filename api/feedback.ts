import { getCorsHeaders, handleOptions, json } from './_lib/cors';
import { clientIp, rateLimit } from './_lib/rate-limit';

export const config = { runtime: 'edge' };

const recipient = '18190199757@163.com';
const maxImageBytes = 3 * 1024 * 1024;
const maxRequestBytes = 4 * 1024 * 1024 + 48 * 1024;
const attachmentLimitMessage = '最多可上传 3 张截图，合计不能超过 3 MiB。';

class InvalidFeedback extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

async function readBody(request: Request) {
  if (Number(request.headers.get('content-length')) > maxRequestBytes) {
    throw new InvalidFeedback(attachmentLimitMessage, 413);
  }
  const reader = request.body?.getReader();
  if (!reader) throw new InvalidFeedback('请填写反馈内容。');
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxRequestBytes) {
        await reader.cancel();
        throw new InvalidFeedback(attachmentLimitMessage, 413);
      }
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode()) as unknown;
  } catch (error) {
    if (error instanceof InvalidFeedback) throw error;
    throw new InvalidFeedback('无法读取反馈内容，请重试。');
  } finally {
    reader.releaseLock();
  }
}

function optionalText(value: unknown, maxLength: number, label: string) {
  if (value == null) return '';
  if (typeof value !== 'string' || value.trim().length > maxLength) {
    throw new InvalidFeedback(`${label}最多可填写 ${maxLength} 个字符。`);
  }
  return value.trim();
}

function imageExtension(bytes: string, mime: unknown) {
  if (mime === 'image/png' && bytes.startsWith('\x89PNG\r\n\x1a\n')) return 'png';
  if (mime === 'image/jpeg' && bytes.startsWith('\xff\xd8\xff')) return 'jpg';
  if (mime === 'image/webp' && bytes.startsWith('RIFF') && bytes.slice(8, 12) === 'WEBP') return 'webp';
  throw new InvalidFeedback('请上传 PNG、JPEG 或 WebP 格式的图片。');
}

function parseImages(images: unknown = []) {
  if (!Array.isArray(images) || images.length > 3) throw new InvalidFeedback(attachmentLimitMessage);
  let total = 0;
  return images.map((image, index) => {
    if (!isRecord(image) || typeof image.name !== 'string' || typeof image.content !== 'string') {
      throw new InvalidFeedback('截图信息不完整，请重新选择图片。');
    }
    const content = image.content;
    if (content.length > 4 * Math.ceil((maxImageBytes - total) / 3)) {
      throw new InvalidFeedback(attachmentLimitMessage, 413);
    }
    let bytes: string;
    try {
      if (content.length % 4 !== 0 || /\s/.test(content)) throw new Error();
      bytes = atob(content);
    } catch {
      throw new InvalidFeedback('截图内容无效，请重新选择图片。');
    }
    total += bytes.length;
    if (total > maxImageBytes) throw new InvalidFeedback(attachmentLimitMessage, 413);
    const extension = imageExtension(bytes, image.contentType);
    const stem = image.name.split(/[\\/]/).pop()?.replace(/\.[^.]*$/, '')
      .replace(/[^\p{L}\p{N} _-]/gu, '_').trim().slice(0, 80) || '截图';
    return { filename: `${index + 1}-${stem}.${extension}`, content };
  });
}

export default async function handler(request: Request) {
  if (request.method === 'OPTIONS') return handleOptions(request);
  if (request.method !== 'POST') return json(request, { error: '仅支持 POST 请求。' }, 405);
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin && !getCorsHeaders(request)['Access-Control-Allow-Origin']) {
    return json(request, { error: '请在本站提交反馈。' }, 403);
  }
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return json(request, { error: '请以 JSON 格式提交反馈。' }, 415);
  }
  const ip = request.headers.get('x-vercel-forwarded-for')?.split(',')[0].trim() || clientIp(request);
  if (!rateLimit(`feedback:${ip}`, 5, 60_000)) {
    return json(request, { error: '提交过于频繁，请一分钟后重试。' }, 429);
  }
  try {
    const body = await readBody(request);
    if (!isRecord(body)) throw new InvalidFeedback('反馈格式有误。');
    const name = optionalText(body.name, 80, '称呼');
    const email = optionalText(body.email, 254, '邮箱');
    const message = optionalText(body.message, 4000, '反馈内容');
    if (!message) throw new InvalidFeedback('请填写反馈内容。');
    if (email && !/^[^\s@,;:<>"\\]+@[^\s@,;:<>"\\]+\.[^\s@,;:<>"\\]+$/.test(email)) {
      throw new InvalidFeedback('请填写有效的回复邮箱。');
    }
    const submissionId = body.submissionId;
    if (submissionId !== undefined && (typeof submissionId !== 'string' ||
        !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(submissionId))) {
      throw new InvalidFeedback('提交编号无效，请重新打开反馈窗口。');
    }
    const attachments = parseImages(body.images);
    const key = process.env.RESEND_API_KEY;
    const from = process.env.FEEDBACK_FROM_EMAIL?.trim() || 'feedback@sugarv.mom';
    if (!key) return json(request, { error: '反馈邮箱暂未开通，请稍后再试。' }, 503);
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        ...(submissionId ? { 'Idempotency-Key': `feedback/${submissionId}` } : {}),
      },
      signal: AbortSignal.timeout(15_000),
      body: JSON.stringify({
        from, to: [recipient], subject: '简历网站 · 访客反馈',
        text: [`称呼：${name || '匿名访客'}`, `回复邮箱：${email || '未填写'}`, '', message].join('\n'),
        ...(email ? { reply_to: email } : {}),
        ...(attachments.length ? { attachments } : {}),
      }),
    });
    if (!response.ok) throw new Error('Mail provider unavailable');
    const receipt: unknown = await response.json();
    if (!isRecord(receipt) || typeof receipt.id !== 'string' || !receipt.id.trim()) {
      throw new Error('Missing mail receipt');
    }
    return json(request, { ok: true });
  } catch (error) {
    if (error instanceof InvalidFeedback) return json(request, { error: error.message }, error.status);
    return json(request, { error: '暂时无法确认发送结果，请保留内容并稍后重试。' }, 502);
  }
}
