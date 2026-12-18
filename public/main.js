import { COUNTDOWN_TO, DISTRICTS, naira, PRICE, WHATSAPP } from './config.js';

const SHOW_LEFT_AT = 30; // seats left before the page shows an exact count

const $ = (id) => document.getElementById(id);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };

/* ---------- Hero lantern ---------- */
{
  const hero = $('hero');
  const room = hero.querySelector('.room');
  let pos = { x: 0.36, y: 0.5 }, goal = { ...pos }, lastMove = -1e9, visible = true, running = false, found = false;

  // The gunman's torso in the 832 x 1248 artwork, converted to room coordinates.
  const killer = () => {
    const w = room.clientWidth, h = room.clientHeight;
    const scale = Math.max(w / 832, h / 1248);
    const align = innerWidth <= 860 ? 0.78 : 0.5;
    return { x: ((w - 832 * scale) * align + 570 * scale) / w, y: (200 * scale) / h };
  };
  const paint = () => {
    hero.style.setProperty('--lx', `${pos.x * 100}%`);
    hero.style.setProperty('--ly', `${pos.y * 100}%`);
  };
  const frame = (t) => {
    if (!visible) { running = false; return; }
    const k = killer();
    if (t - lastMove > 3500) { // left alone, the lantern wanders past him
      goal = { x: k.x + Math.sin(t / 2100) * 0.2, y: k.y + 0.03 + Math.sin(t / 1300) * 0.12 };
    }
    pos.x += (goal.x - pos.x) * 0.07;
    pos.y += (goal.y - pos.y) * 0.07;
    paint();
    if (!found && t - lastMove < 3500 && Math.hypot((pos.x - k.x) * room.clientWidth, (pos.y - k.y) * room.clientHeight) < 130) {
      found = true;
      $('whisper').textContent = 'You weren’t supposed to see him.';
    }
    requestAnimationFrame(frame);
  };
  if (calm) { pos = killer(); paint(); } else {
    hero.addEventListener('pointermove', (e) => {
      const r = room.getBoundingClientRect();
      goal = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
      lastMove = performance.now();
    });
    new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (visible && !running) { running = true; requestAnimationFrame(frame); }
    }).observe(hero);
  }
}

/* ---------- Draw a card ---------- */
{
  // Same mix as a real table of twelve.
  const ROLES = [
    { key: 'mafia', name: 'Mafia', n: 3, text: 'You already know who the other two are. Smile, shake hands, and let the table blame somebody else.' },
    { key: 'sheriff', name: 'Sheriff', n: 1, text: 'Each night you may investigate one person at your table. Knowing the truth is easy. Making them believe you is not.' },
    { key: 'angel', name: 'Angel', n: 1, text: 'Each night you choose one person to protect. Guess right and someone lives to see dawn.' },
    { key: 'successor', name: 'Successor', n: 1, text: 'You begin as nobody. Then somebody powerful dies, and what was theirs becomes yours.' },
    { key: 'townsman', name: 'Townsman', n: 6, text: 'No badge. No power. Only your instincts, and one vote that could condemn the wrong person.' },
  ];
  const hand = $('hand');
  const start = { title: $('fate-title').textContent, text: $('fate-text').textContent };
  let role;

  const draw = () => {
    let r = Math.random() * 12;
    return ROLES.find((x) => (r -= x.n) < 0) || ROLES[4];
  };
  const pick = (card) => {
    if (hand.classList.contains('drawn')) return;
    role = draw();
    const front = el('span', { className: 'face front' },
      el('img', { src: `/assets/card-${role.key}.jpg`, alt: `${role.name} card`, width: 600, height: 900 }));
    card.append(front);
    card.classList.add('picked');
    hand.classList.add('drawn');
    for (const c of hand.children) c.tabIndex = -1;
    $('fate-title').textContent = role.name;
    $('fate-text').textContent = role.text;
    $('fate-actions').hidden = false;
    $('share').focus({ preventScroll: true });
  };
  const deal = () => {
    hand.classList.remove('drawn');
    hand.replaceChildren(...[-2, -1, 0, 1, 2].map((i, n) => {
      const card = el('button', { className: 'card', type: 'button', ariaLabel: `Face-down card ${n + 1} of 5` });
      card.style.setProperty('--i', i);
      card.innerHTML = '<span class="face back"><img src="/assets/card-back.jpg" width="600" height="900" alt=""></span>';
      card.onclick = () => pick(card);
      return card;
    }));
  };
  deal();
  $('again').onclick = () => {
    deal();
    $('fate-title').textContent = start.title;
    $('fate-text').textContent = start.text;
    $('fate-actions').hidden = true;
    hand.children[2].focus({ preventScroll: true });
  };
  $('share').onclick = async () => {
    const text = `I drew ${role.name} for The Dagger's Ball. Akure, Saturday 26 December, 3pm. Who would you be?`;
    const url = `${location.origin}/#fate`;
    if (navigator.share) {
      try { await navigator.share({ title: "The Dagger's Ball", text, url }); return; }
      catch (err) { if (err.name === 'AbortError') return; }
    }
    open(`https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`, '_blank', 'noopener');
  };
}

