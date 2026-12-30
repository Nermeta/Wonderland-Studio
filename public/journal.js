/* The Journal: quick private notes while you're away. It works with a poor signal: what you type and any note that hasn't
   been sent stay in this browser until the Studio has them. app.js hands it what it needs. */
const Journal = ({ api, json, el, esc, toast, store, compile }) => {
  const $ = s => document.querySelector(s);
  const QUEUE = 'ws.journal.queue', DRAFT = 'ws.journal.draft', TRIP = 'ws.journal.trip', SIDE = 'ws.journal.side', SEEN = 'ws.journal.trips';
  const parse = (k, or) => { try { return JSON.parse(store.get(k)) || or; } catch { return or; } };
  let trips = parse(SEEN, []), notes = [], pins = [], kinds = [], queue = parse(QUEUE, []), trip = store.get(TRIP) || '', kind = 'found', loaded = false, sending = false, leftOut = new Set();

  const newId = () => [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, '0')).join('');
  const now = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); }; // where you are, not UTC
  const button = (text, cls, fn) => { const b = el('button', cls, esc(text)); b.type = 'button'; b.addEventListener('click', () => fn(b)); return b; };
  const current = () => trips.find(t => t.id === trip);
  const mine = () => [...notes, ...queue.filter(q => !q.pin && !notes.some(n => n.id === q.id))].filter(n => n.trip === trip).sort((a, b) => a.at.localeCompare(b.at));
  const keepQueue = () => store.set(QUEUE, JSON.stringify(queue));
  const day = at => new Date(at.slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
  const FALLBACK = [['looking', 'Looking for'], ['found', 'Found out'], ['surprise', 'Surprised me'], ['question', 'Still wondering']].map(([id, label]) => ({ id, label }));

  function take(j) {
    trips = j.trips; notes = j.notes; pins = j.pins; if (j.kinds) kinds = j.kinds; loaded = true;
    store.set(SEEN, JSON.stringify(trips));
    if (!current()) pick((trips.filter(t => !t.done).pop() || trips[trips.length - 1] || { id: '' }).id);
  }
  function pick(id) { trip = id; leftOut = new Set(); store.set(TRIP, id); }
  const change = async (path, method, body) => take(await api('/api/journal' + path, body ? json(method, body) : { method }));
  const attempt = async fn => { try { await fn(); } catch (e) { toast(e.message, true); } draw(); };

  /** Send what is waiting, oldest first. A note leaves this browser's list only once the Studio has it. */
  async function send() {
    if (sending || !queue.length) return;
    sending = true;
    try {
      for (const q of [...queue]) {
        try { const { why, pin, ...item } = q; await change(pin ? '/pins' : '/notes', 'POST', item); queue = queue.filter(x => x.id !== q.id); keepQueue(); }
        catch (e) {
          if (e.status !== 400 && e.status !== 404) break; // no signal or signed out: later ones would fail too
          q.why = e.message; keepQueue();
        }
      }
    } finally { sending = false; draw(); }
  }

  async function open() {
    draw(); $('#jn-text').value = store.get(DRAFT) || '';
    try { take(await api('/api/journal')); } catch (e) { if (!trips.length) toast(e.message, true); }
    draw(); side(store.get(SIDE) === 'map' ? 'map' : 'notes'); send();
  }

  function add() {
    const box = $('#jn-text'), text = box.value.trim();
    if (!text || !current()) return box.focus();
    queue.push({ id: newId(), trip, at: now(), kind, text }); keepQueue();
    box.value = ''; store.set(DRAFT, ''); draw(); box.focus();
    send().then(() => toast(queue.length ? 'Kept on this device. It sends when you have a signal.' : 'Saved in your journal.'));
  }

  function start() {
    const name = prompt('Name this trip. Only you see it, and you can change it later.');
    if (!name || !name.trim()) return;
    attempt(async () => { const id = newId(); await change('/trips', 'POST', { id, name }); pick(id); });
  }

  function noteRow(n) {
    const waiting = queue.some(q => q.id === n.id), li = el('li', 'jn-note'), label = ((kinds.length ? kinds : FALLBACK).find(k => k.id === n.kind) || {}).label || '';
    const pickIt = el('input'); pickIt.type = 'checkbox'; pickIt.checked = !leftOut.has(n.id); pickIt.setAttribute('aria-label', 'Use this note in the journey');
    pickIt.addEventListener('change', () => { if (pickIt.checked) leftOut.delete(n.id); else leftOut.add(n.id); drawFoot(); });
    const main = el('div', 'jn-main', `<div class="m"><b>${esc(label)}</b> <span>${esc(n.at.slice(11))}</span>${waiting ? ` <span class="pill warn">${n.why ? 'not accepted' : 'on this device, not sent yet'}</span>` : ''}</div><p>${esc(n.text)}</p>${n.why ? `<p class="hint">${esc(n.why)}</p>` : ''}`);
    const tools = el('div', 'jn-tools');
    if (!waiting) tools.append(button('Edit', 'linkish small', () => edit(li, n)));
    tools.append(button('Delete', 'linkish small', () => {
      if (!confirm('Delete this note?')) return;
      if (waiting) { queue = queue.filter(q => q.id !== n.id); keepQueue(); draw(); } else attempt(() => change('/notes/' + n.id, 'DELETE'));
    }));
    main.appendChild(tools); li.append(pickIt, main); return li;
  }
  function edit(li, n) {
    const box = el('textarea'); box.value = n.text; box.rows = 5; box.setAttribute('aria-label', 'Edit note');
    let k = n.kind; const chips = el('div', 'jn-kinds'); const paint = () => drawKinds(chips, k, id => { k = id; paint(); }); paint();
    const row = el('div', 'share-row'); row.append(button('Save', 'btn btn-primary', () => attempt(() => change('/notes/' + n.id, 'PUT', { text: box.value, kind: k }))), button('Cancel', 'btn', draw));
    const f = el('div', 'jn-main'); f.append(chips, box, row); li.replaceChildren(f); box.focus();
  }
  function drawKinds(root, on, go) {
    root.replaceChildren(...(kinds.length ? kinds : FALLBACK).map(k => { const b = button(k.label, 'jn-kind', () => go(k.id)); b.setAttribute('aria-pressed', String(k.id === on)); return b; }));
  }

  // ---------- the map ----------
  const map = PinMap({
    el, esc, toast, store, button,
    actions: {
      find: (q, near) => api('/api/journal/find-place', json('POST', { q, near })),
      /** True once the pin is safe: in the Studio, or waiting here for a signal. */
      async save({ id, at, kind: k, name, note, lat, lng, trip: t, date }) {
        const pin = { kind: k, name, note, lat, lng, trip: t, date };
        if (id) { try { await change('/pins/' + id, 'PUT', pin); } catch (e) { toast(e.message, true); return false; } draw(); return true; }
        const q = { pin: true, id: newId(), at: now(), ...pin }; queue.push(q); keepQueue(); draw();
        send().then(() => toast(queue.some(x => x.id === q.id) ? 'Kept on this device. It sends when you have a signal.' : 'Pinned.'));
        return true;
      },
      remove(p) { if (p.waiting) { queue = queue.filter(q => q.id !== p.id); keepQueue(); draw(); } else attempt(() => change('/pins/' + p.id, 'DELETE')); }
    }
  });
  function side(name) {
    store.set(SIDE, name); $('#jn-side-notes').hidden = name === 'map'; $('#jn-side-map').hidden = name !== 'map';
    for (const [id, n] of [['#jn-tab-notes', 'notes'], ['#jn-tab-map', 'map']]) { $(id).classList.toggle('on', n === name); $(id).setAttribute('aria-pressed', String(n === name)); }
    if (name === 'map') map.open();
  }
  $('#jn-tab-notes').addEventListener('click', () => side('notes'));
  $('#jn-tab-map').addEventListener('click', () => side('map'));

  function drawFoot() {
    const n = mine().filter(x => !leftOut.has(x.id)).length, b = $('#jn-compile');
    b.textContent = n ? `Make a journey from ${n} note${n === 1 ? '' : 's'}` : 'Choose at least one note'; b.disabled = !n || !loaded;
  }
  function draw() {
    const t = current(), sel = $('#jn-trip'), all = mine();
    map.set([...pins, ...queue.filter(q => q.pin && !pins.some(p => p.id === q.id)).map(q => ({ ...q, waiting: true }))], trips, t && !t.done ? t.id : '');
    sel.innerHTML = trips.map(x => `<option value="${esc(x.id)}">${esc(x.name)}${x.done ? ' (home)' : ''}</option>`).join(''); sel.value = trip;
    $('#jn-pick').hidden = !t; $('#jn-write').hidden = !t; $('#jn-none').hidden = !!t; $('#jn-foot').hidden = !all.length;
    if (!t) return;
    $('#jn-done').textContent = t.done ? 'Still away' : 'I’m home';
    $('#jn-remove').hidden = !!all.length;
    drawKinds($('#jn-kinds'), kind, id => { kind = id; draw(); $('#jn-text').focus(); });
    const root = $('#jn-notes'); root.replaceChildren();
    for (const d of [...new Set(all.map(n => n.at.slice(0, 10)))].reverse()) {
      const ul = el('ul', 'jn-day'); all.filter(n => n.at.startsWith(d)).reverse().forEach(n => ul.appendChild(noteRow(n)));
      root.append(el('h3', null, esc(day(d))), ul);
    }
    if (!all.length) root.appendChild(el('p', 'muted', 'No notes yet. One line is enough.'));
    drawFoot();
  }

  /** The chosen notes under the Journey template's headings, oldest first, without their dates and times. */
  function make() {
    const used = mine().filter(n => !leftOut.has(n.id)); if (!used.length) return;
    const body = kinds.map(k => [`## ${k.heading}`, ...used.filter(n => n.kind === k.id).map(n => n.text)].join('\n\n')).join('\n\n') + '\n';
    compile({ title: current().name, body, at: used[used.length - 1].at });
  }

  $('#jn-trip').addEventListener('change', e => { pick(e.target.value); draw(); });
  for (const id of ['#jn-start', '#jn-new']) $(id).addEventListener('click', start);
  $('#jn-rename').addEventListener('click', () => { const t = current(), name = prompt('Name this trip', t.name); if (name && name.trim()) attempt(() => change('/trips/' + t.id, 'PUT', { name })); });
  $('#jn-done').addEventListener('click', () => { const t = current(); attempt(() => change('/trips/' + t.id, 'PUT', { done: !t.done })); });
  $('#jn-remove').addEventListener('click', () => { if (confirm('Remove this trip?')) attempt(() => change('/trips/' + trip, 'DELETE')); });
  $('#jn-text').addEventListener('input', e => store.set(DRAFT, e.target.value));
  $('#jn-text').addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); add(); } });
  $('#jn-add').addEventListener('click', add);
  $('#jn-compile').addEventListener('click', make);
  addEventListener('online', send);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) send(); });
  return { open, send, away: async () => { const j = await api('/api/journal'); return j.trips.filter(t => !t.done).map(t => t.name); } };
};
