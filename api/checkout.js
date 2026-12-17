import { randomBytes } from 'node:crypto';
import { HOLD_MINUTES, json, MAX_PER_ORDER, paystack, rpc, SALES_CLOSE, siteUrl, TICKET_KOBO, tooMany, withinLimit } from '../lib/server.js';

const clean = (value, max) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');

export async function POST(request) {
  if (Date.now() >= SALES_CLOSE) return json({ error: 'Ticket sales have closed.' }, 410);

  const body = await request.json().catch(() => null);
  const email = clean(body?.email, 120).toLowerCase();
  const phone = clean(body?.phone, 24);
  const guests = Array.isArray(body?.guests) ? body.guests.map((g) => clean(g, 60)) : [];

  if (guests.length < 1 || guests.length > MAX_PER_ORDER) return json({ error: `Choose between 1 and ${MAX_PER_ORDER} seats.` }, 400);
  if (guests.some((g) => g.length < 2)) return json({ error: 'Enter a name for every guest.' }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: 'Enter a valid email address.' }, 400);
  if (!/^\d{10,15}$/.test(phone.replace(/[\s()+-]/g, ''))) return json({ error: 'Enter a valid phone number.' }, 400);

  // Each checkout holds seats for 15 minutes, so cap how many one device can start, or a script could hold every seat.
  if (!(await withinLimit(request, 'checkout', 6, 15))) return tooMany(15);

  const reference = `DB-${randomBytes(16).toString('hex')}`;
  let held = false;
  try {
    const order = await rpc('create_order', {
      p_reference: reference, p_name: guests[0], p_email: email, p_phone: phone,
      p_guests: guests, p_unit_kobo: TICKET_KOBO, p_hold_minutes: HOLD_MINUTES,
    });
    if (!order.ok) {
      const error = order.left > 0
        ? `Only ${order.left} ${order.left === 1 ? 'seat is' : 'seats are'} free right now.`
        : 'Every seat is taken or being paid for. Try again in a few minutes.';
      return json({ error, left: order.left }, 409);
    }
    held = true;

    const init = await paystack('/transaction/initialize', {
      email,
      amount: TICKET_KOBO * guests.length,
      currency: 'NGN',
      reference,
      callback_url: `${siteUrl(request)}/ticket`,
      metadata: {
        custom_fields: [
          { display_name: 'Guests', variable_name: 'guests', value: guests.join(', ') },
          { display_name: 'Phone', variable_name: 'phone', value: phone },
        ],
      },
    });
    if (!init.ok) throw new Error(`Paystack initialize failed: ${init.message}`);
    return json({ reference, accessCode: init.data.access_code, url: init.data.authorization_url });
  } catch (err) {
    console.error(err);
    if (held) await rpc('release_order', { p_reference: reference }).catch(console.error);
    return json({ error: 'We could not start the payment. You have not been charged. Please try again.' }, 502);
  }
}