/* ---------- The city ---------- */
let showSeats = () => {};
{
  const NS = 'http://www.w3.org/2000/svg';
  const map = $('map');
  const svg = (tag, attrs, ...kids) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    n.append(...kids);
    return n;
  };
  const polar = (cx, cy, r, a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  const label = (x, y, text, cls = '') => { const t = svg('text', { x, y, class: cls }); t.textContent = text; return t; };
  let chosen = 0, sold = null, busy = false;

  const tables = DISTRICTS.map((d, i) => {
    const [x, y] = polar(310, 322, 206, -Math.PI / 2 + (i * 2 * Math.PI) / 5);
    const words = d.name.split(' ');
    const lines = words.length === 3 ? [words[0], words[1], words[2]] : words;
    const chairs = Array.from({ length: 12 }, (_, s) => {
      const [cx, cy] = polar(x, y, 87, (s * Math.PI) / 6);
      return svg('circle', { class: 'chair', cx, cy, r: 10 });
    });
    const g = svg('g', { class: 'table', role: 'button', tabindex: 0, 'aria-pressed': false, 'aria-label': d.name, style: `--d:${d.color}` },
      svg('circle', { cx: x, cy: y, r: 98, fill: 'transparent' }),
      svg('circle', { class: 'top-face', cx: x, cy: y, r: 67 }), ...chairs,
      ...lines.map((w, n) => label(x, y + 9 + (n - (lines.length - 1) / 2) * 26, w)));
    g.onclick = () => choose(i);
    g.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(i); } };
    return { g, x, y, chairs };
  });
  const centre = svg('g', {});
  map.append(centre, ...tables.map((t) => t.g));

  const choose = (i) => {
    chosen = i;
    const d = DISTRICTS[i];
    tables.forEach((t, n) => t.g.setAttribute('aria-pressed', n === i));
    $('district').style.setProperty('--d', d.color);
    $('d-name').textContent = d.name;
    $('d-text').textContent = d.text;
    $('d-seats').textContent = sold ? (sold[i] === 12 ? 'All 12 seats taken' : `${sold[i]} of 12 seats taken`) : '12 seats, 3 of them Mafia';
  };
  const travel = (to, shape, ms) => {
    const a = tables[chosen], b = tables[to];
    const mark = svg('circle', { r: shape === 'bullet' ? 7 : 13, fill: shape === 'bullet' ? '#fff' : DISTRICTS[chosen].color, stroke: '#fbe9dc', 'stroke-width': 3 });
    const trail = svg('line', { x1: a.x, y1: a.y, x2: a.x, y2: a.y, stroke: '#d2353d', 'stroke-width': 4, 'stroke-dasharray': '10 8' });
    map.append(trail, mark);
    const t0 = performance.now();
    return new Promise((done) => {
      const step = (t) => {
        const p = calm ? 1 : Math.min((t - t0) / ms, 1);
        const x = a.x + (b.x - a.x) * p, y = a.y + (b.y - a.y) * p;
        mark.setAttribute('cx', x); mark.setAttribute('cy', y);
        trail.setAttribute('x2', x); trail.setAttribute('y2', y);
        if (p < 1) return requestAnimationFrame(step);
        setTimeout(() => { trail.remove(); mark.remove(); }, 500);
        done();
      };
      requestAnimationFrame(step);
    });
  };
  const lower = (name) => name.replace(/^The /, 'the ');
  const act = async (shape, ms, say) => {
    if (busy) return;
    busy = true;
    const from = DISTRICTS[chosen], to = (chosen + 1) % 5;
    await travel(to, shape, ms);
    const { g } = tables[to];
    g.classList.add('hit');
    setTimeout(() => g.classList.remove('hit'), 950);
    $('dawn').textContent = say(lower(from.name), lower(DISTRICTS[to].name));
    choose(to);
    busy = false;
  };
  $('shoot').onclick = () => act('bullet', 420, (a, b) => `Dawn breaks. Gunfire echoed from ${a} into ${b} last night.`);
  $('exile').onclick = () => act('guest', 1300, (a, b) => `A stranger from ${a} has crossed into ${b}. Refugee, or spy?`);

  showSeats = (data) => {
    centre.replaceChildren();
    sold = null;
    if (data && data.left <= SHOW_LEFT_AT) { // sold chairs light up only once seats are scarce
      sold = data.districts;
      tables.forEach((t, i) => t.chairs.forEach((c, s) => c.classList.toggle('sold', s < sold[i])));
      centre.append(label(310, 340, data.left, 'big'), label(310, 372, data.left === 1 ? 'seat left' : 'seats left'));
    } else centre.append(label(310, 340, '60', 'big'), label(310, 372, 'seats'));
    choose(chosen);
  };
  showSeats(null);
}

