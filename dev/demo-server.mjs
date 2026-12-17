// Local demo: the real site and API code, with a pretend Supabase and Paystack held in memory.
// Nothing here is deployed and no money moves.  Run: node dev/demo-server.mjs
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const port = Number(process.env.PORT || 4173);
Object.assign(process.env, {
  PAYSTACK_SECRET_KEY: 'demo', SUPABASE_URL: 'https://db.demo', SUPABASE_SECRET_KEY: 'demo', DOOR_PIN: 'demo-door', ADMIN_PIN: 'demo-admin',
});

const orders = new Map();
const tickets = [];
const paid = new Map();
const held = (except) => [...orders.values()]
  .filter((o) => o !== except && o.status === 'pending' && o.expires > Date.now())
  .reduce((n, o) => n + o.guests.length, 0);
const free = (except) => 60 - tickets.length - held(except);

const attempts = {};
const db = {
  availability: () => ({ left: Math.max(free(), 0), districts: [1, 2, 3, 4, 5].map((d) => tickets.filter((t) => t.district === d).length) }),
  create_order(a) {
    for (const o of orders.values()) if (o.email === a.p_email && o.status === 'pending') o.expires = 0;
    if (a.p_guests.length > free()) return { ok: false, left: Math.max(free(), 0) };
    orders.set(a.p_reference, {
      status: 'pending', buyer: a.p_name, email: a.p_email, phone: a.p_phone, guests: a.p_guests,
      amount: a.p_guests.length * a.p_unit_kobo, expires: Date.now() + a.p_hold_minutes * 60e3, created: Date.now(),
    });
    return { ok: true };
  },
  release_order(a) { orders.get(a.p_reference).expires = 0; return null; },
  confirm_order(a) {
    const o = orders.get(a.p_reference);
    if (!o) return { state: 'not_found', fresh: false };
    if (o.status !== 'pending') return { state: o.status, fresh: false };
    if (o.amount !== a.p_amount_kobo) return { state: 'amount_mismatch', fresh: false };
    if (o.guests.length > free(o)) { o.status = 'oversold'; return { state: 'oversold', fresh: true }; }
    for (const name of o.guests) {
      const mine = (d) => tickets.filter((t) => t.order === o && t.district === d).length;
      const open = [];
      for (let district = 1; district <= 5; district++) for (let seat = 1; seat <= 12; seat++) {
        if (!tickets.some((t) => t.district === district && t.seat === seat)) open.push({ district, seat, rank: mine(district) + Math.random() });
      }
      const { district, seat } = open.sort((x, y) => x.rank - y.rank)[0];
      tickets.push({ order: o, name, district, seat, at: null, code: randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase() });
    }
    o.status = 'paid';
    o.paidAt = Date.now();
    return { state: 'paid', fresh: true };
  },
  view_order(a) {
    const o = orders.get(a.p_reference);
    return o ? {
      status: o.status, buyer: o.buyer, email: o.email, phone: o.phone,
      tickets: tickets.filter((t) => t.order === o).map(({ code, name, district, seat }) => ({ code, name, district, seat })),
    } : null;
  },
  view_ticket(a) {
    const t = tickets.find((x) => x.code === a.p_code.trim().toUpperCase());
    return t ? { status: 'paid', tickets: [{ code: t.code, name: t.name, district: t.district, seat: t.seat }] } : null;
  },
  attempt(a) { // the attempt counter, as in schema.sql
    const now = Date.now(), list = (attempts[a.p_key] ||= []).filter((t) => t > now - a.p_window_seconds * 1e3);
    attempts[a.p_key] = list;
    if (list.length >= a.p_limit) return false;
    if (a.p_record) list.push(now);
    return true;
  },
  forget_attempt(a) { (attempts[a.p_key] || []).pop(); return null; },
  find_orders(a) {
    return [...orders].filter(([, o]) => o.status === 'paid' && o.email === a.p_email && o.phone.replace(/\D/g, '').slice(-10) === a.p_phone10).map(([r]) => r);
  },
  door_check(a) {
    const t = tickets.find((x) => x.code === a.p_code.trim().toUpperCase());
    if (!t) return { found: false };
    const before = t.at;
    if (a.p_admit && !t.at) t.at = new Date().toISOString();
    return { found: true, name: t.name, district: t.district, seat: t.seat, already: !!before, at: before };
  },
};

