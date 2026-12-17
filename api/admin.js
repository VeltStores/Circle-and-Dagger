import { forgetAttempt, json, samePin, select, TICKET_KOBO, tooMany, withinLimit } from '../lib/server.js';

const FIELDS = 'reference,buyer_name,email,phone,quantity,amount_kobo,status,expires_at,paid_at,created_at,'
  + 'tickets(code,guest_name,district,seat,checked_in_at)';

// Sales dashboard data. Needs ADMIN_PIN, which is kept separate from the door staff's PIN.
export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  try {
    if (!process.env.ADMIN_PIN) return json({ error: 'Add an ADMIN_PIN in Vercel, then redeploy.' }, 503);
    if (!(await withinLimit(request, 'admin-pin', 5, 30))) return tooMany(30);
    if (!samePin(body.pin || '', 'ADMIN_PIN')) {
      await new Promise((r) => setTimeout(r, 800)); // slows guessing
      return json({ error: 'Wrong admin PIN.' }, 401);
    }
    await forgetAttempt(request, 'admin-pin'); // right PIN: the dashboard's minute-by-minute refresh never counts
    const orders = await select(`orders?select=${FIELDS}&order=created_at.desc&limit=1000`);
    return json({ now: new Date().toISOString(), capacity: 60, priceKobo: TICKET_KOBO, orders });
  } catch (err) {
    console.error(err);
    return json({ error: 'Could not load sales just now. Try again.' }, 503);
  }
}