/* ---------- Countdown ---------- */
{
  const units = [['days', 864e5, 1e9], ['hours', 36e5, 24], ['minutes', 6e4, 60], ['seconds', 1e3, 60]];
  const cells = units.map(([name]) => { const b = el('b'); $('clock').append(el('div', {}, b, name)); return b; });
  const tick = () => {
    const ms = Math.max(Date.parse(COUNTDOWN_TO) - Date.now(), 0);
    if (!ms) { $('clock').hidden = true; return; }
    units.forEach(([, size, mod], i) => { cells[i].textContent = String(Math.floor(ms / size) % mod).padStart(2, '0'); });
    setTimeout(tick, 1000 - (Date.now() % 1000));
  };
  tick();
}

/* ---------- Registration and payment ---------- */
{
  const form = $('form'), payBtn = $('pay'), errorBox = $('error');
  const draft = JSON.parse(sessionStorage.getItem('draft') || 'null') || { names: [''], email: '', phone: '' };
  let names = draft.names, left = null, open = true, sending = false;

  const save = () => sessionStorage.setItem('draft', JSON.stringify({ names, email: form.email.value, phone: form.phone.value }));
  const fail = (message, input) => {
    errorBox.textContent = message;
    errorBox.hidden = !message;
    form.querySelectorAll('[aria-invalid]').forEach((i) => i.removeAttribute('aria-invalid'));
    if (input) { input.setAttribute('aria-invalid', 'true'); input.focus(); }
  };
  const refresh = () => {
    const n = names.length, full = left === 0;
    $('qty').textContent = n;
    $('less').disabled = n === 1;
    $('more').disabled = n >= Math.min(6, left || 6);
    $('p-name').textContent = names[0].trim() || 'Your name here';
    $('p-stamp').textContent = n === 1 ? 'Admit one' : `Admit ${['two', 'three', 'four', 'five', 'six'][n - 2]}`;
    payBtn.disabled = sending || full || !open;
    payBtn.textContent = !open ? 'Ticket sales have closed' : full ? 'No seats free right now' : sending ? 'Holding your seats…' : `Pay ${naira(PRICE * n)}`;
  };
  const drawGuests = () => {
    $('guests').replaceChildren(...names.map((value, i) => {
      const input = el('input', { id: `guest-${i}`, value, maxLength: 60, autocomplete: i ? 'off' : 'name', required: true });
      input.oninput = () => { names[i] = input.value; refresh(); save(); };
      return el('label', { htmlFor: input.id }, i ? `Guest ${i + 1} full name` : 'Your full name', input);
    }));
    refresh();
  };
  const loadSeats = async () => {
    try {
      const res = await fetch('/api/availability');
      if (!res.ok) throw new Error(res.status);
      const data = await res.json();
      left = data.left; open = data.open;
      // Early on an exact count reads as "nobody is coming", so it appears only once seats are scarce.
      document.querySelectorAll('[data-left]').forEach((n) => {
        n.hidden = !open;
        n.classList.toggle('urgent', left <= 10);
        n.textContent = !left ? 'No seats free right now'
          : left <= 10 ? `Last ${left} ${left === 1 ? 'seat' : 'seats'}`
          : left <= SHOW_LEFT_AT ? `Only ${left} seats left`
          : 'Only 60 seats. No second night.';
      });
      showSeats(data);
      refresh();
    } catch (err) { console.warn('Seat count unavailable', err); } // the page still sells; the server enforces the limit
  };

  form.email.value = draft.email;
  form.phone.value = draft.phone;
  form.addEventListener('input', () => { save(); fail(''); });
  $('less').onclick = () => { names = names.slice(0, -1); drawGuests(); save(); };
  $('more').onclick = () => { names = [...names, '']; drawGuests(); save(); };
  drawGuests();
  loadSeats();
  setInterval(() => { if (!document.hidden) loadSeats(); }, 30000);

  form.onsubmit = async (e) => {
    e.preventDefault();
    if (sending) return;
    const missing = names.findIndex((n) => n.trim().length < 2);
    if (missing >= 0) return fail(missing ? `Enter a name for guest ${missing + 1}.` : 'Enter your full name.', $(`guest-${missing}`));
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.value.trim())) return fail('Enter a valid email address.', form.email);
    if (!/^\d{10,15}$/.test(form.phone.value.replace(/[\s()+-]/g, ''))) return fail('Enter a valid WhatsApp number.', form.phone);
    fail('');
    sending = true; refresh();
    try {
      const res = await fetch('/api/checkout', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ guests: names, email: form.email.value, phone: form.phone.value }),
      });
      const data = await res.json();
      if (!res.ok) { fail(data.error); if (res.status === 409) loadSeats(); return; }

      localStorage.setItem('ticket', data.reference);
      const done = `/ticket?reference=${encodeURIComponent(data.reference)}`;
      if (data.accessCode && window.PaystackPop) {
        new window.PaystackPop().resumeTransaction(data.accessCode, {
          onSuccess: () => { location.href = done; },
          onCancel: () => fail('Payment was closed before it finished. Press Pay to try again.'),
          onError: () => { location.href = data.url; },
        });
      } else location.href = data.url;
    } catch (err) {
      console.error(err);
      fail('We could not reach the ticket desk. Check your connection and try again.');
    } finally { sending = false; refresh(); }
  };
}

/* ---------- Footer and sticky button ---------- */
{
  const mine = localStorage.getItem('ticket');
  if (mine) {
    $('mine').hidden = false;
    $('mine').firstChild.href = `/ticket?reference=${encodeURIComponent(mine)}`;
  }
  if (WHATSAPP) {
    $('contact').hidden = false;
    $('contact').append('Questions? ', el('a', { href: `https://wa.me/${WHATSAPP}`, textContent: 'WhatsApp us on 0908 491 7483', target: '_blank', rel: 'noopener' }));
  }
  const inView = new Set();
  const watch = new IntersectionObserver((entries) => {
    for (const e of entries) inView[e.isIntersecting ? 'add' : 'delete'](e.target);
    $('sticky')?.classList.toggle('on', inView.size === 0);
  });
  [$('hero'), $('claim')].forEach((n) => watch.observe(n));
}
