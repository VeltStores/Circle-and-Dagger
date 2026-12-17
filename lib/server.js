import { createHash, timingSafeEqual } from 'node:crypto';

export const TICKET_KOBO = 20_000 * 100;
export const MAX_PER_ORDER = 6;
export const HOLD_MINUTES = 15;
export const SALES_CLOSE = Date.parse('2026-12-26T16:00:00+01:00'); // online sales stop when the game starts
export const DISTRICTS = ['The Docks', 'The Financial District', 'The Underbelly', 'The Heights', 'Old Town'];

function env(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

export function json(data, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}

// Never trusts the request's own host name for links sent to Paystack or buyers.
export function siteUrl(request) {
  const fixed = process.env.SITE_URL
    || (process.env.VERCEL_PROJECT_PRODUCTION_URL && `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`);
  return (fixed || new URL(request.url).origin).replace(/\/$/, '');
}

// Vercel overwrites these headers with the real visitor address, so they cannot be faked.
function clientIp(request) {
  return request.headers.get('x-real-ip') || (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
}

/**
 * Attempt limits per visitor. Each call takes one slot atomically, so parallel requests cannot
 * slip past together. Returns true when allowed. If the database check itself fails, it allows
 * the attempt and logs it, so a database hiccup never stops ticket sales.
 */
export async function withinLimit(request, name, max, minutes) {
  try {
    return await rpc('attempt', { p_key: `${name}:${clientIp(request)}`, p_limit: max, p_window_seconds: minutes * 60, p_record: true });
  } catch (err) {
    console.error('Attempt limit unavailable', name, err.message);
    return true;
  }
}

/** Gives the slot back, so only wrong PINs count against a device. */
export async function forgetAttempt(request, name) {
  await rpc('forget_attempt', { p_key: `${name}:${clientIp(request)}` }).catch((err) => console.error('Attempt forget failed', err.message));
}

export const tooMany = (minutes) => json({ error: `Too many attempts. Wait ${minutes} minutes and try again.` }, 429);

// Accepts the project ID alone, or the project URL with or without /rest/v1 and a trailing slash.
function supabaseBase() {
  let base = env('SUPABASE_URL').trim().replace(/\/+$/, '').replace(/\/rest\/v1$/i, '').replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(base)) base = base.includes('.') ? `https://${base}` : `https://${base}.supabase.co`;
  return base;
}

function supabaseHeaders() {
  const key = env('SUPABASE_SECRET_KEY');
  const headers = { apikey: key, 'Content-Type': 'application/json' };
  if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`; // older service_role keys
  return headers;
}

/** Reads rows straight from a table, e.g. select('orders?select=*'). Server only. */
export async function select(path) {
  const res = await fetch(`${supabaseBase()}/rest/v1/${path}`, { headers: supabaseHeaders() });
  const text = await res.text();
  if (!res.ok) throw new Error(`Supabase read failed (${res.status}): ${text}`);
  return JSON.parse(text);
}

export async function rpc(fn, args = {}) {
  const res = await fetch(`${supabaseBase()}/rest/v1/rpc/${fn}`, {
    method: 'POST', headers: supabaseHeaders(), body: JSON.stringify(args),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Supabase ${fn} failed (${res.status}): ${text}`);
  return text ? JSON.parse(text) : null;
}

export async function paystack(path, body) {
  const res = await fetch(`https://api.paystack.co${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${env('PAYSTACK_SECRET_KEY')}`, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok && data.status === true, status: res.status, message: data.message, data: data.data };
}

/** Asks Paystack whether the money arrived, then seats the guests. Never trusts the browser. */
export async function settle(reference, origin) {
  const check = await paystack(`/transaction/verify/${encodeURIComponent(reference)}`);
  if (!check.ok) {
    if (check.status >= 500 || check.status === 401) throw new Error(`Paystack verify failed: ${check.message}`);
    return 'pending';
  }
  if (check.data.status !== 'success' || check.data.currency !== 'NGN') return 'pending';

  const result = await rpc('confirm_order', { p_reference: reference, p_amount_kobo: check.data.amount });
  if (result.state === 'oversold' && result.fresh) console.error(`REFUND NEEDED: ${reference} was paid after seats ran out`);
  if (result.state === 'amount_mismatch') console.error(`CHECK PAYMENT: ${reference} paid ${check.data.amount} kobo, which is not the order total`);
  if (result.state === 'paid' && result.fresh) {
    await emailTickets(reference, origin).catch((err) => console.error('Ticket email failed', reference, err));
  }
  return result.state;
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Optional. Does nothing unless RESEND_API_KEY and EMAIL_FROM are set. */
async function emailTickets(reference, origin) {
  if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) return;
  const order = await rpc('view_order', { p_reference: reference });
  const link = `${origin}/ticket?reference=${encodeURIComponent(reference)}`;
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM,
      to: order.email,
      subject: "Your seat at The Dagger's Ball",
      html: `<p>${escapeHtml(order.buyer)}, your payment is confirmed.</p>
<p>Guests: ${order.tickets.map((t) => escapeHtml(t.name)).join(', ')}</p>
<p><a href="${escapeHtml(link)}">Open your tickets and find out your district</a></p>
<p>Keep this link private. The codes on that page are needed at the door.</p>`,
    }),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${await res.text()}`);
}

export function samePin(given, name = 'DOOR_PIN') {
  const hash = (s) => createHash('sha256').update(String(s)).digest();
  return timingSafeEqual(hash(given), hash(env(name)));
}
