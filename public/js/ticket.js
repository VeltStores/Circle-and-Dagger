import { DISTRICTS, EVENT_TIME, WHATSAPP } from '/config.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const params = new URLSearchParams(location.search);
const reference = params.get('reference') || '';
const code = params.get('code') || '';
const field = (name, value) => el('p', { className: 'field' }, el('small', { textContent: name }), el('b', { textContent: value }));
const support = `https://wa.me/${WHATSAPP}`;
const help = ' Message us on WhatsApp and quote this reference: ';
// Nigerian numbers typed as 0803... become 234803... for WhatsApp links.
const waNumber = (phone) => {
  const d = String(phone || '').replace(/\D/g, '');
  return d.length === 11 && d[0] === '0' ? `234${d.slice(1)}` : d.length === 10 ? `234${d}` : d;
};
const waLink = (text, to = '') => `https://wa.me/${to}?text=${encodeURIComponent(text)}`;

$('help').append('Questions? ', el('a', { href: support, textContent: 'Message us on WhatsApp', target: '_blank', rel: 'noopener' }), '.');

const say = (title, text) => {
  $('title').textContent = title;
  $('text').textContent = text;
  $('actions').replaceChildren();
};
const action = (label, props) => {
  const node = props.href
    ? el('a', { className: 'btn', textContent: label, target: '_blank', rel: 'noopener', ...props })
    : el('button', { className: 'btn ghost', type: 'button', textContent: label, ...props });
  $('actions').append(node);
  return node;
};

function ticket(t, order, i) {
  const d = DISTRICTS[t.district - 1];
  const card = el('article', { className: 'ticket' });
  card.style.setProperty('--d', d.color);
  const district = el('div', { className: 'field' }, el('small', { textContent: 'District' }));
  const seal = el('button', { className: 'seal', type: 'button', textContent: 'Break the seal' });
  seal.onclick = () => {
    card.classList.add('open');
    const name = el('b', { textContent: `${d.name}, seat ${t.seat}`, tabIndex: -1 });
    seal.replaceWith(name);
    name.focus();
  };
  district.append(seal);
  card.append(field('Guest', t.name), district, field('When', `Saturday 26 December 2026. ${order.time || EVENT_TIME}`));
  card.append(field('Where', order.venue || 'Akure. Venue revealed here before the night'));
  if (window.qrcode) {
    const qr = window.qrcode(0, 'M');
    qr.addData(`${location.origin}/door?code=${t.code}`);
    qr.make();
    const box = el('div', { className: 'qr' });
    box.innerHTML = qr.createSvgTag({ scalable: true, margin: 2 });
    box.firstChild.setAttribute('role', 'img');
    box.firstChild.setAttribute('aria-label', `Door code ${t.code}`);
    card.append(box);
  }
  card.append(el('p', { className: 'code', textContent: `Door code ${t.code.match(/.{1,4}/g).join(' ')}` }));
  if (!order.single && i > 0) { // guest 1 is the buyer, who already has this page
    const link = `${location.origin}/ticket?code=${t.code}`;
    card.append(el('a', {
      className: 'btn wa', target: '_blank', rel: 'noopener',
      href: waLink(`${t.name}, here is your ticket for The Dagger's Ball. Saturday 26 December, doors 3pm, Akure. Show the code at the door: ${link}`),
      textContent: `Send ${t.name.split(' ')[0]} their ticket`,
    }));
  }
  return card;
}

function showPaid(order) {
  const many = order.tickets.length > 1;
  if (!order.single) {
    localStorage.setItem('ticket', reference);
    sessionStorage.removeItem('draft');
  }
  say(order.single ? 'Your seat is claimed' : many ? 'Your seats are claimed' : 'Your seat is claimed',
    order.single || !many
      ? 'Show the code below at the door. Keep this link private: anyone with it can use your ticket.'
      : 'Each guest has their own door code. Use the buttons to send every guest their own ticket on WhatsApp.');
  if (!order.single) {
    const text = `My ticket${many ? 's' : ''} for The Dagger's Ball, Saturday 26 December, doors 3pm: ${location.href}`;
    action('Save to my WhatsApp', { href: waLink(text, waNumber(order.phone)) }).classList.add('wa');
  }
  const copy = action('Copy link', {});
  copy.onclick = async () => {
    try { await navigator.clipboard.writeText(location.href); copy.textContent = 'Link copied'; }
    catch { copy.textContent = 'Copy it from the address bar'; }
  };
  if (!order.venue) {
    $('venue').hidden = false;
    $('venue').textContent = 'The venue will appear on this page before the night. Check back, or save this link.';
  }
  $('tickets').replaceChildren(...order.tickets.map((t, i) => ticket(t, order, i)));
}

async function check(tries = 0) {
  let order;
  try {
    const res = await fetch(code ? `/api/ticket?code=${encodeURIComponent(code)}` : `/api/ticket?reference=${encodeURIComponent(reference)}`);
    order = await res.json();
    if (res.status === 404) { say('No ticket here', order.error); action('Find my ticket', { onclick: () => { location.href = '/ticket'; } }); return; }
    if (!res.ok) order = { status: 'pending' };
  } catch { order = { status: 'pending' }; }

  if (order.status === 'paid') showPaid(order);
  else if (order.status === 'oversold') {
    say('The last seat went before you', `Your payment arrived after your hold ran out, and no seats remain. You are owed a full refund.${help}${reference}`);
    action('Message us on WhatsApp', { href: support });
  } else if (order.status === 'review') {
    say('We need to check this payment', `The amount received does not match your order.${help}${reference}`);
    action('Message us on WhatsApp', { href: support });
  } else if (tries < 12) setTimeout(() => check(tries + 1), 3000);
  else {
    say('Payment not confirmed yet', 'If you were debited, do not pay again. Bank transfers can take a while, and this page will show your ticket once the money lands. If you have not paid, your held seats will be released.');
    action('Check again', { onclick: () => { say('Checking with the bank', 'One moment.'); check(9); } });
  }
}

function finder() {
  say('Find your ticket', 'Enter the email and WhatsApp number you used when you paid.');
  const form = $('find'), error = $('f-error');
  form.hidden = false;
  form.onsubmit = async (e) => {
    e.preventDefault();
    error.hidden = true;
    const button = form.querySelector('button');
    button.disabled = true;
    try {
      const res = await fetch('/api/find', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: $('f-email').value, phone: $('f-phone').value }),
      });
      const data = await res.json();
      if (!res.ok) { error.textContent = data.error; error.hidden = false; return; }
      if (data.references.length === 1) { location.href = `/ticket?reference=${data.references[0]}`; return; }
      $('tickets').replaceChildren(...data.references.map((r, i) =>
        el('a', { className: 'btn', href: `/ticket?reference=${r}`, textContent: `Open booking ${i + 1}` })));
    } catch {
      error.textContent = 'No connection. Try again.'; error.hidden = false;
    } finally { button.disabled = false; }
  };
}

if (code || reference) check();
else {
  const saved = localStorage.getItem('ticket');
  if (saved) location.replace(`/ticket?reference=${encodeURIComponent(saved)}`);
  else finder();
}
