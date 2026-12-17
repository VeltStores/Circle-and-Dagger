import { json, rpc, tooMany, withinLimit } from '../lib/server.js';

// Lost ticket: needs both the email and the phone number used at checkout.
export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  const email = String(body.email || '').trim().toLowerCase().slice(0, 120);
  const digits = String(body.phone || '').replace(/\D/g, '');
  if (!email.includes('@') || digits.length < 10) return json({ error: 'Enter the email and WhatsApp number you paid with.' }, 400);
  try {
    if (!(await withinLimit(request, 'find', 10, 15))) return tooMany(15);
    await new Promise((r) => setTimeout(r, 400)); // slows guessing
    const references = await rpc('find_orders', { p_email: email, p_phone10: digits.slice(-10) });
    if (!references.length) return json({ error: 'No paid tickets match those details. Check them, or message us on WhatsApp.' }, 404);
    return json({ references });
  } catch (err) {
    console.error(err);
    return json({ error: 'We could not search just now. Try again.' }, 503);
  }
}
