import { json, rpc, settle, siteUrl } from '../lib/server.js';

const venue = () => ({ venue: process.env.EVENT_VENUE || null, time: process.env.EVENT_TIME || null });

export async function GET(request) {
  const params = new URL(request.url).searchParams;
  const code = params.get('code');
  const reference = params.get('reference') || '';
  try {
    if (code) { // a single guest's ticket, forwarded by the buyer
      if (!/^[0-9A-F]{12}$/i.test(code)) return json({ error: 'That ticket link is not valid.' }, 404);
      const ticket = await rpc('view_ticket', { p_code: code });
      return ticket ? json({ ...ticket, ...venue(), single: true }) : json({ error: 'We could not find that ticket.' }, 404);
    }
    if (!/^DB-[0-9a-f]{32}$/.test(reference)) return json({ error: 'That ticket link is not valid.' }, 404);
    let order = await rpc('view_order', { p_reference: reference });
    if (!order) return json({ error: 'We could not find that ticket.' }, 404);
    if (order.status === 'pending') {
      const state = await settle(reference, siteUrl(request));
      if (state === 'amount_mismatch') return json({ status: 'review' });
      if (state !== 'pending') order = await rpc('view_order', { p_reference: reference });
    }
    if (order.status !== 'paid') return json({ status: order.status });
    return json({ status: 'paid', tickets: order.tickets, phone: order.phone, ...venue() });
  } catch (err) {
    console.error(err);
    return json({ error: 'We could not check your ticket just now.' }, 503);
  }
}
