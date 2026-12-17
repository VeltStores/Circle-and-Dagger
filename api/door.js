import { DISTRICTS, json, rpc, samePin } from '../lib/server.js';

export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    if (!samePin(body.pin || '')) {
      await new Promise((r) => setTimeout(r, 800)); // slows guessing
      return json({ error: 'Wrong door PIN.' }, 401);
    }
    const result = await rpc('door_check', { p_code: String(body.code || ''), p_admit: body.admit === true });
    if (!result.found) return json({ error: 'No ticket has that code.' }, 404);
    return json({ ...result, district: DISTRICTS[result.district - 1] });
  } catch (err) {
    console.error(err);
    return json({ error: 'Could not reach the guest list. Try again.' }, 503);
  }
}
