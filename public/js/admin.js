import { DISTRICTS } from '/config.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k != null)); return n; };
const naira = (kobo) => `₦${Math.round(kobo / 100).toLocaleString('en-NG')}`;
const lagos = { timeZone: 'Africa/Lagos' };
const when = (iso) => new Date(iso).toLocaleString('en-NG', { ...lagos, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const day = (iso) => new Date(iso).toLocaleDateString('en-CA', lagos); // YYYY-MM-DD in Lagos time
const waNumber = (phone) => {
  const d = String(phone || '').replace(/\D/g, '');
  return d.length === 11 && d[0] === '0' ? `234${d.slice(1)}` : d.length === 10 ? `234${d}` : d;
};
const wa = (phone, text, label) => el('a', { className: 'wa-link', href: `https://wa.me/${waNumber(phone)}?text=${encodeURIComponent(text)}`, target: '_blank', rel: 'noopener', textContent: label });
// Paystack local cards: 1.5% + ₦100, capped at ₦2,000 per payment. An estimate only.
const fee = (kobo) => Math.min(kobo * 0.015 + 10000, 200000);

let pin = sessionStorage.getItem('admin-pin') || '';
let data = null, tab = 'guests', timer = null;

async function load(quiet) {
  if (!quiet) $('updated').textContent = 'Loading…';
  try {
    const res = await fetch('/api/admin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin }) });
    const body = await res.json();
    if (!res.ok) {
      if (res.status === 401) lock(body.error);
      else $('updated').textContent = body.error;
      return;
    }
    data = body;
    sessionStorage.setItem('admin-pin', pin);
    $('login').hidden = true; $('board').hidden = false; $('refresh').hidden = false; $('lock').hidden = false;
    render();
    $('updated').textContent = `Updated ${new Date().toLocaleTimeString('en-NG', { ...lagos, hour: 'numeric', minute: '2-digit' })} · refreshes every minute`;
  } catch {
    $('updated').textContent = 'No connection. Retrying shortly.';
  }
}

function lock(message) {
  pin = ''; data = null; sessionStorage.removeItem('admin-pin');
  $('board').hidden = true; $('login').hidden = false; $('refresh').hidden = true; $('lock').hidden = true;
  $('updated').textContent = '';
  $('error').hidden = !message; $('error').textContent = message || '';
  $('pin').value = ''; $('pin').focus();
}

function derive() {
  const now = Date.parse(data.now);
  const paid = data.orders.filter((o) => o.status === 'paid');
  const tickets = paid.flatMap((o) => o.tickets.map((t) => ({ ...t, order: o })));
  const holding = data.orders.filter((o) => o.status === 'pending' && Date.parse(o.expires_at) > now);
  const paidEmails = new Set(paid.map((o) => o.email));
  // Each buyer's newest attempt (orders arrive newest first); listed only if it lapsed and they never paid.
  const latest = new Map();
  for (const o of data.orders) if (!latest.has(o.email)) latest.set(o.email, o);
  const abandoned = [...latest.values()].filter((o) => o.status === 'pending' && Date.parse(o.expires_at) <= now && !paidEmails.has(o.email));
  return { paid, tickets, holding, abandoned, oversold: data.orders.filter((o) => o.status === 'oversold') };
}

function render() {
  const { paid, tickets, holding, abandoned, oversold } = derive();
  const sold = tickets.length, cap = data.capacity;
  const gross = paid.reduce((s, o) => s + o.amount_kobo, 0);
  const net = paid.reduce((s, o) => s + o.amount_kobo - fee(o.amount_kobo), 0);
  const inside = tickets.filter((t) => t.checked_in_at).length;
  const held = holding.reduce((s, o) => s + o.quantity, 0);

  const meter = el('div', { className: 'meter' }, el('i', { style: `width:${(sold / cap) * 100}%` }));
  $('kpis').replaceChildren(
    el('div', { className: 'kpi main' }, el('small', { textContent: 'Seats sold' }), el('b', { textContent: `${sold} / ${cap}` }), meter, el('span', { textContent: `${cap - sold - held} still on sale` })),
    el('div', { className: 'kpi' }, el('small', { textContent: 'Money in' }), el('b', { textContent: naira(gross) }), el('span', { textContent: `About ${naira(net)} after Paystack fees` })),
    el('div', { className: 'kpi' }, el('small', { textContent: 'Paying right now' }), el('b', { textContent: held }), el('span', { textContent: held ? `${holding.length} checkout${holding.length > 1 ? 's' : ''} holding seats` : 'Nobody mid-checkout' })),
    el('div', { className: 'kpi' }, el('small', { textContent: 'At the door' }), el('b', { textContent: `${inside} / ${sold}` }), el('span', { textContent: 'Guests checked in' })),
  );

  $('alerts').replaceChildren(...oversold.map((o) => el('p', { className: 'alert', textContent: `Refund needed: ${o.buyer_name} (${o.phone}) paid ${naira(o.amount_kobo)} after the last seat went. Refund in Paystack, reference ${o.reference}.` })));

  $('districts').replaceChildren(...DISTRICTS.map((d, i) => {
    const n = tickets.filter((t) => t.district === i + 1).length;
    return el('li', { style: `--c:${d.color}` }, el('span', { textContent: d.name }), el('div', { className: 'track' }, el('i', { style: `width:${(n / 12) * 100}%` })), el('b', { textContent: `${n}/12` }));
  }));

  const byDay = new Map();
  for (const o of paid) byDay.set(day(o.paid_at), (byDay.get(day(o.paid_at)) || 0) + o.quantity);
  const days = [...byDay].sort(([a], [b]) => a.localeCompare(b));
  const top = Math.max(1, ...days.map(([, n]) => n));
  $('days').replaceChildren(...(days.length ? days.map(([d, n]) => el('li', {},
    el('span', { textContent: new Date(`${d}T12:00:00+01:00`).toLocaleDateString('en-NG', { ...lagos, weekday: 'short', day: 'numeric', month: 'short' }) }),
    el('div', { className: 'track' }, el('i', { style: `width:${(n / top) * 100}%` })), el('b', { textContent: n }))) : [el('li', { className: 'empty', textContent: 'No sales yet.' })]));

  renderList({ tickets, paid, abandoned });
}

function table(head, rows, empty) {
  if (!rows.length) return el('p', { className: 'empty', textContent: empty });
  const t = el('table', { className: 'stack' }, el('thead', {}, el('tr', {}, ...head.map((h) => el('th', { textContent: h })))));
  t.append(el('tbody', {}, ...rows.map((cells) => el('tr', {}, ...cells.map((c, i) => {
    const td = el('td', {}, ...(Array.isArray(c) ? c : [c]));
    td.dataset.l = head[i];
    return td;
  })))));
  return t;
}

function renderList(sets = derive()) {
  const q = $('search').value.trim().toLowerCase();
  const match = (...vals) => !q || vals.some((v) => String(v || '').toLowerCase().includes(q));
  const link = (o) => `${location.origin}/ticket?reference=${o.reference}`;
  let node, hint = '';

  if (tab === 'guests') {
    const rows = sets.tickets.filter((t) => match(t.guest_name, t.code, t.order.buyer_name, t.order.phone, t.order.email))
      .sort((a, b) => a.guest_name.localeCompare(b.guest_name))
      .map((t) => {
        const d = DISTRICTS[t.district - 1];
        return [
          t.guest_name,
          [el('span', { className: 'dot', style: `--c:${d.color}` }), `${d.name}, seat ${t.seat}`],
          t.code,
          t.guest_name === t.order.buyer_name ? 'Self' : t.order.buyer_name,
          t.checked_in_at ? el('span', { className: 'pill in', textContent: `In ${when(t.checked_in_at)}` }) : el('span', { className: 'pill', textContent: 'Not yet' }),
        ];
      });
    node = table(['Guest', 'District', 'Door code', 'Bought by', 'Door'], rows, q ? 'No guests match.' : 'No guests yet.');
    hint = `${rows.length} guest${rows.length === 1 ? '' : 's'}`;
  } else if (tab === 'orders') {
    const rows = sets.paid.concat(data.orders.filter((o) => o.status === 'oversold'))
      .filter((o) => match(o.buyer_name, o.phone, o.email, o.reference, ...o.tickets.map((t) => t.guest_name)))
      .map((o) => [
        [o.buyer_name, el('small', { textContent: when(o.paid_at || o.created_at) })],
        [wa(o.phone, '', o.phone), el('small', { textContent: o.email })],
        o.tickets.length ? o.tickets.map((t) => t.guest_name).join(', ') : `${o.quantity} seat${o.quantity > 1 ? 's' : ''}`,
        naira(o.amount_kobo),
        el('span', { className: `pill ${o.status}`, textContent: o.status === 'paid' ? 'Paid' : 'Refund needed' }),
        o.status === 'paid' ? wa(o.phone, `Hi ${o.buyer_name.split(' ')[0]}, here is your ticket for The Dagger's Ball (Saturday 26 December, doors 3pm, Akure): ${link(o)}`, 'Resend ticket') : '',
      ]);
    node = table(['Buyer', 'Contact', 'Guests', 'Paid', 'Status', ''], rows, q ? 'No orders match.' : 'No orders yet.');
    hint = `${rows.length} order${rows.length === 1 ? '' : 's'}`;
  } else {
    const rows = sets.abandoned.filter((o) => match(o.buyer_name, o.phone, o.email))
      .map((o) => [
        [o.buyer_name, el('small', { textContent: when(o.created_at) })],
        [wa(o.phone, '', o.phone), el('small', { textContent: o.email })],
        `${o.quantity} seat${o.quantity > 1 ? 's' : ''}, ${naira(o.amount_kobo)}`,
        wa(o.phone, `Hi ${o.buyer_name.split(' ')[0]}, it's Circle And Dagger. We saw you started booking for The Dagger's Ball but didn't finish. Seats are going fast. Need any help? ${location.origin}/#claim`, 'Follow up'),
      ]);
    node = table(['Name', 'Contact', 'Wanted', ''], rows, q ? 'Nobody matches.' : 'Nobody has dropped out of checkout.');
    hint = 'People who started checkout but never paid, newest first. A gentle WhatsApp often wins them back.';
  }
  $('hint').textContent = hint;
  $('list').replaceChildren(node);
}

function csv() {
  const { tickets } = derive();
  // A name starting with = + - @ would run as a formula in Excel or Sheets; a leading ' keeps it as text.
  const cell = (v) => { const s = String(v ?? ''); return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`; };
  const lines = [['Guest', 'District', 'Seat', 'Door code', 'Bought by', 'Phone', 'Email', 'Checked in']]
    .concat(tickets.sort((a, b) => a.district - b.district || a.seat - b.seat).map((t) => [
      t.guest_name, DISTRICTS[t.district - 1].name, t.seat, t.code, t.order.buyer_name, t.order.phone, t.order.email, t.checked_in_at ? when(t.checked_in_at) : '',
    ]));
  const blob = new Blob(['﻿' + lines.map((l) => l.map(cell).join(',')).join('\r\n')], { type: 'text/csv' });
  const a = el('a', { href: URL.createObjectURL(blob), download: `daggers-ball-guests-${day(new Date().toISOString())}.csv` });
  a.click();
  URL.revokeObjectURL(a.href);
}

$('login').onsubmit = (e) => { e.preventDefault(); pin = $('pin').value; $('error').hidden = true; load(); };
$('refresh').onclick = () => load();
$('lock').onclick = () => lock();
$('search').oninput = () => data && renderList();
$('csv').onclick = () => data && csv();
for (const b of $('tabs').children) {
  b.onclick = () => {
    tab = b.id.slice(4);
    for (const x of $('tabs').children) x.setAttribute('aria-selected', x === b);
    if (data) renderList();
  };
}
timer = setInterval(() => { if (data && !document.hidden) load(true); }, 60000);
if (pin) load(); else $('pin').focus();
