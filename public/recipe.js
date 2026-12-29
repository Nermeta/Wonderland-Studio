/**
 * Recipes: turns the blocks in a recipe's Markdown into something a form can edit, and back.
 * The website draws the same blocks; the format is described in its assets/js/recipe.js.
 */
(function (root) {
  const RULES = ['pick one', 'pick any', 'optional', 'always'];
  const low = s => String(s).trim().toLowerCase();
  const COOK = /\s*\(cook first\)/i;
  const ANY = 'Anything else';

  function parse(body) {
    const blocks = {};
    const notes = String(body || '').replace(/^~~~ *(choices|combinations|steps) *\n([\s\S]*?)^~~~ *(?:\n|$)/gm, (all, name, text) => {
      if (name in blocks) return all;
      blocks[name] = text.split('\n').filter(l => l.trim()); return '';
    }).replace(/\n{3,}/g, '\n\n').trim();

    const rows = [];
    for (const l of blocks.choices || []) {
      const o = l.match(/^\s*- ([^:]+)(?::\s*(.*))?$/);
      if (o && rows.length) {
        const info = o[2] || '', row = rows[rows.length - 1];
        if (low(o[1]) === 'my own') row.own = true;
        else row.opts.push({ name: o[1].trim(), info: info.replace(COOK, '').trim(), cook: COOK.test(info) });
        continue;
      }
      const r = l.match(/^(.+?)(?:\s*\((pick one|pick any|optional)\))?\s*(?::\s*(.*))?$/i);
      rows.push({ name: r[1].trim(), rule: r[2] ? low(r[2]) : 'always', info: r[3] || '', opts: [], own: false });
    }

    const combos = (blocks.combinations || []).map(l => {
      const i = l.indexOf(':'), c = { name: (i < 0 ? l : l.slice(0, i)).trim(), picks: [], extra: [] };
      for (const item of i < 0 ? [] : l.slice(i + 1).split(',').map(s => s.trim()).filter(Boolean)) {
        const hit = find(rows, item); if (hit) c.picks.push(hit); else c.extra.push(item);
      }
      return c;
    });

    // the nested list becomes steps in the order you do them; an input is { text } or { step: <a step> }
    const before = [], steps = [], stack = [], tops = [];
    for (const l of blocks.steps || []) {
      const m = l.match(/^(\s*)- (.*)$/);
      if (!m) { before.push(l.trim()); continue; }
      const n = { text: m[2].trim(), in: [], pad: m[1].length };
      while (stack.length && stack[stack.length - 1].pad >= n.pad) stack.pop();
      (stack.length ? stack[stack.length - 1].in : tops).push(n); stack.push(n);
    }
    const walk = n => {
      const s = { text: n.text, in: [] };
      for (const c of n.in) s.in.push(c.in.length ? { step: walk(c) } : { text: c.text });
      steps.push(s); return s;
    };
    tops.forEach(walk);
    return { rows, combos, before, steps, notes };
  }

  /** The box a combination's ingredient means: the same name, or the only one that starts with it (as the website does). */
  function find(rows, item) {
    const all = rows.flatMap(r => r.opts.map(o => ({ row: r, opt: o })));
    const starts = all.filter(x => low(x.opt.name).startsWith(low(item)));
    return all.find(x => low(x.opt.name) === low(item)) || (starts.length === 1 ? starts[0] : null);
  }

  /** Steps that no later step uses yet. */
  const loose = steps => { const used = new Set(steps.flatMap(s => s.in.map(i => i.step))); return steps.filter(s => !used.has(s)); };

  function write(m) {
    const out = [], block = (name, lines) => { if (lines.length) out.push(`~~~ ${name}\n${lines.join('\n')}\n~~~`); };
    const line = s => String(s || '').replace(/\s+/g, ' ').trim();
    const choices = [];
    for (const r of m.rows.filter(r => line(r.name))) {
      choices.push(line(r.name) + (r.rule === 'always' ? '' : ` (${r.rule})`) + (line(r.info) ? `: ${line(r.info)}` : ''));
      if (r.rule === 'always') continue;
      for (const o of r.opts.filter(o => line(o.name))) {
        const info = [line(o.info), o.cook ? '(cook first)' : ''].filter(Boolean).join(' ');
        choices.push(`- ${line(o.name)}${info ? ': ' + info : ''}`);
      }
      if (r.own) choices.push('- My own');
    }
    block('choices', choices);
    block('combinations', m.combos.filter(c => line(c.name)).map(c => {
      const picks = m.rows.flatMap(r => r.opts.filter(o => c.picks.some(p => p.opt === o))).map(o => line(o.name));
      return `${line(c.name)}: ${[...picks, ...c.extra.map(line)].filter(Boolean).join(', ')}`.trim();
    }));
    const steps = m.before.map(line).filter(Boolean).map(l => l.replace(/^- /, ''));
    const put = (s, pad) => {
      steps.push(`${pad}- ${line(s.text) || 'step'}`);
      for (const i of s.in) if (i.step) put(i.step, pad + '  '); else if (line(i.text)) steps.push(`${pad}  - ${line(i.text)}`);
    };
    loose(m.steps).forEach(s => put(s, ''));
    block('steps', steps);
    if (m.notes.trim()) out.push(m.notes.trim());
    return out.join('\n\n');
  }

  /** What would look wrong on the page, in plain words. */
  function check(m) {
    const notes = [], named = m.rows.filter(r => r.name.trim());
    const used = new Set(m.steps.flatMap(s => s.in.filter(i => i.text).map(i => low(i.text))));
    if (m.steps.length) {
      const left = named.filter(r => !used.has(low(`{${r.name}}`)));
      if (left.length) notes.push(`Not used in any step yet, so not in the table: ${left.map(r => r.name).join(', ')}.`);
      if (m.combos.some(c => c.extra.length) && !used.has(low(`{${ANY}}`))) notes.push(`Your combinations have other ingredients. Add “${ANY}” to the step where they go in.`);
      const ends = loose(m.steps);
      if (ends.length > 1) notes.push(`These steps never join up: ${ends.map(s => s.text || 'unnamed step').join(', ')}. Add them to a later step.`);
    } else if (named.length) notes.push('Without steps, the page lists what is picked instead of drawing the merging table.');
    const empty = named.filter(r => r.rule !== 'always' && !r.own && !r.opts.some(o => o.name.trim()));
    if (empty.length) notes.push(`Nothing to pick from yet in: ${empty.map(r => r.name).join(', ')}.`);
    return notes;
  }

  const api = { parse, write, check, loose, RULES, ANY };
  if (typeof module !== 'undefined') module.exports = api; else root.Recipe = api;
  if (typeof document === 'undefined') return;

  // ---------- the form ----------
  const LABEL = { 'pick one': 'Pick one', 'pick any': 'Pick any', optional: 'Optional', always: 'Always in it' };
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const btn = (text, cls, fn, label) => { const b = el('button', cls, text); b.type = 'button'; if (label) { b.title = label; b.setAttribute('aria-label', label); } b.addEventListener('click', fn); return b; };

  /** Fills `host` with a form for the recipe in `body`; calls onChange(newBody) after each edit. */
  api.form = function form(host, body, onChange) {
    const m = parse(body);
    const warn = el('ul', 'rf-warn');
    const changed = () => { onChange(write(m)); const n = check(m); warn.replaceChildren(...n.map(t => el('li', '', t))); warn.hidden = !n.length; };
    const redraw = sel => { draw(); changed(); if (sel) { const t = host.querySelectorAll(sel); if (t.length) t[t.length - 1].focus(); } };
    const input = (value, label, set, strip) => {
      const i = el('input'); i.type = 'text'; i.value = value; i.placeholder = label; i.setAttribute('aria-label', label);
      i.addEventListener('input', () => { if (strip && strip.test(i.value)) { const at = i.selectionStart - 1; i.value = i.value.replace(strip, ''); i.setSelectionRange(at, at); } set(i.value); changed(); });
      return i;
    };
    const enter = (i, fn) => i.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); fn(); } });
    const move = (list, x, by) => { const at = list.indexOf(x), to = at + by; if (to < 0 || to >= list.length) return; list.splice(at, 1); list.splice(to, 0, x); redraw(); };
    const tick = (on, text, set) => { const l = el('label', 'rf-tick'), c = el('input'); c.type = 'checkbox'; c.checked = on; c.addEventListener('change', () => set(c.checked)); l.append(c, el('span', '', text)); return l; };
    const section = (title, help) => { const s = el('section', 'rf-sec'); s.append(el('h4', '', title), el('p', 'hint', help)); return s; };

    function rowCard(r, i) {
      const card = el('div', 'rf-card'), head = el('div', 'rf-head'), num = i + 1;
      const name = input(r.name, 'Row name, like Sweetener', v => {
        const was = low(`{${r.name}}`); r.name = v; // the steps keep pointing at this row
        for (const s of m.steps) for (const x of s.in) if (x.text && low(x.text) === was) x.text = `{${v}}`;
      }, /[:(){}]/g);
      name.classList.add('rf-name'); name.addEventListener('change', () => draw());
      const rule = el('select'); rule.setAttribute('aria-label', `How to pick from row ${num}`);
      for (const k of RULES) { const o = el('option', '', LABEL[k]); o.value = k; rule.append(o); }
      rule.value = r.rule; rule.addEventListener('change', () => { r.rule = rule.value; redraw(); });
      const info = input(r.info, r.rule === 'always' ? 'Amount' : 'Amount for the whole row (optional)', v => { r.info = v; });
      head.append(name, rule, info,
        btn('↑', 'rf-x', () => move(m.rows, r, -1), `Move row ${num} up`), btn('↓', 'rf-x', () => move(m.rows, r, 1), `Move row ${num} down`),
        btn('×', 'rf-x', () => {
          if (r.opts.length && !confirm(`Remove the row “${r.name}” and its boxes?`)) return;
          m.rows.splice(i, 1); for (const c of m.combos) c.picks = c.picks.filter(p => p.row !== r);
          for (const s of m.steps) s.in = s.in.filter(x => !x.text || low(x.text) !== low(`{${r.name}}`)); redraw();
        }, `Remove row ${num}`));
      card.append(head);
      if (r.rule === 'always') return card;
      const list = el('div', 'rf-opts');
      const add = () => { r.opts.push({ name: '', info: '', cook: false }); redraw(`[data-row="${i}"] .rf-on`); };
      for (const o of r.opts) {
        const line = el('div', 'rf-opt');
        const on = input(o.name, 'Ingredient', v => { o.name = v; }, /[:,]/g); on.classList.add('rf-on');
        const oi = input(o.info, 'Amount', v => { o.info = v; });
        enter(on, add); enter(oi, add); on.addEventListener('change', drawCombos);
        line.append(on, oi, tick(o.cook, 'Cook first', v => { o.cook = v; changed(); }),
          btn('×', 'rf-x', () => { r.opts.splice(r.opts.indexOf(o), 1); for (const c of m.combos) c.picks = c.picks.filter(p => p.opt !== o); redraw(); }, `Remove ${o.name || 'this box'}`));
        list.append(line);
      }
      const foot = el('div', 'rf-foot'); foot.append(btn('+ Add a box', 'btn-mini', add), tick(r.own, 'Leave a “My own” blank to write in', v => { r.own = v; changed(); }));
      card.dataset.row = i; card.append(list, foot);
      return card;
    }

    function stepCard(s, i) {
      const card = el('div', 'rf-card'), head = el('div', 'rf-head step');
      const name = input(s.text, 'What you do, like mix or bake 30 min', v => { s.text = v; }); name.classList.add('rf-name', 'rf-do');
      name.addEventListener('change', () => draw());
      head.append(el('b', 'rf-no', String(i + 1)), name, btn('×', 'rf-x', () => {
        m.steps.splice(i, 1); // what went into it goes into the step that used it
        for (const t of m.steps) t.in = t.in.flatMap(x => (x.step === s ? s.in : [x]));
        redraw();
      }, `Remove step ${i + 1}`));
      const chips = el('div', 'rf-chips');
      s.in.forEach((x, k) => {
        const slot = x.text && x.text.match(/^\{(.+)\}$/);
        const c = el('span', 'tag ' + (x.step ? 'from' : slot ? 'slot' : ''), x.step ? `Step ${m.steps.indexOf(x.step) + 1}: ${x.step.text || '…'}` : slot ? slot[1] : x.text);
        c.append(btn('×', '', () => { s.in.splice(k, 1); redraw(); }, 'Remove')); chips.append(c);
      });
      if (!s.in.length) chips.append(el('span', 'hint', 'Nothing goes in yet.'));
      const bar = el('div', 'rf-foot'), pick = el('select'); pick.setAttribute('aria-label', `Add to step ${i + 1}`);
      const opt = (label, val, group) => { const o = el('option', '', label); o.value = val; (group || pick).append(o); };
      opt('Add…', '');
      const has = t => s.in.some(x => x.text && low(x.text) === low(t)), group = (label, items) => { if (!items.length) return; const g = el('optgroup'); g.label = label; items.forEach(([a, b]) => opt(a, b, g)); pick.append(g); };
      const everywhere = new Set(m.steps.flatMap(t => t.in.filter(x => x.text).map(x => low(x.text))));
      group('What is picked in', m.rows.filter(r => r.name.trim() && !everywhere.has(low(`{${r.name}}`))).map(r => [r.name, `{${r.name}}`]));
      if (m.combos.length && !everywhere.has(low(`{${ANY}}`))) group('From combinations', [[ANY, `{${ANY}}`]]);
      group('The result of', loose(m.steps.slice(0, i)).filter(t => loose(m.steps).includes(t)).map(t => [`Step ${m.steps.indexOf(t) + 1}: ${t.text || '…'}`, 'step:' + m.steps.indexOf(t)]));
      pick.addEventListener('change', () => { if (!pick.value) return; s.in.push(pick.value.startsWith('step:') ? { step: m.steps[+pick.value.slice(5)] } : { text: pick.value }); redraw(); });
      const typed = el('input', 'rf-ing'); typed.type = 'text'; typed.placeholder = 'or type an ingredient and press Enter'; typed.setAttribute('aria-label', `Type an ingredient for step ${i + 1}`);
      const put = () => { const v = typed.value.replace(/^\{|\}$/g, '').trim(); if (!v || has(v)) return false; s.in.push({ text: v }); return true; };
      enter(typed, () => { if (put()) redraw(`[data-step="${i}"] .rf-ing`); });
      typed.addEventListener('change', () => { if (typed.isConnected && put()) redraw(); });
      bar.append(pick, typed); card.dataset.step = i; card.append(head, chips, bar);
      return card;
    }

    let combosAt;
    function drawCombos() {
      const s = section('Combinations', 'Name one and tick what goes in it. Leave a row empty to decide when you cook.');
      m.combos.forEach((c, i) => {
        const card = el('details', 'rf-card'), sum = el('summary', '', c.name || 'New combination'); card.open = c.open || !c.name;
        card.addEventListener('toggle', () => { c.open = card.open; });
        const name = input(c.name, 'Name, like Mint chip', v => { c.name = v; sum.textContent = v || 'New combination'; }, /:/g); name.classList.add('rf-name', 'rf-combo');
        const head = el('div', 'rf-head step'); head.append(name, btn('×', 'rf-x', () => { m.combos.splice(i, 1); redraw(); }, `Remove ${c.name || 'this combination'}`));
        card.append(sum, head);
        for (const r of m.rows.filter(r => r.rule !== 'always' && r.opts.some(o => o.name.trim()))) {
          const line = el('div', 'rf-pick', null); line.append(el('b', '', r.name || 'Row'));
          const box = el('div', 'rf-ticks'), ticks = [];
          for (const o of r.opts.filter(o => o.name.trim())) {
            const t = tick(c.picks.some(p => p.opt === o), o.name, on => {
              c.picks = c.picks.filter(p => p.opt !== o && !(on && r.rule === 'pick one' && p.row === r));
              if (on) c.picks.push({ row: r, opt: o });
              for (const [oo, cb] of ticks) cb.checked = c.picks.some(p => p.opt === oo);
              changed();
            });
            ticks.push([o, t.firstChild]); box.append(t);
          }
          line.append(box); card.append(line);
        }
        const other = input(c.extra.join(', '), 'Other ingredients, with commas between', v => { c.extra = v.split(',').map(x => x.trim()).filter(Boolean); });
        const line = el('div', 'rf-pick'); line.append(el('b', '', 'Other'), other); card.append(line);
        s.append(card);
      });
      s.append(btn('+ Add a combination', 'btn-mini', () => { m.combos.push({ name: '', picks: [], extra: [], open: true }); redraw('.rf-combo'); }));
      if (combosAt && combosAt.isConnected) combosAt.replaceWith(s);
      return (combosAt = s);
    }

    function draw() {
      const rows = section('What you pick from', 'Each row is a group of boxes on the page. For a recipe with nothing to pick, skip to the steps.');
      m.rows.forEach((r, i) => rows.append(rowCard(r, i)));
      rows.append(btn('+ Add a row', 'btn-mini', () => { m.rows.push({ name: '', rule: 'pick one', info: '', opts: [{ name: '', info: '', cook: false }], own: false }); redraw('.rf-head:not(.step) .rf-name'); }));

      const steps = section('Steps', 'In the order you do them. The merging table is drawn from these.');
      const first = el('label', 'rf-first', null), ta = el('textarea'); ta.rows = 2; ta.value = m.before.join('\n'); ta.placeholder = 'Preheat the oven to 350°F';
      ta.addEventListener('input', () => { m.before = ta.value.split('\n'); changed(); });
      first.append(el('span', 'hint', 'Before you start, one per line (optional)'), ta); steps.append(first);
      m.steps.forEach((s, i) => steps.append(stepCard(s, i)));
      steps.append(btn('+ Add a step', 'btn-mini', () => { const last = loose(m.steps).slice(-1)[0]; m.steps.push({ text: '', in: last ? [{ step: last }] : [] }); redraw('.rf-do'); }));

      const notes = section('Notes', 'Anything else for the page: tips, storage, where the idea came from. Markdown works here.');
      const nt = el('textarea', 'rf-notes'); nt.rows = 5; nt.value = m.notes; nt.setAttribute('aria-label', 'Notes'); nt.addEventListener('input', () => { m.notes = nt.value; changed(); });
      notes.append(nt);
      host.replaceChildren(rows, drawCombos(), steps, warn, notes);
      const n = check(m); warn.replaceChildren(...n.map(t => el('li', '', t))); warn.hidden = !n.length;
    }
    draw();
  };
})(this);
