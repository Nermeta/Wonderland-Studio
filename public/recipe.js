/**
 * Recipes: turns the blocks in a recipe's Markdown into something a form can edit, and back.
 * The website draws the same blocks; the format is described in its assets/js/recipe.js.
 */
(function (root) {
  const Amounts = typeof module !== 'undefined' ? require('./amounts') : root.Amounts;
  const RULES = ['pick one', 'pick any', 'share', 'optional', 'always'];
  const low = s => String(s).trim().toLowerCase();
  const PREP = /\s*\(([^():]+?) first\)/i; // "(melt first)": something to do to one ingredient before it goes in
  const prepOf = t => (t.match(PREP) || [])[1] || '';
  const ANY = 'Anything else';
  const ifsOf = x => x.ifs || [];
  /** Pulls "(custard: ½)" out of every amount and ties it to the box it means. */
  const tie = rows => {
    for (const x of rows.flatMap(r => [r, ...r.opts])) { const w = Amounts.whens(x.info); x.info = w.info; x.ifs = [...ifsOf(x), ...w.ifs]; }
    for (const x of rows.flatMap(r => [r, ...r.opts])) for (const i of x.ifs) i.opt = (find(rows, i.name) || {}).opt;
  };
  /** The amount when these boxes are picked, and which one changed it. */
  const given = (x, picks) => { const i = ifsOf(x).find(i => i.opt && i.amt.trim() && picks.some(p => p.opt === i.opt)); return { info: i ? Amounts.swap(x.info, i.amt) : x.info, by: i && i.opt.name }; };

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
        else row.opts.push({ name: o[1].trim(), info: info.replace(PREP, '').trim(), prep: prepOf(info) });
        continue;
      }
      const r = l.match(/^(.+?)(?:\s*\((pick one|pick any|optional|share)\))?\s*(?::\s*(.*))?$/i);
      rows.push({ name: r[1].trim(), rule: r[2] ? low(r[2]) : 'always', info: r[3] || '', opts: [], own: false });
    }

    tie(rows);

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
    const hit = all.find(x => low(x.opt.name) === low(item)) || (starts.length === 1 ? starts[0] : null); if (hit) return hit;
    const m = Amounts.lead(item), shared = m && find(rows, m[1]); // "2 tbsp Carrots", in a row that shares an amount
    return shared && shared.row.rule === 'share' ? { ...shared, amt: m[0] } : null;
  }

  /** Steps that no later step uses yet. */
  const loose = steps => { const used = new Set(steps.flatMap(s => s.in.map(i => i.step))); return steps.filter(s => !used.has(s)); };

  function write(m) {
    const out = [], block = (name, lines) => { if (lines.length) out.push(`~~~ ${name}\n${lines.join('\n')}\n~~~`); };
    const line = s => String(s || '').replace(/\s+/g, ' ').trim();
    const choices = [], amount = x => [line(x.info), ...ifsOf(x).map(i => {
      const same = i.opt && (find(m.rows, i.name) || {}).opt === i.opt, name = i.opt && !same ? i.opt.name.split(/[():]/)[0] : i.name; // follows a renamed box
      return line(name) && line(i.amt) ? `(${line(name)}: ${line(i.amt).replace(/[():]/g, '')})` : '';
    })].filter(Boolean).join(' ');
    for (const r of m.rows.filter(r => line(r.name))) {
      choices.push(line(r.name) + (r.rule === 'always' ? '' : ` (${r.rule})`) + (amount(r) ? `: ${amount(r)}` : ''));
      if (r.rule === 'always') continue;
      for (const o of r.opts.filter(o => line(o.name))) {
        const prep = line(o.prep).replace(/[()]/g, '').replace(/\s+first$/i, '');
        const info = [amount(o), prep ? `(${prep} first)` : ''].filter(Boolean).join(' ');
        choices.push(`- ${line(o.name)}${info ? ': ' + info : ''}`);
      }
      if (r.own) choices.push('- My own');
    }
    block('choices', choices);
    block('combinations', m.combos.filter(c => line(c.name)).map(c => {
      const picks = m.rows.flatMap(r => r.opts.flatMap(o => { const p = c.picks.find(x => x.opt === o); return p ? [(r.rule === 'share' && line(p.amt) ? line(p.amt) + ' ' : '') + line(o.name)] : []; }));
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
    for (const r of named.filter(r => r.rule === 'share')) {
      const usual = Amounts.limit(r.info);
      if (!usual) { notes.push(`${r.name}: say how much there is to share, like ⅓ cup, 60 g or 1 serving.`); continue; }
      for (const c of m.combos) {
        const total = Amounts.limit(given(r, c.picks).info) || usual; let sum = 0;
        for (const p of c.picks.filter(p => p.row === r && String(p.amt || '').trim())) {
          const a = Amounts.read(p.amt), worth = Amounts.links(p.opt.info, total);
          if (!a) notes.push(`${c.name}: “${p.amt}” of ${p.opt.name} isn’t an amount I can read. Try 2 tbsp or 30 g.`);
          else if (!worth[a.kind]) notes.push(`${c.name}: to use ${p.amt} of ${p.opt.name}, put what it weighs in its box, like 1 cup = 100 g.`);
          else sum += a.value * worth[a.kind];
        }
        if (sum > total.value * 1.01) notes.push(`${c.name}: ${r.name} adds up to ${Amounts.write(sum, total.show, total.word)}, over the ${Amounts.write(total.value, total.show, total.word)} it can hold.`);
      }
    }
    for (const x of named.flatMap(r => [r, ...r.opts])) for (const i of ifsOf(x)) if (!i.opt && i.name) notes.push(`${x.name}: there is no box called “${i.name}”, so this amount won’t change.`);
    if (empty.length) notes.push(`Nothing to pick from yet in: ${empty.map(r => r.name).join(', ')}.`);
    return notes;
  }

  /**
   * Rows, amounts and steps out of ordinary notes: a heading with a list under it is a row, "½ cup oats" is always in,
   * a list under "Steps" is the steps. Anything it can't place goes to the notes, so nothing is lost.
   */
  function fromNotes(text) {
    const m = { rows: [], combos: [], before: [], steps: [], notes: '' }, rest = [], amounts = [];
    const LIST = /^\s*(?:[-*•●○▪]|\d+[.)])\s+/, AMOUNT = /^((?:\d|[¼½¾⅓⅔⅛⅜⅝⅞])[\d\s¼½¾⅓⅔⅛⅜⅝⅞/.–-]*\s*(?:(?:cups?|tbsps?|tablespoons?|tsps?|teaspoons?|oz|ounces?|lbs?|g|kg|ml|l|servings?|cloves?|cans?|pinch(?:es)?)\b\.?)?)\s*(?:of\s+)?(\S.*)$/i;
    const clean = t => t.replace(/[:,(){}]+/g, ' ').replace(/\s+/g, ' ').trim(), cap = t => t.charAt(0).toUpperCase() + t.slice(1);
    const lines = String(text || '').split('\n').map(l => l.replace(/\u00a0/g, ' ').trimEnd()).filter(l => l.trim());
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i].trim();
      if (!LIST.test(l) && i + 1 < lines.length && LIST.test(lines[i + 1])) {
        const items = []; while (i + 1 < lines.length && LIST.test(lines[i + 1])) items.push(lines[++i].replace(LIST, '').trim());
        if (/^(steps?|method|directions?|instructions?)\b/i.test(l)) {
          for (const t of items) { const last = m.steps[m.steps.length - 1]; m.steps.push({ text: t, in: last ? [{ step: last }] : [] }); }
          continue;
        }
        const said = (l.match(/\((pick one|pick any|optional|share)\)/i) || [])[1];
        const row = { name: clean(l.replace(/\(.*?\)/g, '')), rule: said ? low(said) : /topping|extra|garnish|optional/i.test(l) ? 'optional' : 'pick one', info: '', opts: [], own: false };
        for (const t of items) {
          const prep = prepOf(t), w = Amounts.whens(t.replace(PREP, '')), x = w.info, ifs = w.ifs, a = x.match(AMOUNT), at = x.indexOf(':');
          row.opts.push(at > 0 ? { name: clean(x.slice(0, at)), info: x.slice(at + 1).trim(), prep, ifs } : a ? { name: cap(clean(a[2])), info: a[1].trim(), prep, ifs } : { name: clean(x), info: '', prep, ifs });
        }
        m.rows.push(row); continue;
      }
      const a = l.replace(LIST, '').match(AMOUNT);
      if (a && l.length < 60) amounts.push({ name: cap(clean(a[2])), info: a[1].trim() }); else rest.push(l);
    }
    const key = t => low(t).replace(/[^a-z]/g, '');
    const always = [];
    for (const x of amounts) { // "½ cup liquid" is the amount for a row called Liquid, if there is one
      const row = m.rows.find(r => key(x.name) && key(r.name).startsWith(key(x.name)));
      if (row) row.info = x.info; else always.push({ name: x.name, rule: 'always', info: x.info, opts: [], own: false });
    }
    m.rows.unshift(...always); tie(m.rows); m.notes = rest.join('\n\n');
    return m;
  }

  const api = { parse, write, check, loose, fromNotes, RULES, ANY };
  if (typeof module !== 'undefined') module.exports = api; else root.Recipe = api;
  if (typeof document === 'undefined') return;

  // ---------- the editor: the chart itself, with things you can type in ----------
  const LABEL = { 'pick one': 'Pick one', 'pick any': 'Any, no limit', share: 'Any, with a limit', optional: 'Optional', always: 'Always in it' };
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const btn = (text, cls, fn, label) => { const b = el('button', cls, text); b.type = 'button'; if (label) { b.title = label; b.setAttribute('aria-label', label); } b.addEventListener('click', fn); return b; };
  const isSlot = (x, name) => x.text && low(x.text) === low(`{${name}}`);

  /** Pasted from Google Docs or a web page: keep the list markers that plain text loses. */
  function pastedList(data) {
    const html = data.getData('text/html'); if (!/<li\b/i.test(html)) return '';
    const doc = new DOMParser().parseFromString(html, 'text/html');
    return [...doc.body.querySelectorAll('li, p, h1, h2, h3, h4, h5, h6')].filter(e => e.tagName === 'LI' || !e.closest('li'))
      .map(e => { const own = e.cloneNode(true); own.querySelectorAll('ul, ol').forEach(x => x.remove()); const t = own.textContent.replace(/\s+/g, ' ').trim(); return t && (e.tagName === 'LI' ? '- ' : '') + t; }).filter(Boolean).join('\n');
  }

  /** Fills `host` with an editor for the recipe in `body`; calls onChange(newBody) after each edit. */
  api.form = function form(host, body, onChange) {
    let m = parse(body), combo = null, begun = !!String(body || '').trim();
    const warn = el('ul', 'rf-warn'), tableAt = el('div', 'rf-table');
    const after = () => { const n = check(m); warn.replaceChildren(...n.map(t => el('li', '', t))); warn.hidden = !n.length || !begun; paintTable(); };
    const changed = () => { onChange(write(m)); after(); };
    const redraw = sel => { draw(); changed(); if (sel) { const t = host.querySelectorAll(sel); if (t.length) t[t.length - 1].focus(); } };
    const input = (value, label, set, strip, cls) => {
      const i = el('input', cls); i.type = 'text'; i.value = value; i.placeholder = label; i.setAttribute('aria-label', label);
      i.addEventListener('input', () => { if (strip && strip.test(i.value)) { const at = Math.max(0, i.selectionStart - 1); i.value = i.value.replace(strip, ''); i.setSelectionRange(at, at); } set(i.value); changed(); });
      return i;
    };
    // Leaving a field by pressing a button must not redraw that button away before it is clicked.
    let pressed = false;
    host.onpointerdown = () => { pressed = true; addEventListener('pointerup', () => setTimeout(() => { pressed = false; }), { once: true }); };
    const settle = fn => (pressed ? addEventListener('pointerup', () => setTimeout(fn), { once: true }) : fn());
    const enter = (i, fn) => i.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); fn(); } });
    const section = (n, title, help) => { const s = el('section', 'rf-sec'), h = el('h4'); h.append(el('span', 'rf-num', n), title); s.append(h, el('p', 'hint', help)); return s; };

    /** "With Custard, use ½ cup": lines under an amount, and the button that adds one. `r` is its row, `x` the box or the row itself. */
    function changes(x, r, i, at) {
      const lines = el('div', 'rf-ifs'); x.ifs = ifsOf(x);
      x.ifs.forEach((c, k) => {
        const l = el('div', 'rf-if'), pick = el('select'); pick.setAttribute('aria-label', 'When this is picked');
        const first = el('option', '', 'with…'); first.value = ''; pick.append(first);
        m.rows.forEach((q, n) => { if (q !== r) q.opts.forEach((o, j) => { if (o.name.trim() && low(o.name) !== 'none') { const e = el('option', '', `with ${o.name}`); e.value = `${n}.${j}`; e.selected = o === c.opt; pick.append(e); } }); });
        pick.addEventListener('change', () => { const [n, j] = pick.value.split('.'); c.opt = pick.value ? m.rows[n].opts[j] : null; c.name = c.opt ? c.opt.name.split(/[():]/)[0].trim() : ''; changed(); amt.focus(); });
        const amt = input(c.amt, 'use ½', v => { c.amt = v; }, /[():]/g, 'rf-ia'); amt.title = 'The amount to use then. Put 0 to leave it out.';
        l.append(pick, amt, btn('×', 'rf-x', () => { x.ifs.splice(k, 1); redraw(); }, 'Remove this change')); lines.append(l);
      });
      const add = btn('if…', 'rf-ifadd', () => { x.ifs.push({ name: '', amt: '', opt: null }); draw(); after(); const all = host.querySelectorAll(`[data-row="${i}"] ${at} .rf-if select`); if (all.length) all[all.length - 1].focus(); }, `Change the amount of ${x.name || 'this'} when something else is picked`);
      return { lines, add };
    }
    const forget = opts => { for (const x of m.rows.flatMap(r => [r, ...r.opts])) x.ifs = ifsOf(x).filter(i => !i.opt || !opts.includes(i.opt)); };

    // ----- 1. the boxes, which are also how a combination is picked -----
    function tile(r, i, o) {
      const on = combo && combo.picks.find(p => p.opt === o);
      if (combo) {
        const b = btn('', 'rf-tile pick' + (on ? ' on' : '') + (o.prep ? ' prep' : ''), () => {
          combo.picks = combo.picks.filter(p => p.opt !== o && !(!on && r.rule === 'pick one' && p.row === r));
          if (!on) combo.picks.push({ row: r, opt: o });
          redraw(); const again = host.querySelectorAll('.rf-tile.pick')[at]; if (again) again.focus();
        });
        const at = m.rows.slice(0, i).reduce((t, x) => t + (x.rule === 'always' ? 0 : x.opts.filter(y => y.name.trim()).length), 0) + r.opts.filter(y => y.name.trim()).indexOf(o);
        b.setAttribute('aria-pressed', !!on); const g = given(o, combo.picks); b.append(el('b', '', o.name), el('span', '', g.by ? `${g.info}, with ${low(g.by)}` : o.info)); if (o.prep) b.append(el('span', 'first', `${o.prep} first`));
        if (!on || r.rule !== 'share') return b;
        const both = el('div', 'rf-both'), amt = input(on.amt || '', 'an even share', v => { on.amt = v; }, /,/g, 'rf-amt'); amt.setAttribute('aria-label', `How much ${o.name}`); both.append(b, amt); return both;
      }
      const t = el('div', 'rf-tile' + (o.prep ? ' prep' : ''));
      const name = input(o.name, 'Ingredient', v => { o.name = v; }, /[:,]/g, 'rf-on'), info = input(o.info, r.rule !== 'share' ? 'amount' : (Amounts.limit(r.info) || {}).kind === 'count' ? 'one serving, like ¼ cup' : '1 cup = ? g (optional)', v => { o.info = v; }, null, 'rf-oi');
      const next = () => { r.opts.splice(r.opts.indexOf(o) + 1, 0, { name: '', info: '', prep: '' }); redraw(); host.querySelectorAll(`[data-row="${i}"] .rf-on`)[r.opts.indexOf(o) + 1].focus(); };
      enter(name, () => info.focus()); enter(info, next);
      const prep = input(o.prep, 'do first?', v => { o.prep = v; t.classList.toggle('prep', !!v.trim()); }, /[()]/g, 'rf-prep');
      prep.title = 'Something to do to this ingredient first, like melt, toast or soak overnight. It becomes its own step.'; prep.setAttribute('aria-label', `Do first to ${o.name || 'this ingredient'}`);
      prep.setAttribute('list', 'rf-preps'); enter(prep, next);
      const more = r.rule === 'share' ? null : changes(o, r, i, `.rf-tiles > :nth-child(${r.opts.indexOf(o) + 1})`);
      const tools = el('div', 'rf-tools'); tools.append(prep, ...(more ? [more.add] : []), btn('×', 'rf-x', () => {
        forget([o]);
        r.opts.splice(r.opts.indexOf(o), 1); for (const c of m.combos) c.picks = c.picks.filter(p => p.opt !== o); redraw();
      }, `Remove ${o.name || 'this box'}`));
      t.append(name, info, ...(more ? [more.lines] : []), tools); return t;
    }

    function rowOf(r, i) {
      const row = el('div', 'rf-row' + (r.rule === 'optional' ? ' optional' : '')), lab = el('div', 'rf-label'), tiles = el('div', 'rf-tiles');
      row.dataset.row = i;
      if (combo) {
        lab.append(el('b', '', r.name), el('span', '', LABEL[r.rule]));
        if (r.rule === 'always') { const t = el('div', 'rf-tile on'); const g = given(r, combo.picks); t.append(el('b', '', g.info || r.name), el('span', '', g.by ? `with ${low(g.by)}` : 'always in it')); tiles.append(t); }
        else r.opts.filter(o => o.name.trim()).forEach(o => tiles.append(tile(r, i, o)));
        row.append(lab, tiles); return row;
      }
      const name = input(r.name, 'Name this row', v => {
        for (const s of m.steps) for (const x of s.in) if (r.name && isSlot(x, r.name)) x.text = `{${v}}`; // the steps keep pointing at this row
        r.name = v;
      }, /[:(){}]/g, 'rf-name');
      name.addEventListener('input', () => drawSteps());
      const rule = el('select'); rule.setAttribute('aria-label', 'How to pick');
      for (const k of RULES) { const o = el('option', '', LABEL[k]); o.value = k; rule.append(o); }
      rule.value = r.rule; rule.addEventListener('change', () => { r.rule = rule.value; redraw(); });
      const swap = by => { const to = i + by; if (to < 0 || to >= m.rows.length) return; m.rows.splice(i, 1); m.rows.splice(to, 0, r); redraw(); };
      const tools = el('div', 'rf-tools');
      tools.append(btn('↑', 'rf-x', () => swap(-1), 'Move this row up'), btn('↓', 'rf-x', () => swap(1), 'Move this row down'), btn('×', 'rf-x', () => {
        if (r.opts.some(o => o.name) && !confirm(`Remove the row “${r.name}” and its boxes?`)) return;
        forget(r.opts); m.rows.splice(i, 1); for (const c of m.combos) c.picks = c.picks.filter(p => p.row !== r);
        for (const s of m.steps) s.in = s.in.filter(x => !isSlot(x, r.name)); redraw();
      }, 'Remove this row'));
      lab.append(name, rule, tools);
      const amount = input(r.info, r.rule === 'always' ? 'how much, like ½ cup' : r.rule === 'share' ? 'the most this row can hold, like ⅓ cup' : 'amount for the whole row, if they all use the same', v => { r.info = v; }, null, 'rf-amount' + (r.rule === 'share' ? ' total' : ''));
      const more = changes(r, r, i, '.rf-whole'), whole = el('div', 'rf-whole'), top = el('div', 'rf-wline'); top.append(amount, more.add); whole.append(top, more.lines);
      if (r.rule === 'always') { const t = el('div', 'rf-tile always'); t.append(whole); tiles.append(t); row.append(lab, tiles); return row; }
      r.opts.forEach(o => tiles.append(tile(r, i, o)));
      tiles.append(btn('+ Add a box', 'rf-tile rf-add', () => { r.opts.push({ name: '', info: '', prep: '' }); redraw(`[data-row="${i}"] .rf-on`); }));
      const own = btn(r.own ? 'My own: ________  ×' : '+ “My own” blank', 'rf-tile rf-add' + (r.own ? ' has' : ''), () => { r.own = !r.own; redraw(); }, r.own ? 'Take away the blank' : 'Leave a blank to write in');
      tiles.append(own); const right = el('div', 'rf-right'); if (r.rule === 'share') { const t = el('div', 'rf-total'); t.append(el('span', '', 'Altogether, up to'), whole); right.append(t, tiles); } else right.append(tiles, whole);
      row.append(lab, right); return row;
    }

    function drawChart() {
      const s = section('1', 'Your boxes', combo ? 'Tap the boxes that go in this combination. Skip a row to decide when you cook.' : 'Type straight into the chart. Press Enter to go to the amount, then to a new box. “Do first?” is for things like melt, toast or soak overnight. “If…” changes an amount when something else is picked. Nothing to choose in this recipe? Skip to the steps.');
      if (m.rows.some(r => r.opts.some(o => o.name.trim()))) {
        const bar = el('div', 'rf-pills'); bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', 'What you are editing');
        const pill = (text, on, fn, cls = '') => { const b = btn(text, 'rf-pill ' + cls, fn); b.setAttribute('aria-pressed', on); bar.append(b); };
        pill('Edit the boxes', !combo, () => { combo = null; draw(); });
        m.combos.forEach(c => pill(c.name || 'New combination', combo === c, () => { combo = c; draw(); }));
        pill('+ New combination', false, () => { combo = { name: '', picks: [], extra: [] }; m.combos.push(combo); redraw('.rf-combo'); }, 'new'); s.append(bar);
      }
      if (combo) {
        const c = combo, card = el('div', 'rf-card rf-now');
        const name = input(c.name, 'Name it, like Mint chip', v => { c.name = v; const p = s.querySelector('.rf-pill[aria-pressed=true]'); if (p) p.textContent = v || 'New combination'; }, /:/g, 'rf-combo');
        const other = input(c.extra.join(', '), 'Anything not in a box, like mint, chocolate chips', v => { c.extra = v.split(',').map(x => x.trim()).filter(Boolean); }, null, 'rf-other');
        other.addEventListener('change', () => { // extras need a step to go into: the last one, unless told otherwise
          if (c.extra.length && m.steps.length && !m.steps.some(x => x.in.some(y => isSlot(y, ANY)))) { m.steps[m.steps.length - 1].in.push({ text: `{${ANY}}` }); changed(); settle(drawSteps); }
        });
        const done = el('div', 'rf-foot');
        done.append(btn('Done', 'btn-mini', () => { combo = null; if (!c.name.trim() && !c.picks.length && !c.extra.length) m.combos.splice(m.combos.indexOf(c), 1); redraw(); }), btn('Delete this combination', 'linkish', () => { m.combos.splice(m.combos.indexOf(c), 1); combo = null; redraw(); }));
        card.append(name, other, done); s.append(card);
      }
      const known = el('datalist'); known.id = 'rf-preps';
      for (const w of new Set([...m.rows.flatMap(r => r.opts.map(o => (o.prep || '').trim())).filter(Boolean), 'cook', 'melt', 'toast', 'soak overnight', 'chop', 'chill'])) { const o = el('option'); o.value = w; known.append(o); }
      s.append(known);
      m.rows.forEach((r, i) => { if (!combo || r.name.trim()) s.append(rowOf(r, i)); });
      if (!combo) s.append(btn('+ Add a row', 'btn-mini', () => { m.rows.push({ name: '', rule: 'pick one', info: '', opts: [{ name: '', info: '', prep: '' }], own: false }); redraw('.rf-label .rf-name'); }));
      return s;
    }

    // ----- 2. the steps, and the table they make -----
    function stepCard(s, i) {
      const card = el('div', 'rf-card'), head = el('div', 'rf-head'); card.dataset.step = i;
      const name = input(s.text, i ? 'Then what? Like bake 30 min' : 'What do you do first? Like mix', v => { s.text = v; }, null, 'rf-do');
      head.append(el('b', 'rf-no', String(i + 1)), name, btn('×', 'rf-x', () => { // what went into it goes into the step that used it
        m.steps.splice(i, 1); for (const t of m.steps) t.in = t.in.flatMap(x => (x.step === s ? s.in : [x])); redraw();
      }, `Remove step ${i + 1}`));
      const chips = el('div', 'rf-chips');
      s.in.forEach((x, k) => {
        const slot = x.text && x.text.match(/^\{(.+)\}$/);
        const c = btn(`${x.step ? 'Step ' + (m.steps.indexOf(x.step) + 1) : slot ? slot[1] : x.text}  ×`, 'rf-chip in' + (x.step ? ' from' : ''), () => { s.in.splice(k, 1); redraw(); }, 'Take this out'); chips.append(c);
      });
      const more = el('div', 'rf-chips more'), offer = (text, val) => more.append(btn('+ ' + text, 'rf-chip', () => { s.in.push(val); redraw(); }));
      const used = n => m.steps.some(t => t.in.some(x => isSlot(x, n)));
      for (const r of m.rows) if (r.name.trim() && !used(r.name)) offer(r.name, { text: `{${r.name}}` });
      if (m.combos.some(c => c.extra.length) && !used(ANY)) offer('Extras from combinations', { text: `{${ANY}}` });
      const ends = loose(m.steps); for (const t of m.steps.slice(0, i)) if (ends.includes(t)) offer(`Step ${m.steps.indexOf(t) + 1}`, { step: t });
      const typed = el('input', 'rf-ing'); typed.type = 'text'; typed.placeholder = 'type another ingredient, then Enter'; typed.setAttribute('aria-label', `Type an ingredient for step ${i + 1}`);
      const put = () => { const v = typed.value.replace(/[{}]/g, '').trim(); if (!v || s.in.some(x => x.text && low(x.text) === low(v))) return false; s.in.push({ text: v }); return true; };
      enter(typed, () => { if (put()) redraw(`[data-step="${i}"] .rf-ing`); });
      typed.addEventListener('change', () => { if (typed.isConnected && put()) { typed.value = ''; changed(); settle(drawSteps); } });
      more.append(typed); card.append(head, el('small', 'hint', 'What goes in'), chips, more); return card;
    }

    /** The merging table, as the page draws it, with row names where the picks will go. */
    function paintTable() {
      const conv = s => { const kids = s.in.map(x => (x.step ? conv(x.step) : { text: x.text.replace(/^\{(.+)\}$/, '$1'), slot: /^\{/.test(x.text), in: [] })); return { text: s.text || '…', at: m.steps.indexOf(s), in: kids.length ? kids : [{ text: 'nothing yet', empty: true, in: [] }] }; };
      const tops = loose(m.steps).map(conv); tableAt.hidden = !tops.length; if (!tops.length) return tableAt.replaceChildren();
      const deep = n => (n.d = n.in.length ? 1 + Math.max(...n.in.map(deep)) : 0), count = n => (n.n = n.in.length ? n.in.reduce((t, c) => t + count(c), 0) : 1);
      const cols = Math.max(...tops.map(deep)); tops.forEach(count);
      const trs = [], put = (r, td, rs, cs) => { td.rowSpan = rs; td.colSpan = cs; (trs[r] = trs[r] || []).push(td); };
      const walk = (n, r, until) => {
        let y = r; for (const c of n.in) { walk(c, y, n.d); y += c.n; }
        const td = el('td', n.in.length ? 'do' : n.slot ? 'slot' : n.empty ? 'none' : '');
        if (n.in.length) td.append(btn(n.text, '', () => { const f = host.querySelector(`[data-step="${n.at}"] .rf-do`); if (f) { f.focus(); f.scrollIntoView({ block: 'center' }); } }, `Go to step ${n.at + 1}`)); else td.textContent = n.text;
        put(r, td, n.n, 1); if (until - n.d > 1) put(r, el('td', 'gap'), n.n, until - n.d - 1);
      };
      let y = 0; for (const t of tops) { walk(t, y, cols + 1); y += t.n; }
      const table = el('table'); for (const b of m.before.filter(x => x.trim())) { const td = el('td', 'pre', b); td.colSpan = cols + 1; table.insertRow().append(td); }
      trs.forEach(c => table.insertRow().append(...c)); tableAt.replaceChildren(table);
    }

    let stepsAt;
    function drawSteps() {
      const s = section('2', 'Your steps', 'What you do, in order. Tap what goes in, and the merging table builds itself underneath.');
      m.steps.forEach((x, i) => s.append(stepCard(x, i)));
      const named = m.rows.filter(r => r.name.trim());
      const foot = el('div', 'rf-foot');
      foot.append(btn(m.steps.length ? '+ Next step' : '+ First step', 'btn-mini', () => { const last = loose(m.steps).slice(-1)[0]; m.steps.push({ text: '', in: last ? [{ step: last }] : [] }); redraw('.rf-do'); }));
      if (!m.steps.length && named.length > 1) foot.append(btn('Start by mixing everything', 'btn-mini', () => { m.steps.push({ text: 'mix', in: named.map(r => ({ text: `{${r.name}}` })) }); redraw('.rf-do'); }));
      s.append(foot);
      const first = el('details', 'rf-first'), ta = el('textarea'); first.open = m.before.length > 0; ta.rows = 2; ta.value = m.before.join('\n'); ta.placeholder = 'Preheat the oven to 350°F'; ta.setAttribute('aria-label', 'Before you start, one per line');
      ta.addEventListener('input', () => { m.before = ta.value.split('\n'); changed(); });
      first.append(el('summary', '', 'Anything to do before you start? (heat the oven, grease a pan)'), ta);
      s.append(first, warn, tableAt);
      if (stepsAt && stepsAt.isConnected) {
        const a = document.activeElement, card = stepsAt.contains(a) && a.closest('[data-step]');
        stepsAt.replaceWith(s);
        if (card) { const f = s.querySelector(`[data-step="${card.dataset.step}"] .${a.classList[0]}`); if (f) f.focus(); } // keep your place
      }
      return (stepsAt = s);
    }

    function drawStart() {
      const s = el('section', 'rf-sec rf-start'), ta = el('textarea'); ta.rows = 7; ta.setAttribute('aria-label', 'Paste your recipe notes');
      ta.placeholder = '½ cup oats\n\nSweeteners\n- Maple syrup\n- Sugar\n\nToppings\n- Nuts';
      ta.addEventListener('paste', e => { const t = pastedList(e.clipboardData); if (t) { e.preventDefault(); ta.setRangeText(t, ta.selectionStart, ta.selectionEnd, 'end'); } });
      const go = el('div', 'rf-foot');
      go.append(btn('Make my chart', 'btn btn-primary', () => { if (!ta.value.trim()) return ta.focus(); m = fromNotes(ta.value); begun = true; redraw(); }),
        btn('Start with an empty chart', 'btn', () => { begun = true; m.rows.push({ name: '', rule: 'pick one', info: '', opts: [{ name: '', info: '', prep: '' }], own: false }); draw(); after(); host.querySelector('.rf-name').focus(); }),
        btn('Just steps, nothing to choose', 'btn', () => { begun = true; m.steps.push({ text: '', in: [] }); draw(); after(); host.querySelector('.rf-do').focus(); }));
      s.append(el('h4', '', 'Already have it written down?'), el('p', 'hint', 'Paste it here, from Google Docs or anywhere. Each heading with a list under it becomes a row of boxes.'), ta, go);
      return s;
    }

    function draw() {
      if (!begun) return host.replaceChildren(drawStart());
      const notes = section('3', 'Notes', 'Tips, storage, where the idea came from. Leave it empty if there is nothing to add.');
      const nt = el('textarea', 'rf-notes'); nt.rows = 4; nt.value = m.notes; nt.setAttribute('aria-label', 'Notes'); nt.addEventListener('input', () => { m.notes = nt.value; changed(); });
      notes.append(nt); host.replaceChildren(drawChart(), drawSteps(), notes); after();
    }
    draw();
  };
})(this);
