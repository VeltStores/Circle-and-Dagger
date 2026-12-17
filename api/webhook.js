import { createHmac, timingSafeEqual } from 'node:crypto';
import { json, settle, siteUrl } from '../lib/server.js';

// Paystack calls this when a payment succeeds, even if the guest closed their browser.
export async function POST(request) {
  const raw = await request.text();
  try {
    const expected = Buffer.from(createHmac('sha512', process.env.PAYSTACK_SECRET_KEY).update(raw).digest('hex'));
    const given = Buffer.from(request.headers.get('x-paystack-signature') || '');
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return json({ error: 'Bad signature' }, 401);

    const event = JSON.parse(raw);
    if (event.event === 'charge.success' && /^DB-[0-9a-f]{32}$/.test(event.data?.reference || '')) await settle(event.data.reference, siteUrl(request));
    return json({ received: true });
  } catch (err) {
    console.error(err);
    return json({ error: 'Not processed' }, 500); // Paystack will retry
  }
}
