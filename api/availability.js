import { json, rpc, SALES_CLOSE } from '../lib/server.js';

export async function GET() {
  try {
    return json({ ...(await rpc('availability')), open: Date.now() < SALES_CLOSE });
  } catch (err) {
    console.error(err);
    return json({ error: 'Seat count unavailable.' }, 503);
  }
}
