import assert from 'node:assert/strict';
import { test } from 'node:test';
import handler from '../api/feedback';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lqsAAAAASUVORK5CYII=', 'base64');
const image = { name: '../屏幕截图.png', contentType: 'image/png', content: png.toString('base64') };
let client = 0;
function submit(body: unknown, headers?: Record<string, string>) {
  return handler(new Request('https://sugarv.mom/api/feedback', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': `test-${++client}`, ...headers },
    body: JSON.stringify(body),
  }));
}

test('public feedback delivery', async (t) => {
  const key = process.env.RESEND_API_KEY;
  const sender = process.env.FEEDBACK_FROM_EMAIL;
  process.env.RESEND_API_KEY = 'test-key';
  process.env.FEEDBACK_FROM_EMAIL = 'feedback@example.org';
  t.after(() => {
    if (key === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = key;
    if (sender === undefined) delete process.env.FEEDBACK_FROM_EMAIL;
    else process.env.FEEDBACK_FROM_EMAIL = sender;
  });
  const mail = t.mock.method(globalThis, 'fetch', async () => Response.json({ id: 'test-mail-id' }));

  await t.test('forwards real bytes to the fixed recipient and preserves the retry key', async () => {
    const submissionId = crypto.randomUUID();
    const result = await submit({
      name: '访客', email: 'guest@example.com', message: '测试反馈', images: [image], submissionId,
      to: 'other@example.org',
    });
    assert.equal(result.status, 200);
    assert.deepEqual(await result.json(), { ok: true });
    const [url, init] = mail.mock.calls[0].arguments as [string, RequestInit];
    assert.equal(url, 'https://api.resend.com/emails');
    assert.equal(new Headers(init.headers).get('Idempotency-Key'), `feedback/${submissionId}`);
    const payload = JSON.parse(String(init.body));
    assert.deepEqual(payload.to, ['18190199757@163.com']);
    assert.equal(payload.from, 'feedback@example.org');
    assert.equal(payload.reply_to, 'guest@example.com');
    assert.match(payload.text, /测试反馈/);
    assert.deepEqual(payload.attachments, [{ filename: '1-屏幕截图.png', content: image.content }]);
  });

  await t.test('accepts anonymous feedback with no attachments', async () => {
    delete process.env.FEEDBACK_FROM_EMAIL;
    assert.equal((await submit({ message: '建议' })).status, 200);
    const [, init] = mail.mock.calls.at(-1)!.arguments as [string, RequestInit];
    const payload = JSON.parse(String(init.body));
    assert.equal(payload.from, 'feedback@sugarv.mom');
    assert.equal(payload.reply_to, undefined);
    assert.equal(payload.attachments, undefined);
  });

  await t.test('rejects invalid fields and attachments before contacting the mail provider', async () => {
    const previous = mail.mock.callCount();
    const invalid = [
      {}, { message: '   ' }, { message: 'x'.repeat(4001) },
      { email: 'one@a.net,two@b.net', message: 'x' },
      { submissionId: 'bad', message: 'x' },
      { images: [image, image, image, image], message: 'x' },
      { images: [{ ...image, contentType: 'image/jpeg' }], message: 'x' },
      { images: [{ ...image, content: 'bad!' }], message: 'x' },
    ];
    for (const payload of invalid) assert.equal((await submit(payload)).status, 400);
    assert.equal((await submit({ message: 'x' }, { origin: 'https://other.test' })).status, 403);
    assert.equal((await submit({ message: 'x' }, { 'content-type': 'text/plain' })).status, 415);
    assert.equal(mail.mock.callCount(), previous);
  });

  await t.test('enforces the total decoded size and allows exactly 3 MiB', async () => {
    const bytes = Buffer.alloc(3 * 1024 * 1024);
    png.copy(bytes);
    const large = { ...image, content: bytes.toString('base64') };
    assert.equal((await submit({ message: 'x', images: [large] })).status, 200);
    assert.equal((await submit({ message: 'x', images: [large, image] })).status, 413);
  });

  await t.test('limits repeated requests from one client', async () => {
    const headers = { 'x-forwarded-for': 'repeat-visitor' };
    for (let i = 0; i < 5; i++) assert.equal((await submit({ message: 'x' }, headers)).status, 200);
    assert.equal((await submit({ message: 'x' }, headers)).status, 429);
  });

  await t.test('reports unavailable transport and unconfirmed upstream delivery', async () => {
    delete process.env.RESEND_API_KEY;
    assert.equal((await submit({ message: 'x' })).status, 503);
    process.env.RESEND_API_KEY = 'test-key';
    mail.mock.mockImplementationOnce(async () => new Response('unavailable', { status: 429 }));
    assert.equal((await submit({ message: 'x' })).status, 502);
    mail.mock.mockImplementationOnce(async () => Response.json({}));
    assert.equal((await submit({ message: 'x' })).status, 502);
  });
});