const realFetch = globalThis.fetch;
globalThis.fetch = async (url, options = {}) => {
  const u = new URL(url);
  if (u.host === 'db.demo' && u.pathname === '/rest/v1/orders') { // the admin dashboard's table read
    const iso = (ms) => (ms ? new Date(ms).toISOString() : null);
    return Response.json([...orders].reverse().map(([reference, o]) => ({
      reference, buyer_name: o.buyer, email: o.email, phone: o.phone, quantity: o.guests.length, amount_kobo: o.amount,
      status: o.status, expires_at: iso(o.expires || 1), paid_at: iso(o.paidAt), created_at: iso(o.created),
      tickets: tickets.filter((t) => t.order === o).map((t) => ({ code: t.code, guest_name: t.name, district: t.district, seat: t.seat, checked_in_at: t.at })),
    })));
  }
  if (u.host === 'db.demo') return Response.json(db[u.pathname.split('/').pop()](JSON.parse(options.body)));
  if (u.host === 'api.paystack.co') {
    if (u.pathname === '/transaction/initialize') {
      const body = JSON.parse(options.body);
      return Response.json({ status: true, data: { authorization_url: `/demo-pay?reference=${body.reference}&amount=${body.amount}` } });
    }
    const amount = paid.get(u.pathname.split('/').pop());
    return Response.json({ status: true, data: { status: amount ? 'success' : 'abandoned', currency: 'NGN', amount: amount || 0 } });
  }
  return realFetch(url, options);
};

const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };
const page = (body) => `<!doctype html><meta name=viewport content="width=device-width"><title>Pretend checkout</title>
<body style="font:18px system-ui;max-width:420px;margin:15vh auto;padding:0 20px">${body}`;

async function handle(req) {
  const url = new URL(req.url);
  if (url.pathname === '/demo-pay') {
    const reference = url.searchParams.get('reference') || '';
    const amount = Number(url.searchParams.get('amount'));
    if (!/^DB-[0-9a-f]{32}$/.test(reference)) return new Response('Bad reference', { status: 400 });
    if (url.searchParams.has('done')) {
      paid.set(reference, amount);
      return new Response(null, { status: 302, headers: { Location: `/ticket?reference=${reference}` } });
    }
    return new Response(page(`<h1>Pretend Paystack</h1><p>Demo only. No money moves.</p>
      <p><a id=pay href="?reference=${reference}&amount=${amount}&done=1">Pay ₦${(amount / 100).toLocaleString()}</a></p><p><a href="/#claim">Cancel</a></p>`),
    { headers: { 'Content-Type': types['.html'] } });
  }
  const api = url.pathname.match(/^\/api\/([a-z]+)$/);
  if (api) {
    const mod = await import(pathToFileURL(join(root, 'api', `${api[1]}.js`)));
    return mod[req.method] ? mod[req.method](req) : new Response('Method not allowed', { status: 405 });
  }
  const base = join(root, 'public');
  let file = normalize(join(base, decodeURIComponent(url.pathname)));
  if (!file.startsWith(base)) return new Response('No', { status: 403 });
  if (file.endsWith(sep)) file = join(file, 'index.html');
  else if (!extname(file)) file += '.html';
  const headers = new Headers({ 'Content-Type': types[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  for (const rule of vercel.headers) { // the same security headers Vercel sends
    if (new RegExp(`^${rule.source}$`).test(url.pathname)) for (const h of rule.headers) headers.append(h.key, h.value);
  }
  return new Response(await readFile(file), { headers });
}

const vercel = JSON.parse(await readFile(join(root, 'vercel.json'), 'utf8'));

createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const request = new Request(`http://localhost:${port}${req.url}`, {
    method: req.method, headers: req.headers, body: chunks.length ? Buffer.concat(chunks) : undefined,
  });
  const out = await handle(request).catch((err) => {
    if (err.code !== 'ENOENT' && err.code !== 'ERR_MODULE_NOT_FOUND') console.error(err);
    return new Response('Not found', { status: 404 });
  });
  res.writeHead(out.status, Object.fromEntries(out.headers));
  res.end(Buffer.from(await out.arrayBuffer()));
}).listen(port, '127.0.0.1', () => console.log(`Demo on http://localhost:${port}`));
