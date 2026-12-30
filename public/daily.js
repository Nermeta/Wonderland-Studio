/* The Daily log: one form a day for every subject you're learning. app.js hands it what it needs. */
const DailyLog = ({ api, json, el, esc, toast, today, refreshPublish, refreshGit, publishing, openSkill, addSkill }) => {
  const $ = s => document.querySelector(s);
  let skills = {}, days = [], date = '', mtime = null, file = '', entry = {}, shown = [], saved = '', busy = false;

  const pretty = d => new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  const nameOf = slug => (skills[slug] || {}).title || slug;
  const filled = v => v.did.length || String(v.minutes).trim() || v.note.trim();
  const values = () => Object.fromEntries(Object.entries(entry).filter(([, v]) => filled(v)));
  const dirty = () => JSON.stringify(values()) !== saved;
  const button = (text, cls, fn) => { const b = el('button', cls, esc(text)); b.type = 'button'; b.addEventListener('click', () => fn(b)); return b; };
  const changed = () => { $('#dl-dirty').hidden = !dirty(); };

  function take(d) {
    date = d.date; mtime = d.mtime; file = d.file; entry = {};
    for (const [slug, v] of Object.entries(d.skills)) entry[slug] = { did: [...(v.did || [])], minutes: v.minutes || '', note: v.note || '', private: !!v.private };
    saved = JSON.stringify(values());
    // everything in progress, then anything else that was practiced that day
    shown = [...new Set([...Object.keys(skills).filter(s => skills[s].status === 'in-progress').sort((a, b) => nameOf(a).localeCompare(nameOf(b))), ...Object.keys(entry)])];
    for (const s of shown) blank(s);
  }
  const blank = s => { entry[s] = entry[s] || { did: [], minutes: '', note: '', private: false }; };

  async function open(day) {
    const [all, d] = await Promise.all([api('/api/daily'), api('/api/daily/' + (day || date || today()))]);
    skills = all.skills; days = all.days; take(d); draw();
  }
  /** Changing the day loses what was typed, so ask first. */
  async function go(day) {
    if (day === date) return;
    if (!day || (dirty() && !confirm('You have unsaved changes. Discard them?'))) { $('#dl-date').value = date; return; }
    try { await open(day); } catch (e) { toast(e.message, true); $('#dl-date').value = date; }
  }

  function card(slug) {
    const v = entry[slug], box = el('section', 'dl-skill'), rhythm = (skills[slug] || {}).rhythm || [];
    const head = el('div', 'dl-head', `<h3>${esc(nameOf(slug))}</h3>`);
    if (skills[slug]) head.appendChild(button(rhythm.length ? 'Edit daily rhythm' : 'Set up daily rhythm', 'linkish small', () => openSkill(slug)));
    const checks = el('div', 'dl-checks');
    const add = el('input'); add.type = 'text'; add.maxLength = 80; add.placeholder = 'something else…'; add.setAttribute('aria-label', `Something else you did for ${nameOf(slug)}`);
    const extra = [];
    const drawChecks = () => {
      checks.replaceChildren(...[...new Set([...rhythm, ...extra, ...v.did])].map(what => {
        const l = el('label', 'dl-check'), cb = el('input'); cb.type = 'checkbox'; cb.checked = v.did.includes(what);
        cb.addEventListener('change', () => { if (!rhythm.includes(what) && !extra.includes(what)) extra.push(what); v.did = cb.checked ? [...v.did, what] : v.did.filter(x => x !== what); changed(); });
        l.append(cb, el('span', null, esc(what))); return l;
      }), add);
    };
    const addIt = () => {
      const what = add.value.replace(/\s+/g, ' ').trim(); add.value = ''; if (!what) return;
      const known = rhythm.find(x => x.toLowerCase() === what.toLowerCase()) || what;
      if (!v.did.includes(known)) v.did.push(known);
      drawChecks(); changed();
    };
    add.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addIt(); add.focus(); } });
    add.addEventListener('change', addIt);
    drawChecks();

    const row = el('div', 'dl-row');
    const min = el('label', 'field dl-min', '<span>Minutes</span>'), mi = el('input'); mi.type = 'number'; mi.min = 0; mi.max = 1440; mi.step = 1; mi.value = v.minutes;
    mi.addEventListener('input', () => { v.minutes = mi.value; changed(); }); min.appendChild(mi);
    const note = el('label', 'field dl-note', '<span>Note</span>'), ni = el('input'); ni.type = 'text'; ni.maxLength = 500; ni.value = v.note; ni.placeholder = 'What improved, or what to fix';
    ni.addEventListener('input', () => { v.note = ni.value; hide.hidden = !ni.value.trim(); changed(); }); note.appendChild(ni);
    row.append(min, note);
    const hide = el('label', 'dl-check dl-private'), hi = el('input'); hi.type = 'checkbox'; hi.checked = v.private; hide.hidden = !v.note.trim();
    hi.addEventListener('change', () => { v.private = hi.checked; changed(); });
    hide.append(hi, el('span', null, 'Keep this note off the page <small>(it can still be seen in the website’s public files on GitHub once published)</small>'));
    box.append(head, checks, row, hide);
    return box;
  }

  function draw() {
    $('#dl-date').value = date; $('#dl-date').max = today();
    const root = $('#dl-skills'); root.replaceChildren(...shown.map(card));
    if (!shown.length) {
      const p = el('p', 'notice warn', 'No subjects are in progress yet. Add one in the Garden and it shows up here. '); p.appendChild(button('Add a subject', 'linkish', addSkill)); root.appendChild(p);
    }
    const others = Object.keys(skills).filter(s => !shown.includes(s)).sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
    const more = $('#dl-more'); more.hidden = !others.length;
    more.innerHTML = '<option value="">Add another subject…</option>' + others.map(s => `<option value="${esc(s)}">${esc(nameOf(s))}</option>`).join('');
    drawDays(); changed();
  }

  function drawDays() {
    const ul = $('#dl-days'); ul.innerHTML = '';
    if (!days.length) ul.innerHTML = '<li class="empty">No days logged yet.</li>';
    const pub = publishing();
    for (const d of days) {
      const li = el('li', 'item' + (d.date === date ? ' active' : '')), item = pub && pub.items.find(i => i.path === `_data/daily/${d.date}.json`);
      li.appendChild(el('div', null, `<div class="t">${esc(pretty(d.date))}</div><div class="m">${item ? `<span class="pill pub-${item.state}">${item.state}</span>` : ''}${d.error ? '<span class="pill warn">can’t be read</span>' : `<span>${esc(d.skills.map(nameOf).join(', '))}</span>`}${d.minutes ? `<span>${d.minutes} min</span>` : ''}</div>`));
      li.tabIndex = 0; li.addEventListener('click', () => go(d.date));
      li.addEventListener('keydown', e => { if (e.key === 'Enter') go(d.date); });
      ul.appendChild(li);
    }
  }

  async function save(ready, force) {
    if (busy) return;
    busy = true; $('#dl-save').disabled = $('#dl-ready').disabled = true;
    let again = false;
    try {
      const had = !!mtime, d = await api('/api/daily/' + date, json('PUT', { skills: values(), mtime, force: !!force }));
      days = (await api('/api/daily')).days; take(d); draw();
      let isReady = false;
      if (publishing()) {
        const r = await api('/api/publish/ready', json('POST', { paths: [file], ready: !!ready })); await refreshPublish(r);
        isReady = r.items.some(i => i.path === file && i.state === 'ready');
      }
      toast(!d.mtime ? (had ? 'This day is empty now, so it was removed.' : 'Nothing to save yet. Check something off first.') : ready && isReady ? 'Saved and ready to publish.' : ready ? 'Saved. It already matches the live site.' : 'Saved.');
      drawDays(); refreshGit();
    } catch (e) {
      if (e.status === 409 && e.data && e.data.conflict) again = confirm('This day was changed somewhere else after you opened it.\n\nOK replaces it with what you have here. Cancel keeps both for now: copy anything you need, then open the day again.');
      else toast(e.message, true);
    } finally { busy = false; $('#dl-save').disabled = $('#dl-ready').disabled = false; }
    if (again) return save(ready, true);
  }

  $('#dl-date').addEventListener('change', e => go(e.target.value));
  $('#dl-today').addEventListener('click', () => go(today()));
  $('#dl-more').addEventListener('change', e => { const s = e.target.value; if (!s) return; shown.push(s); blank(s); draw(); });
  $('#dl-save').addEventListener('click', () => save(false));
  $('#dl-ready').addEventListener('click', () => save(true));
  return { open, save, dirty, date: () => date, changedOutside: async () => { if (date && !dirty()) await open(date); }, drawDays };
};
