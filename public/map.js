/* The Journal's map: private pins for memories and places. journal.js owns the pins; this draws them and asks for new ones.
   The map pictures and place search come from OpenStreetMap, which sees the area on screen and the words searched for, but never the pins. */
const PinMap = ({ el, esc, toast, store, button, actions }) => {
  const $ = s => document.querySelector(s), VIEW = 'ws.map.view';
  const KINDS = [['memory', 'Memory', '♥'], ['favorite', 'Favorite place', '★'], ['learned', 'Learned here', '✎'], ['want', 'Want to go', '⚑']].map(([id, label, glyph]) => ({ id, label, glyph }));
  let L, map, layer, draft, draftMark, pins = [], trips = [], trip = '', dated = false, show = 'all', marks = {}, starting;
  const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const dateOf = p => ('date' in p ? p.date : p.kind === 'want' ? '' : p.at.slice(0, 10)); // one still waiting from before pins had dates
  const nice = d => new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
  const kindOf = id => KINDS.find(k => k.id === id) || KINDS[0];
  const icon = (k, on) => L.divIcon({ className: '', html: `<span class="mp-pin ${k.id}${on ? ' on' : ''}">${k.glyph}</span>`, iconSize: [34, 34], iconAnchor: [17, 17] });

  /** Leaflet is only fetched the first time the map is opened. */
  const library = () => new Promise((ok, no) => {
    if (window.L) return ok(window.L);
    const css = el('link'); css.rel = 'stylesheet'; css.href = 'vendor/leaflet/leaflet.css'; document.head.appendChild(css);
    const s = el('script'); s.src = 'vendor/leaflet/leaflet.js'; s.onload = () => ok(window.L); s.onerror = () => { s.remove(); no(new Error('The map could not load. Check your connection, then open it again.')); };
    document.head.appendChild(s);
  });
  async function begin() {
    L = await library();
    map = L.map('mp-map', { worldCopyJump: true, minZoom: 2 });
    // OpenStreetMap refuses requests that don't say which site they come from; this sends the Studio's address and nothing after it
    const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, referrerPolicy: 'strict-origin-when-cross-origin', attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' }).addTo(map);
    tiles.on('tileerror', () => { $('#mp-note').hidden = false; }).on('tileload', () => { $('#mp-note').hidden = true; });
    layer = L.layerGroup().addTo(map);
    let v = null; try { v = JSON.parse(store.get(VIEW)); } catch { /* start fresh */ }
    if (v && [v.lat, v.lng, v.z].every(Number.isFinite)) map.setView([v.lat, v.lng], v.z);
    else if (pins.length) map.fitBounds(pins.map(p => [p.lat, p.lng]), { maxZoom: 13, padding: [40, 40] });
    else map.setView([25, 10], 2);
    map.on('moveend', () => { const c = map.getCenter(); store.set(VIEW, JSON.stringify({ lat: c.lat, lng: c.lng, z: map.getZoom() })); });
    map.on('click', e => place(e.latlng));
  }
  async function open() {
    try { await (starting = starting || begin()); } catch (e) { starting = null; return toast(e.message, true); }
    map.invalidateSize(); draw();
  }

  /** Put the pin being written here, starting one if there isn't one. */
  function place(at) {
    const p = L.latLng(at).wrap(), spot = { lat: +p.lat.toFixed(6), lng: +p.lng.toFixed(6) };
    if (draft) { Object.assign(draft, spot); return drawDraft(); }
    write({ id: null, name: '', note: '', kind: show === 'all' ? 'memory' : show, trip, ...spot });
  }
  function write(p) {
    draft = { ...p }; $('#mp-name').value = p.name; $('#mp-text').value = p.note || '';
    $('#mp-date').value = p.id ? dateOf(p) : p.kind === 'want' ? '' : today(); dated = !!p.id;
    $('#mp-trip').innerHTML = '<option value="">No trip</option>' + trips.map(t => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join(''); $('#mp-trip').value = trips.some(t => t.id === p.trip) ? p.trip : '';
    $('#mp-form-title').textContent = p.id ? 'Edit pin' : 'New pin'; $('#mp-form').hidden = false; map.closePopup(); draw(); drawDraft();
    $('#mp-form').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); $('#mp-name').focus({ preventScroll: true });
  }
  function drawDraft() {
    if (draftMark) { draftMark.remove(); draftMark = null; }
    if (!draft) return;
    draftMark = L.marker([draft.lat, draft.lng], { icon: icon(kindOf(draft.kind), true), draggable: true, zIndexOffset: 1000 }).addTo(map);
    draftMark.on('dragend', () => place(draftMark.getLatLng()));
    chips('#mp-kinds', KINDS, draft.kind, k => { draft.kind = k; if (!dated) $('#mp-date').value = k === 'want' ? '' : today(); drawDraft(); });
  }
  function close() { $('#mp-q').value = ''; draft = null; $('#mp-form').hidden = true; drawDraft(); draw(); }
  async function save() {
    if (!draft) return;
    if ($('#mp-date').validity.badInput) { toast('Finish the date, or clear it.', true); return $('#mp-date').focus(); }
    const name = $('#mp-name').value.trim(); if (!name) { toast('Give the pin a name.', true); return $('#mp-name').focus(); }
    const b = $('#mp-save'); b.disabled = true;
    try { if (await actions.save({ ...draft, name, note: $('#mp-text').value.trim(), trip: $('#mp-trip').value, date: $('#mp-date').value })) close(); } finally { b.disabled = false; }
  }
  const DEG = String.raw`([NSEW])?\s*([+-]?\d+(?:\.\d+)?)\s*(?:°|º)?\s*(?:(\d+(?:\.\d+)?)\s*['′’]\s*)?(?:(\d+(?:\.\d+)?)\s*(?:"|″|”|'')\s*)?([NSEW])?`;
  /** "35.01, 135.76", "35.01 N 135.76 E" or 35°00'41.8"N 135°46'05.2"E, read here without asking anyone. */
  function coordinates(text) {
    const m = new RegExp(`^${DEG}(?:\\s*,\\s*|\\s+|(?<=[NSEW]))${DEG}$`, 'i').exec(text.trim()); if (!m) return null;
    const one = i => { const side = (m[i] || m[i + 4] || '').toUpperCase(), n = Math.abs(+m[i + 1]) + (+m[i + 2] || 0) / 60 + (+m[i + 3] || 0) / 3600; return { side, v: /[SW]/.test(side) || m[i + 1].startsWith('-') ? -n : n }; };
    let [a, b] = [one(1), one(6)]; if (/[EW]/.test(a.side) || /[NS]/.test(b.side)) [a, b] = [b, a];
    if (/[EW]/.test(a.side) || /[NS]/.test(b.side) || Math.abs(a.v) > 90 || Math.abs(b.v) > 180) return null;
    return [a.v, b.v];
  }
  const goTo = (at, name) => { $('#mp-found').replaceChildren(); map.setView(at, Math.max(map.getZoom(), 17)); place(at); if (name && !$('#mp-name').value.trim()) $('#mp-name').value = name; };
  async function find() {
    const q = $('#mp-q').value.trim(), out = $('#mp-found'); if (!q || !map) return;
    const at = coordinates(q); if (at) return goTo(at);
    const b = $('#mp-go'); b.disabled = true; out.replaceChildren(el('li', 'muted', 'Searching…'));
    try {
      const v = map.getBounds(), list = await actions.find(q, map.getZoom() > 5 ? [v.getWest(), v.getNorth(), v.getEast(), v.getSouth()] : null);
      out.replaceChildren(...list.map(p => { const li = el('li'), x = button('', 'mp-hit', () => goTo([p.lat, p.lng], p.name)); x.innerHTML = `<b>${esc(p.name || p.where.split(',')[0])}</b><span>${esc(p.where)}</span>`; li.appendChild(x); return li; }));
      if (!list.length) out.append(el('li', 'muted', 'Nothing found. Try adding the city, or tap the map.'));
    } catch (e) { out.replaceChildren(el('li', 'muted', esc(e.message))); } finally { b.disabled = false; }
  }

  function here() {
    if (!navigator.geolocation) return toast('This browser can’t tell where you are. Tap the map instead.', true);
    const b = $('#mp-here'), was = b.textContent; b.disabled = true; b.textContent = 'Finding you…';
    const done = () => { b.disabled = false; b.textContent = was; };
    navigator.geolocation.getCurrentPosition(p => {
      done(); const at = [p.coords.latitude, p.coords.longitude]; map.setView(at, Math.max(map.getZoom(), 16)); place(at);
      if (p.coords.accuracy > 200) toast(`This is only accurate to about ${Math.round(p.coords.accuracy)} meters. Drag the pin if it’s off.`);
    }, e => { done(); toast(e.code === 1 ? 'Your browser isn’t allowed to see your location. Allow it for this site, or tap the map instead.' : 'Couldn’t find where you are. Tap the map instead.', true); }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
  }

  function chips(root, list, on, go) { $(root).replaceChildren(...list.map(k => { const b = button((k.glyph ? k.glyph + ' ' : '') + k.label, 'jn-kind', () => go(k.id)); b.setAttribute('aria-pressed', String(k.id === on)); return b; })); }
  function details(p) {
    const k = kindOf(p.kind), t = trips.find(x => x.id === p.trip);
    const box = el('div', 'jn-main', `<b>${esc(p.name)}</b><div class="m">${esc(k.label)}${dateOf(p) ? ' · ' + esc(nice(dateOf(p))) : ''}${t ? ' · ' + esc(t.name) : ''}${p.waiting ? ` <span class="pill warn">${p.why ? 'not accepted' : 'on this device, not sent yet'}</span>` : ''}</div>${p.note ? `<p>${esc(p.note)}</p>` : ''}${p.why ? `<p class="hint">${esc(p.why)}</p>` : ''}`);
    const tools = el('div', 'jn-tools');
    if (!p.waiting) tools.append(button('Edit', 'linkish small', () => { if (draft && !confirm('Leave the pin you’re writing?')) return; write(p); map.panTo([p.lat, p.lng]); }));
    tools.append(button('Delete', 'linkish small', () => { if (confirm(`Delete the pin “${p.name}”?`)) { if (draft && draft.id === p.id) close(); actions.remove(p); } }));
    tools.append(button('Copy coordinates', 'linkish small', async () => { const c = `${p.lat}, ${p.lng}`; try { await navigator.clipboard.writeText(c); toast('Copied. Paste them into any maps app.'); } catch { prompt('Copy these coordinates', c); } }));
    box.appendChild(tools); return box;
  }
  function draw() {
    if (!layer) return;
    const list = pins.filter(p => show === 'all' || p.kind === show);
    layer.clearLayers(); marks = {};
    for (const p of list) if (!draft || p.id !== draft.id) marks[p.id] = L.marker([p.lat, p.lng], { icon: icon(kindOf(p.kind)), title: p.name, alt: p.name }).bindPopup(() => details(p)).addTo(layer);
    chips('#mp-show', [{ id: 'all', label: 'All' }, ...KINDS], show, k => { show = k; draw(); });
    const ul = $('#mp-list'); ul.replaceChildren();
    // newest first, and places without a date after them
    for (const p of [...list].sort((a, b) => dateOf(b).localeCompare(dateOf(a)) || b.at.localeCompare(a.at))) {
      const li = el('li', 'jn-note'), go = button('', `mp-pin ${kindOf(p.kind).id}`, () => { map.setView([p.lat, p.lng], Math.max(map.getZoom(), 14)); if (marks[p.id]) marks[p.id].openPopup(); $('#mp-map').scrollIntoView({ block: 'center', behavior: 'smooth' }); });
      go.textContent = kindOf(p.kind).glyph; go.setAttribute('aria-label', `Show ${p.name} on the map`); li.append(go, details(p)); ul.appendChild(li);
    }
    if (!list.length) ul.appendChild(el('li', 'muted', pins.length ? 'No pins of this kind yet.' : 'No pins yet. Tap the map to add your first.'));
  }

  $('#mp-search').addEventListener('submit', e => { e.preventDefault(); find(); });
  $('#mp-here').addEventListener('click', here);
  $('#mp-save').addEventListener('click', save);
  $('#mp-date').addEventListener('input', () => { dated = true; });
  $('#mp-cancel').addEventListener('click', close);
  $('#mp-name').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); save(); } });
  return { open, set(p, t, current) { pins = p; trips = t; trip = current; draw(); } };
};
