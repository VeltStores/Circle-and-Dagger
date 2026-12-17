const $ = (id) => document.getElementById(id);
const el = (tag, props = {}) => Object.assign(document.createElement(tag), props);
const result = $('result');
// Kept on this phone so staff type it once; each scan opens a new tab.
$('pin').value = localStorage.getItem('door-pin') || '';
$('code').value = new URLSearchParams(location.search).get('code') || '';

const show = (kind, title, text) => {
  result.hidden = false;
  result.className = `result ${kind}`;
  result.replaceChildren(el('h3', { textContent: title }), el('p', { textContent: text }));
};
async function ask(admit) {
  const code = $('code').value.replace(/\s/g, '');
  show('', 'Checking…', '');
  try {
    const res = await fetch('/api/door', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: $('pin').value, code, admit }),
    });
    const data = await res.json();
    if (res.status === 401) localStorage.removeItem('door-pin');
    if (!res.ok) return show('bad', 'Do not admit', data.error);
    localStorage.setItem('door-pin', $('pin').value);
    const where = `${data.district}, seat ${data.seat}`;
    if (data.already) return show('bad', 'Already used', `${data.name} came in at ${new Date(data.at).toLocaleTimeString()}. ${where}.`);
    if (admit) return show('good', `${data.name} is in`, where);
    show('', data.name, where);
    const button = el('button', { className: 'btn', type: 'button', textContent: 'Admit guest' });
    button.onclick = () => { button.disabled = true; ask(true); };
    result.append(button);
  } catch { show('bad', 'No connection', 'Try again.'); }
}
$('form').onsubmit = (e) => { e.preventDefault(); ask(false); };
if ($('pin').value && $('code').value) ask(false);
