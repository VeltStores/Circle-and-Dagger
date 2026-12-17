import { DISTRICTS, forgetAttempt, json, rpc, samePin, tooMany, withinLimit } from '../lib/server.js';

export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    if (!(await withinLimit(request, 'door-pin', 10, 15))) return tooMany(15);
    if (!samePin(body.pin || '')) {
      await new Promise((r) => setTimeout(r, 800)); // slows guessing
      return json({ error: 'Wrong door PIN.' }, 401);
    }
    await forgetAttempt(request, 'door-pin'); // only wrong PINs count, so busy door staff are never blocked
    const result = await rpc('door_check', { p_code: String(body.code || '').slice(0, 32), p_admit: body.admit === true });
    if (!result.found) return json({ error: 'No ticket has that code.' }, 404);
    return json({ ...result, district: DISTRICTS[result.district - 1] });
  } catch (err) {
    console.error(err);
    return json({ error: 'Could not reach the guest list. Try again.' }, 503);
  }
}
