/**
 * Recipes: turns the blocks in a recipe's Markdown into something a form can edit, and back.
 * The website draws the same blocks; the format is described in its assets/js/recipe.js.
 */
(function (root) {
  const Amounts = typeof module !== 'undefined' ? require('./amounts') : root.Amounts;
  const RULES = ['pick one', 'pick any', 'share', 'always'];
  /** "pick one, optional" → { rule, optional }. "optional" alone is pick any, as before. */
  const ruleOf = said => { const t = low(said || 'always').split(/,\s*/); return { rule: t[0] === 'optional' ? 'pick any' : t[0], optional: t.includes('optional'), ...(t.includes('method') && { method: true }) }; };
  const ruleText = r => (r.method ? ` (${r.rule}${r.optional ? ', optional' : ''}, method)` : r.rule === 'always' ? '' : !r.optional ? ` (${r.rule})` : r.rule === 'pick any' ? ' (optional)' : ` (${r.rule}, optional)`);
  const low = s => String(s).trim().toLowerCase();
  const PREP = /\s*\(([^():]+?) first\)/i; // "(melt first)": something to do to one ingredient before it goes in
  const prepOf = t => (t.match(PREP) || [])[1] || '';
  const ANY = 'Anything else';
  // ----- steps that only happen with, or without, some boxes: when = [{ not, row, opt }], or { extra } for a combination's extras -----
  const refOf = (rows, n) => {
    const any = n.match(/^any\s+(.+)$/i), row = rows.find(r => low(r.name) === low(any ? any[1] : n)); if (low(n) === low(ANY)) return { extra: true, row: 'extra', opt: null };
    const hit = !any && find(rows, n); return hit ? { row: hit.row, opt: hit.opt } : row ? { row, opt: null } : null;
  };
  const whenOf = (rows, text) => { const c = Amounts.clauses(text), refs = c.when.map(w => ({ not: w.not, ...refOf(rows, w.name) })); return refs.length && refs.every(w => w.row) ? { text: c.text, when: refs } : { text, when: [] }; };
  const refName = w => (w.extra ? ANY : w.opt ? w.opt.name.split(/[():,]/)[0].trim() : w.row ? `any ${w.row.name.trim()}` : '');
  const set = when => (when || []).filter(w => w.row && refName(w) && refName(w) !== 'any').map(w => ({ ...w, name: refName(w) }));
  const whenText = when => ['with', 'without'].map(k => { const n = set(when).filter(w => !!w.not === (k === 'without')).map(w => w.name.replace(/[():,]/g, '')); return n.length ? ` (${k} ${n.join(', ')})` : ''; }).join('');
  /** The one box a {Butter} in a step means. A row of the same name comes first. */
  const boxOf = (rows, text) => {
    const n = (String(text || '').match(/^\{(.+)\}$/) || [])[1], hit = n ? rows.flatMap(r => r.opts.map(o => ({ row: r, opt: o }))).filter(x => low(x.opt.name) === low(n)) : [];
    return hit.length === 1 && !rows.some(r => low(r.name) === low(n)) ? hit[0] : null;
  };
  /** "melt first" on a box, the old way, becomes a step of its own in front of the step its row goes into. */
  function lift(m) {
    for (const r of m.rows) for (const o of r.opts) {
      const text = String(o.prep || '').trim(), slot = `{${o.name}}`, to = text && m.steps.find(s => s.in.some(x => x.text && low(x.text) === low(`{${r.name}}`)));
      if (!to || !boxOf(m.rows, slot) || m.steps.some(s => s.in.some(x => x.text && low(x.text) === low(slot)))) continue;
      const same = to.in.map(x => x.step).find(s => s && low(s.text) === low(text) && s.in.every(x => (boxOf(m.rows, x.text) || {}).row === r));
      if (same) same.in.push({ text: slot });
      else { const s = { text, in: [{ text: slot }] }; m.steps.splice(m.steps.indexOf(to), 0, s); to.in.splice(to.in.findIndex(x => x.text && low(x.text) === low(`{${r.name}}`)), 0, { step: s }); }
      o.prep = '';
    }
    return m;
  }
  // ----- reminders to yourself, flag = "" or a few words: kept in a comment, so the page never shows them -----
  const MEMO = /^<!-- remember *\n([\s\S]*?)^-->[ \t]*(?:\n|$)/m;
  const memoText = s => String(s || '').replace(/[{}<>]/g, '').replace(/-{2,}/g, '-').replace(/\s+/g, ' ').trim();
  const flaggable = rows => rows.filter(r => !r.method).flatMap(r => [{ row: r, x: r }, ...(r.rule === 'always' ? [] : r.opts.map(o => ({ row: r, x: o })))]).filter(f => f.x.name.trim());
  const memoName = f => (f.x === f.row ? '' : memoText(f.row.name).replace(/:/g, '') + ' / ') + memoText(f.x.name).replace(/:/g, '');
  const flagged = m => flaggable(m.rows).filter(f => f.x.flag != null);
  /** The step a flagged box has to itself, or null. A whole row counts once no other row or step shares its step. */
  const ownStep = (m, f) => (f.x !== f.row && !boxOf(m.rows, `{${f.x.name}}`) ? null : m.steps.find(s => s.in.some(i => i.text && low(i.text) === low(`{${f.x.name}}`)) && (f.x !== f.row || s.in.filter(i => i.step || /^\{.+\}$/.test(i.text)).length === 1)) || null);
  /** Gives a flagged box a step of its own, in front of the one its row goes into, and returns it. */
  function giveStep(m, f) {
    const has = (s, n) => s.in.findIndex(i => i.text && low(i.text) === low(`{${n}}`)), at = m.steps.filter(s => has(s, f.row.name) >= 0), to = at[0];
    const s = { text: memoText(f.x.flag).replace(/\s+first$/i, ''), in: [{ text: `{${f.x.name}}` }] };
    m.steps.splice(to ? m.steps.indexOf(to) : 0, 0, s);
    if (at.length === 1) { const k = has(to, f.row.name); if (f.x === f.row) { s.in[0] = to.in[k]; to.in.splice(k, 1, { step: s }); } else to.in.splice(k, 0, { step: s }); } // in several steps: you say which one it joins
    return s;
  }
  // ----- a whole row that another step already has -----
  const rowAt = (m, r) => m.steps.flatMap(t => t.in.filter(x => x.text && low(x.text) === low(`{${r.name}}`)).map(x => ({ t, x })));
  const reaches = (a, b) => a === b || a.in.some(x => x.step && reaches(x.step, b)); // a later step gets it anyway
  /** The opposite of a condition: "without Swirl" for "with Swirl". Null when it can't be said in one line. */
  const flip = when => {
    const w = set(when); if (!w.length || !w.every(q => q.not === w[0].not && (q.not || q.row === w[0].row)) || (w[0].not && w.length > 1 && !w.every(q => q.row === w[0].row))) return null;
    return w.map(q => ({ not: !q.not, row: q.row, opt: q.opt, extra: q.extra }));
  };
  /** The step a whole row could come to step s from, if there is just one and it always has it. */
  const rowFrom = (m, s, r) => { const at = rowAt(m, r); return at.length === 1 && at[0].t !== s && !set(at[0].x.when).length && !set(at[0].t.when).length ? at[0] : null; };
  /** Puts the row in step s. If s only happens sometimes, the step that had it keeps it for the rest of the time. */
  function bringRow(m, s, r) {
    const from = rowFrom(m, s, r); if (!from) return; const other = flip(s.when);
    if (other && !reaches(from.t, s)) from.x.when = other; else from.t.in.splice(from.t.in.indexOf(from.x), 1); // a skipped step hands its rows to the next one by itself
    s.in.push({ text: `{${r.name}}`, when: [] });
  }
  /** Boxes from A to Z, numbers by size; "None" and boxes without a name go last. */
  const byName = (a, b) => { const late = o => (!o.name.trim() ? 2 : low(o.name) === 'none' ? 1 : 0); return late(a) - late(b) || a.name.trim().localeCompare(b.name.trim(), 'en', { numeric: true, sensitivity: 'base' }); };
  const sorted = m => ({ ...m, rows: m.rows.map(r => (r.rule === 'always' ? r : { ...r, opts: r.opts.slice().sort(byName) })) });
  /** Puts the list in the order it is saved and drawn in: a step comes right after the ones that go into it. `key` places a step. */
  function tidy(m, key) {
    const at = new Map(m.steps.map((t, k) => [t, k])), where = key || (t => at.get(t)), sort = list => list.sort((a, b) => where(a) - where(b)), out = [];
    const walk = t => { const kids = sort(t.in.filter(x => x.step).map(x => x.step)); let k = 0; t.in = t.in.map(x => (x.step ? { ...x, step: kids[k++] } : x)); kids.forEach(walk); out.push(t); };
    sort(loose(m.steps)).forEach(walk); m.steps.splice(0, m.steps.length, ...out); return m;
  }
  /** Moves a step one place earlier. Each step keeps what goes into it; if this one used the step before it, now that one uses this. */
  function earlier(m, s) {
    const i = m.steps.indexOf(s), p = m.steps[i - 1]; if (!p) return false; const link = s.in.findIndex(x => x.step === p), was = m.steps.slice();
    if (link >= 0) {
      for (const t of m.steps) if (t !== s) for (const x of t.in) if (x.step === s) x.step = p;
      s.in.splice(link, 1); p.in.unshift({ step: s });
    }
    const at = new Map(m.steps.map((t, k) => [t, k])); at.set(s, i - 1); at.set(p, i);
    tidy(m, t => (link < 0 && reaches(t, s) ? at.get(s) : at.get(t))); return m.steps.some((t, k) => t !== was[k]);
  }
  /** Moves a step to a place in the list, or as near as it can go. */
  function moveStep(m, s, to) {
    tidy(m);
    for (let n = m.steps.length ** 2; n-- && m.steps.indexOf(s) !== to;) { const i = m.steps.indexOf(s); if (!earlier(m, i > to ? s : m.steps[i + 1]) || (i > to) !== (m.steps.indexOf(s) > to)) return; }
  }
  /** Everything in the recipe that fits what was typed for step s, best first: { kind, name, note, row, opt, step, at }. `at` is the step that has it already, `can` whether it can go in. */
  function search(m, s, typed) {
    const words = low(typed).split(/\s+/).filter(Boolean), out = []; if (!words.length) return out;
    const rank = (name, also) => { const n = low(name); return n === low(typed) ? 0 : n.startsWith(low(typed)) ? 1 : words.every(w => n.includes(w)) ? 2 : words.every(w => `${n} ${low(also)}`.includes(w)) ? 3 : -1; };
    const add = (name, also, x) => { const r = rank(name, also); if (r >= 0) out.push({ name, rank: r, ...x }); }, isBox = (x, o) => x.text && low(x.text) === low(`{${o.name}}`), has = n => m.steps.find(t => t.in.some(x => x.text && low(x.text) === low(`{${n}}`)));
    for (const row of m.rows.filter(r => r.name.trim() && !r.method)) {
      const here = s.in.some(x => x.text && low(x.text) === low(`{${row.name}}`)), at = here ? s : has(row.name);
      add(row.name, '', { kind: 'row', row, at, can: !here }); if (rowFrom(m, s, row)) add(row.name, '', { kind: 'row', row, at, can: true, move: true });
      if (row.rule !== 'always') for (const opt of row.opts.filter(o => o.name.trim() && low(o.name) !== 'none' && boxOf(m.rows, `{${o.name}}`))) { const at = has(opt.name); add(opt.name, row.name, { kind: 'box', row, opt, at: s.in.some(x => isBox(x, opt)) ? s : at, can: !s.in.some(x => isBox(x, opt)) }); }
    }
    const ends = loose(m.steps); m.steps.slice(0, m.steps.indexOf(s)).forEach((step, i) => { if (ends.includes(step) && step.text.trim()) add(step.text, `step ${i + 1}`, { kind: 'step', step, can: true }); });
    return out.sort((a, b) => b.can - a.can || a.rank - b.rank);
  }
  /** Do these picks make it happen? */
  const happens = (when, c) => Amounts.met(set(when), w => (w.extra ? c.extra.length > 0 : c.picks.some(p => (w.opt ? p.opt === w.opt : p.row === w.row && low(p.opt.name) !== 'none'))));
  const ifsOf = x => x.ifs || [];
  /** Pulls "(custard: ½)" out of every amount and ties it to the box it means. */
  const tie = rows => {
    for (const x of rows.flatMap(r => [r, ...r.opts])) { const w = Amounts.whens(x.info); x.info = w.info; x.ifs = [...ifsOf(x), ...w.ifs]; x.max = x.max || w.max; }
    for (const x of rows.flatMap(r => [r, ...r.opts])) for (const i of x.ifs) i.opt = target(rows, i.name);
  };
  /** What an amount can follow: a box, or a row that is always in it. */
  const target = (rows, name) => rows.find(r => r.rule === 'always' && low(r.name) === low(name)) || (find(rows, name) || {}).opt;
  const swapOf = (x, picks) => ifsOf(x).find(i => !i.per && i.opt && i.amt.trim() && picks.some(p => p.opt === i.opt));
  /** The amount when these boxes are picked, and which one changed it. */
  const given = (x, picks) => { const i = swapOf(x, picks); return { info: i ? Amounts.swap(x.info, i.amt) : x.info, by: i && i.opt.name }; };

  function parse(body) {
    const blocks = {};
    let memo = '';
    const notes = String(body || '').replace(MEMO, (all, text) => { memo = text; return ''; }).replace(/^~~~ *(choices|combinations|steps) *\n([\s\S]*?)^~~~ *(?:\n|$)/gm, (all, name, text) => {
      if (name in blocks) return all;
      blocks[name] = text.split('\n').filter(l => l.trim()); return '';
    }).replace(/\n{3,}/g, '\n\n').trim();

    const rows = []; let makes = '';
    for (const l of blocks.choices || []) {
      const o = l.match(/^\s*- ([^:]+)(?::\s*(.*))?$/);
      if (o && rows.length) {
        const info = o[2] || '', row = rows[rows.length - 1];
        if (low(o[1]) === 'my own') row.own = true;
        else row.opts.push({ name: o[1].trim(), info: info.replace(PREP, '').trim(), prep: prepOf(info) });
        continue;
      }
      const r = l.match(/^(.+?)(?:\s*\(((?:pick one|pick any|optional|share|yield)(?:,\s*(?:optional|method))*)\))?\s*(?::\s*(.*))?$/i);
      if (r[2] && low(r[2]) === 'yield') { makes = (r[3] || '').trim(); continue; }
      rows.push({ name: r[1].trim(), ...ruleOf(r[2]), info: r[3] || '', opts: [], own: false });
    }

    tie(rows);
    for (const l of memo.split('\n').filter(l => l.trim())) {
      const i = l.indexOf(':'), name = low(i < 0 ? l : l.slice(0, i)), f = flaggable(rows).find(f => low(memoName(f)) === name); if (f) f.x.flag = i < 0 ? '' : l.slice(i + 1).trim();
    }

    const combos = (blocks.combinations || []).map(l => {
      const i = l.indexOf(':'), said = (i < 0 ? l : l.slice(0, i)).trim(), r = said.match(/^(.*?)\s*\(([1-5])\/5\)$/), c = { name: r ? r[1] : said, rating: r ? +r[2] : 0, picks: [], extra: [] }; // "Mint chip (4/5)"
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
      const s = { ...whenOf(rows, n.text), in: [] };
      for (const c of n.in) s.in.push(c.in.length ? { step: walk(c) } : whenOf(rows, c.text));
      steps.push(s); return s;
    };
    tops.forEach(walk);
    return { makes, rows, combos, before, steps, notes };
  }

  /** Rows where a combination can say how much of each box it uses. */
  const ownAmount = r => r.rule === 'share' || (r.rule === 'pick any' && !r.method);
  /** The box a combination's ingredient means: the same name, or the only one that starts with it (as the website does). */
  function find(rows, item) {
    const all = rows.flatMap(r => r.opts.map(o => ({ row: r, opt: o })));
    const starts = all.filter(x => low(x.opt.name).startsWith(low(item)));
    const hit = all.find(x => low(x.opt.name) === low(item)) || (starts.length === 1 ? starts[0] : null); if (hit) return hit;
    const m = Amounts.lead(item), shared = m && find(rows, m[1]); // "2 tbsp Carrots", in a row that shares an amount
    return shared && ownAmount(shared.row) ? { ...shared, amt: m[0] } : null;
  }

  /** Steps that no later step uses yet. */
  const loose = steps => { const used = new Set(steps.flatMap(s => s.in.map(i => i.step))); return steps.filter(s => !used.has(s)); };

  function write(m) {
    const out = [], block = (name, lines) => { if (lines.length) out.push(`~~~ ${name}\n${lines.join('\n')}\n~~~`); };
    const line = s => String(s || '').replace(/\s+/g, ' ').trim();
    const bare = s => line(s).replace(/[():]/g, ''), choices = line(m.makes) ? [`Makes (yield): ${line(m.makes)}`] : [];
    const amount = (x, box) => [line(x.info), box && line(x.max) ? `(max ${bare(x.max)})` : '', ...ifsOf(x).map(i => {
      const same = i.opt && target(m.rows, i.name) === i.opt, name = i.opt && !same ? i.opt.name.split(/[():]/)[0] : i.name; // follows a renamed box
      if (!line(name) || !line(i.amt) || (i.per != null && !line(i.per))) return '';
      return i.per ? `(per ${bare(i.per)} ${line(name)}: ${i.less ? '-' : '+'}${bare(i.amt)})` : `(${line(name)}: ${box ? 'max ' : ''}${bare(i.amt)})`;
    })].filter(Boolean).join(' ');
    for (const r of m.rows.filter(r => line(r.name))) {
      choices.push(line(r.name) + ruleText(r) + (amount(r) ? `: ${amount(r)}` : ''));
      if (r.rule === 'always') continue;
      for (const o of r.opts.filter(o => line(o.name))) {
        const prep = line(o.prep).replace(/[()]/g, '').replace(/\s+first$/i, '');
        const info = [amount(o, r.rule === 'share'), prep ? `(${prep} first)` : ''].filter(Boolean).join(' ');
        choices.push(`- ${line(o.name)}${info ? ': ' + info : ''}`);
      }
      if (r.own) choices.push('- My own');
    }
    block('choices', choices);
    block('combinations', m.combos.filter(c => line(c.name)).map(c => {
      const picks = m.rows.flatMap(r => r.opts.flatMap(o => { const p = c.picks.find(x => x.opt === o); return p ? [(ownAmount(r) && line(p.amt) ? line(p.amt) + ' ' : '') + line(o.name)] : []; }));
      return `${line(c.name)}${c.rating ? ` (${c.rating}/5)` : ''}: ${[...picks, ...c.extra.map(line)].filter(Boolean).join(', ')}`.trim();
    }));
    const steps = m.before.map(line).filter(Boolean).map(l => l.replace(/^- /, ''));
    const put = (s, pad) => {
      steps.push(`${pad}- ${line(s.text) || 'step'}${whenText(s.when)}`);
      for (const i of s.in) if (i.step) put(i.step, pad + '  '); else if (line(i.text)) steps.push(`${pad}  - ${line(i.text)}${whenText(i.when)}`);
    };
    loose(m.steps).forEach(s => put(s, ''));
    block('steps', steps);
    const memo = flagged(m).map(f => memoName(f) + (memoText(f.x.flag) ? `: ${memoText(f.x.flag)}` : '')); if (memo.length) out.push(`<!-- remember\n${memo.join('\n')}\n-->`);
    if (m.notes.trim()) out.push(m.notes.trim());
    return out.join('\n\n');
  }

  /** What would look wrong on the page, in plain words. */
  function check(m) {
    const line = s => String(s || '').trim(), notes = [], named = m.rows.filter(r => r.name.trim());
    const used = new Set(m.steps.flatMap(s => s.in.filter(i => i.text).map(i => low(i.text))));
    if (m.steps.length) {
      const left = named.filter(r => !r.method && !used.has(low(`{${r.name}}`)) && !(r.opts.some(o => o.name.trim()) && !r.own && r.opts.every(o => !o.name.trim() || low(o.name) === 'none' || used.has(low(`{${o.name}}`)))));
      if (left.length) notes.push(`Not used in any step yet, so not in the table: ${left.map(r => r.name).join(', ')}.`);
      if (m.combos.some(c => c.extra.length) && !used.has(low(`{${ANY}}`))) notes.push(`Your combinations have other ingredients. Add “${ANY}” to the step where they go in.`);
      const asked = m.steps.flatMap(s => [s, ...s.in]).flatMap(x => set(x.when));
      for (const r of named.filter(r => r.method)) for (const o of r.opts.filter(o => o.name.trim() && low(o.name) !== 'none')) if (!asked.some(w => w.opt === o || (w.row === r && !w.opt)) && !m.rows.some(q => [q, ...q.opts].some(x => ifsOf(x).some(i => i.opt === o)))) notes.push(`Picking ${o.name} changes nothing yet. Under a step or an ingredient, press “only if…” and choose it.`);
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
          const a = Amounts.read(p.amt), worth = Amounts.links(p.opt.info, total, p.opt.name);
          if (!a) notes.push(`${c.name}: “${p.amt}” of ${p.opt.name} isn’t an amount I can read. Try 2 tbsp or 30 g.`);
          else if (!worth[a.kind]) notes.push(`${c.name}: to use ${p.amt} of ${p.opt.name}, put what it weighs in its box, like 1 cup = 100 g, or in Settings.`);
          else {
            sum += a.value * worth[a.kind];
            const s = swapOf(p.opt, c.picks), top = s ? Amounts.swap(p.opt.max, s.amt) : p.opt.max, cap = Amounts.first(top);
            if (cap && worth[cap.kind] && a.value * worth[a.kind] > cap.value * worth[cap.kind] * 1.01) notes.push(`${c.name}: ${p.amt} of ${p.opt.name} is over its max of ${top}${s ? ` with ${low(s.opt.name)}` : ''}.`);
          }
        }
        if (sum > total.value * 1.01) notes.push(`${c.name}: ${r.name} adds up to ${Amounts.write(sum, total.show, total.word)}, over the ${Amounts.write(total.value, total.show, total.word)} it can hold.`);
      }
    }
    for (const x of named.flatMap(r => [r, ...r.opts])) for (const i of ifsOf(x)) if (!i.opt && i.name) notes.push(`${x.name}: there is no box called “${i.name}”, so this amount won’t change.`);
    // ratios need amounts that can be told in the same units
    const holds = (r, x) => {
      if (r.rule !== 'share' || x === r) return Amounts.holds(x.info || r.info, x.name);
      const total = Amounts.limit(r.info), out = {}; if (total) for (const [k, w] of Object.entries(Amounts.links(x.info, total, x.name))) out[k] = 1 / w; return out;
    };
    for (const r of named) for (const x of [r, ...(r.rule === 'share' ? [] : r.opts)]) for (const i of ifsOf(x)) {
      if (!i.per || !i.opt || !String(i.amt).trim()) continue;
      const from = m.rows.find(q => q === i.opt || q.opts.includes(i.opt)); if (!from) continue;
      const per = Amounts.first(i.per), has = holds(from, i.opt), own = x.info || (x === r ? '' : r.info);
      if (!per) notes.push(`${x.name}: “for every ${i.per}” isn’t an amount I can read. Try 1 tbsp or 10 g.`);
      else if (!(per.kind in has)) notes.push(`${x.name}: “for every ${i.per} of ${i.opt.name}” can’t be worked out, because ${i.opt.name} ${Object.keys(has).length ? 'is measured differently. Put both in its box, like 1 cup = 100 g, or add its weight in Settings' : 'has no amount'}.`);
      else {
        const limit = x === r && r.rule === 'share' && Amounts.limit(own), ratio = [{ per: i.per, amt: i.amt, has }];
        if (limit ? Amounts.shift(limit.kind, { [limit.kind]: 1 }, own, ratio) == null : !Amounts.vary(own, ratio, x.name)) notes.push(`${x.name}: ${i.amt} can’t be ${i.less ? 'taken from' : 'added to'} “${own || 'nothing'}”. Use one amount, in the same kind of unit.`);
      }
    }
    for (const r of named.filter(r => r.rule === 'share')) for (const o of r.opts) {
      const total = Amounts.limit(r.info), cap = Amounts.first(o.max); if (!total || !String(o.max || '').trim()) continue;
      if (!cap) notes.push(`${o.name}: “${o.max}” isn’t a max I can read. Try 2 tbsp.`); else if (!Amounts.links(o.info, total, o.name)[cap.kind]) notes.push(`${o.name}: a max of ${o.max} can’t be compared with ${r.info}, unless its box or Settings says what a cup weighs.`);
    }
    if (line(m.makes) && !Amounts.first(m.makes)) notes.push('Makes: start with a number, like 2 servings or 12 cookies.');
    if (empty.length) notes.push(`Nothing to pick from yet in: ${empty.map(r => r.name).join(', ')}.`);
    return notes;
  }

  /**
   * Rows, amounts and steps out of ordinary notes: a heading with a list under it is a row, "½ cup oats" is always in,
   * a list under "Steps" is the steps. Anything it can't place goes to the notes, so nothing is lost.
   */
  function fromNotes(text) {
    const m = { makes: '', rows: [], combos: [], before: [], steps: [], notes: '' }, rest = [], amounts = [];
    const LIST = /^\s*(?:[-*•●○▪]|\d+[.)])\s+/, AMOUNT = /^((?:\d|[¼½¾⅓⅔⅛⅜⅝⅞])[\d\s¼½¾⅓⅔⅛⅜⅝⅞/.–-]*\s*(?:(?:cups?|tbsps?|tablespoons?|tsps?|teaspoons?|oz|ounces?|lbs?|g|kg|ml|l|servings?|cloves?|cans?|pinch(?:es)?)\b\.?)?)\s*(?:of\s+)?(\S.*)$/i;
    const clean = t => t.replace(/[:,(){}]+/g, ' ').replace(/\s+/g, ' ').trim(), cap = t => t.charAt(0).toUpperCase() + t.slice(1);
    const lines = String(text || '').split('\n').map(l => l.replace(/\u00a0/g, ' ').trimEnd()).filter(l => l.trim());
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i].trim(), y = l.replace(LIST, '').match(/^(makes|serves|servings|yields?)\b\s*:?\s*(\d.*)$/i);
      if (y && !m.makes) { m.makes = y[2] + (/^serv/i.test(y[1]) && /^[\d\s–-]+$/.test(y[2]) ? ' servings' : ''); continue; }
      if (!LIST.test(l) && i + 1 < lines.length && LIST.test(lines[i + 1])) {
        const items = []; while (i + 1 < lines.length && LIST.test(lines[i + 1])) items.push(lines[++i].replace(LIST, '').trim());
        if (/^(steps?|method|directions?|instructions?)\b/i.test(l)) {
          for (const t of items) { const last = m.steps[m.steps.length - 1]; m.steps.push({ text: t, in: last ? [{ step: last }] : [] }); }
          continue;
        }
        const said = (l.match(/\(((?:pick one|pick any|optional|share)(?:,\s*optional)?)\)/i) || [])[1];
        const row = { name: clean(l.replace(/\(.*?\)/g, '')), ...ruleOf(said || (/topping|extra|garnish|optional/i.test(l) ? 'optional' : 'pick one')), info: '', opts: [], own: false };
        for (const t of items) {
          const prep = prepOf(t), w = Amounts.whens(t.replace(PREP, '')), x = w.info, ifs = w.ifs, max = w.max, a = x.match(AMOUNT), at = x.indexOf(':');
          row.opts.push(at > 0 ? { name: clean(x.slice(0, at)), info: x.slice(at + 1).trim(), prep, ifs, max } : a ? { name: cap(clean(a[2])), info: a[1].trim(), prep, ifs, max } : { name: clean(x), info: '', prep, ifs, max });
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

  /** Ingredients measured by cup or gram whose weight isn't known, so one can't become the other. */
  const unweighed = m => {
    const out = new Map(), add = (name, map) => { if (name.trim() && low(name) !== 'none' && (map.volume != null) !== (map.weight != null)) out.set(low(name), name.trim()); };
    for (const r of m.rows) {
      if (r.rule === 'always') add(r.name, Amounts.holds(r.info, r.name));
      else for (const o of r.opts) { const total = r.rule === 'share' && Amounts.limit(r.info); if (r.rule !== 'share') add(o.name, Amounts.holds(o.info || r.info, o.name)); else if (total && total.kind !== 'count') add(o.name, Amounts.links(o.info, total, o.name)); }
    }
    return [...out.values()];
  };
  /** "1 cup = 92 g" in a box, as grams in a cup; null when it doesn't say. */
  const typedWeight = info => {
    for (const p of String(info || '').split(/[,;()]/)) {
      const s = p.split('=').map(x => Amounts.read(x)); if (s.length !== 2 || !s[0] || !s[1]) continue;
      const v = s.find(x => x.kind === 'volume'), w = s.find(x => x.kind === 'weight'); if (v && w && v.value > 0 && w.value > 0) return +(w.value * 48 / v.value).toFixed(1);
    }
    return null;
  };
  const api = { typedWeight, parse, write, check, loose, fromNotes, unweighed, lift, flagged, ownStep, giveStep, rowFrom, bringRow, moveStep, tidy, sorted, search, RULES, ANY };
  if (typeof module !== 'undefined') module.exports = api; else root.Recipe = api;
  if (typeof document === 'undefined') return;

  // ---------- the editor: the chart itself, with things you can type in ----------
  const LABEL = { 'pick one': 'Pick one', 'pick any': 'Any, no limit', share: 'Any, with a limit', always: 'Always in it' };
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

  /** Fills `host` with an editor for the recipe in `body`; calls onChange(newBody) after each edit. `scale` looks up and keeps weights; `folds` is a Set of what is folded up. `quick` shows only the combinations: rate them, change them, add one. */
  api.form = function form(host, body, onChange, scale, folds = new Set(), quick = false) {
    let m = sorted(parse(body)), combo = null, part = 0, begun = !!String(body || '').trim();
    const warn = el('ul', 'rf-warn'), tableAt = el('div', 'rf-table'), remindAt = el('div', 'rf-remind');
    const after = () => { const n = check(m).filter(t => !quick || (combo && t.startsWith(`${combo.name}: `))); warn.replaceChildren(...n.map(t => el('li', '', t))); warn.hidden = !n.length || !begun; paintTable(); paintReminders(); clearTimeout(weighing); weighing = setTimeout(paintWeights, 700); };
    // ----- weights nobody has given yet: looked up by themselves, used only once you say so -----
    let weighing, shut = false; const weightsAt = el('details', 'rf-weights'), looked = new Map(), lines = new Map(), skipped = new Set();
    weightsAt.hidden = true; weightsAt.addEventListener('toggle', () => { shut = !weightsAt.open; });
    async function paintWeights() {
      if (!scale || !host.isConnected) return;
      const names = unweighed(m).filter(n => !skipped.has(low(n)));
      await Promise.all(names.filter(n => !looked.has(low(n))).map(async n => { try { looked.set(low(n), await scale.find(n)); } catch { /* asked again after the next edit */ } }));
      if (!host.isConnected) return;
      const now = unweighed(m).filter(n => !skipped.has(low(n)) && looked.has(low(n))), rows = now.map(n => lines.get(low(n)) || lines.set(low(n), weightLine(n)).get(low(n)));
      const list = weightsAt.lastElementChild; weightsAt.hidden = !now.length; if (!now.length) return;
      weightsAt.firstElementChild.textContent = `${now.length} ingredient${now.length > 1 ? 's have' : ' has'} no weight yet`; weightsAt.open = !shut;
      if (rows.length !== list.children.length || rows.some((r, i) => list.children[i] !== r)) list.replaceChildren(...rows); // leaves a line you are in alone
    }
    function weightLine(name) {
      const line = el('div', 'rf-weigh'), pick = el('select'), own = el('input'), note = el('p', 'hint'), found = looked.get(low(name)); pick.setAttribute('aria-label', `Weight of ${name}`);
      const option = (w, i) => { const o = el('option', '', `1 cup = ${w.grams} g: ${w.name}`); o.value = i; return o; };
      found.forEach((w, i) => pick.append(option(w, i))); const type = el('option', '', 'Type it myself'); type.value = 'own'; pick.append(type);
      own.type = 'text'; own.inputMode = 'decimal'; own.placeholder = 'grams in a cup'; own.setAttribute('aria-label', `Grams in a cup of ${name}`);
      const show = () => { own.hidden = pick.value !== 'own'; }; pick.addEventListener('change', () => { show(); if (!own.hidden) own.focus(); });
      const keep = async () => {
        const g = pick.value === 'own' ? parseFloat(own.value) : found[pick.value].grams; if (!(g > 0)) { note.textContent = 'Type a number of grams, like 120.'; return own.focus(); }
        try { await scale.keep(name, g); looked.delete(low(name)); lines.delete(low(name)); if (host.isConnected) { redraw(); paintWeights(); } } catch (e) { scale.fail(e); }
      };
      enter(own, keep); if (!found.length) note.textContent = 'The USDA has no weight for this one.';
      line.append(el('b', '', name), pick, own, btn('Use this', 'btn-mini', keep, `Use this weight for ${name}`));
      if (scale.ask) line.append(btn('Search the web', 'linkish', async e => {
        const b = e.currentTarget; b.disabled = true; b.textContent = 'Searching…'; note.textContent = '';
        try {
          const w = await scale.ask(name); if (!w) { note.textContent = 'No page with a weight turned up. You can type one yourself.'; return; }
          found.push(w); type.before(option(w, found.length - 1)); pick.value = String(found.length - 1); show();
          const a = el('a', '', w.source); a.href = w.url; a.target = '_blank'; a.rel = 'noopener'; note.replaceChildren('Claude found this on ', a, '. Check it before you use it.');
        } catch (x) { scale.fail(x); } finally { b.disabled = false; b.textContent = 'Search the web'; }
      }, `Search the web for the weight of ${name}`));
      line.append(btn('Skip', 'linkish', () => { skipped.add(low(name)); paintWeights(); }, `Skip ${name}`), note); show(); return line;
    }
    weightsAt.append(el('summary'), el('p', 'hint', 'With a weight, cups and grams can convert. Pick the closest match, and it’s kept in Settings for every recipe.'), el('div', 'rf-weigh-list'));
    // A weight typed into a box is kept for every recipe, unless that ingredient already has one: then it is only this box's.
    const kept = new WeakMap(); let keeping = Promise.resolve();
    const keepTyped = () => { if (scale) keeping = keeping.then(async () => {
      for (const o of m.rows.filter(r => !r.method).flatMap(r => (r.rule === 'always' ? [r] : r.opts))) {
        const name = o.name.trim(), g = typedWeight(o.info), had = name && Amounts.weightOf(name), last = kept.get(o);
        if (!name || low(name) === 'none' || !g || had === g || (had && !(last && last.name === low(name) && Math.abs(last.g - had) < 0.1))) continue; // one you just typed here can still be corrected
        try { await scale.keep(name, g); kept.set(o, { name: low(name), g }); } catch (e) { scale.fail(e); return; }
        if (host.isConnected) after();
      }
    }); };
    const changed = () => { onChange(write(sorted(m))); after(); };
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
    // ----- folding: categories, and the numbered parts -----
    const foldKey = r => 'row ' + low(r.name), folded = r => !!r.name.trim() && folds.has(foldKey(r));
    const fold = (key, on, sel) => { if (on) folds.add(key); else folds.delete(key); draw(); const t = sel && host.querySelector(sel); if (t) t.focus({ preventScroll: true }); };
    const folder = (key, name, sel, text) => { const shut = folds.has(key), b = btn(`${shut ? '▸' : '▾'}${text ? ' ' + text : ''}`, 'rf-x rf-fold', () => fold(key, !shut, sel), `${shut ? 'Open' : 'Fold up'} ${name}`); b.setAttribute('aria-expanded', !shut); return b; };
    const section = (n, title, help) => { const s = el('section', 'rf-sec' + (folds.has('part ' + n) ? ' shut' : '')), h = el('h4'); s.dataset.part = n; h.append(el('span', 'rf-num', n), title, folder('part ' + n, title, `[data-part="${n}"] > h4 .rf-fold`)); s.append(h, el('p', 'hint', help)); return s; };

    /**
     * "With Custard, use ½ cup" or "for every 1 tbsp of Carrots, less 1 tsp": lines under an amount, and the button that adds one.
     * `r` is its row, `x` the box or the row itself. A box in a row with a limit changes its max instead, so it has no ratios.
     */
    function changes(x, r, i, at) {
      const lines = el('div', 'rf-ifs'), capped = x !== r && r.rule === 'share'; x.ifs = ifsOf(x);
      const choose = (label, list, val, fn) => { const s = el('select'); s.setAttribute('aria-label', label); for (const [v, t] of list) { const o = el('option', '', t); o.value = v; s.append(o); } s.value = val; s.addEventListener('change', () => fn(s.value)); return s; };
      x.ifs.forEach((c, k) => {
        const l = el('div', 'rf-if' + (c.per != null ? ' ratio' : '')), items = [['', 'pick one…']]; let now = '';
        m.rows.forEach((q, n) => { if (q === r) return; if (q.rule === 'always') { if (q.name.trim() && c.per != null) items.push([`${n}`, q.name]); if (q === c.opt) now = `${n}`; } else q.opts.forEach((o, j) => { if (o.name.trim() && low(o.name) !== 'none') { items.push([`${n}.${j}`, o.name]); if (o === c.opt) now = `${n}.${j}`; } }); });
        const pick = choose('Which ingredient', items, now, v => { const [n, j] = v.split('.'); c.opt = !v ? null : j == null ? m.rows[n] : m.rows[n].opts[j]; c.name = c.opt ? c.opt.name.split(/[():]/)[0].trim() : ''; changed(); (c.per != null && !c.per ? per : amt).focus(); });
        const kind = choose('How it changes', [['with', 'with'], ['per', 'for every']], c.per != null ? 'per' : 'with', v => { if (v === 'per') { c.per = ''; c.less = true; } else { delete c.per; delete c.less; if (c.opt && c.opt.rule === 'always') { c.opt = null; c.name = ''; } } draw(); changed(); const all = host.querySelectorAll(`[data-row="${i}"] ${at} .rf-if`); if (all[k]) all[k].querySelector(v === 'per' ? '.rf-per' : 'select:nth-of-type(2)').focus(); });
        const amt = input(c.amt, c.per != null ? '1 tsp' : capped ? 'max, like 1 tbsp' : 'use, like ½', v => { c.amt = v; }, /[():]/g, 'rf-ia');
        amt.title = c.per != null ? 'How much to add or take away each time.' : capped ? 'The most this can be then.' : 'The amount to use then. Put 0 to leave it out.';
        const gone = btn('×', 'rf-x', () => { x.ifs.splice(k, 1); redraw(); }, 'Remove this change');
        const per = c.per != null && input(c.per, '1 tbsp', v => { c.per = v; }, /[():]/g, 'rf-ia rf-per');
        if (!per) l.append(...(capped ? [] : [kind]), pick, amt, gone);
        else l.append(kind, per, el('span', 'rf-of', 'of'), pick, choose('Add or take away', [['less', 'less'], ['plus', 'plus']], c.less ? 'less' : 'plus', v => { c.less = v === 'less'; changed(); }), amt, gone);
        if (capped) l.classList.add('capped'); lines.append(l);
      });
      const add = btn('if…', 'rf-ifadd', () => { x.ifs.push({ name: '', amt: '', opt: null }); draw(); after(); const all = host.querySelectorAll(`[data-row="${i}"] ${at} .rf-if`); if (all.length) all[all.length - 1].querySelector('select').focus(); }, `Change the ${capped ? 'max' : 'amount'} of ${x.name || 'this'} when something else is picked`);
      return { lines, add };
    }
    /** "Only with Swirl, and without Strawberry": the lines under a step or an ingredient, and the button that adds one. */
    function whenLines(x, what, at) {
      const box = el('div', 'rf-whens'), when = x.when || (x.when = []);
      const choose = (label, val) => { const s = el('select'); s.setAttribute('aria-label', label); s.now = val; return s; }, put = (to, v, t) => { const o = el('option', '', t); o.value = v; to.append(o); };
      const back = k => { redraw(); const all = host.querySelectorAll(`${at} .rf-when`); if (all[k]) all[k].querySelector('select:last-of-type').focus(); };
      when.forEach((w, k) => {
        const l = el('div', 'rf-when'), same = !w.not && w.row && when.slice(0, k).some(q => !q.not && q.row === w.row);
        const how = choose('With or without'); put(how, '', 'with'); put(how, '1', 'without'); how.value = w.not ? '1' : ''; how.addEventListener('change', () => { w.not = !!how.value; back(k); });
        const pick = choose('Which pick'); put(pick, '', 'pick one…'); let now = '';
        const whole = el('optgroup'); whole.label = 'Whole categories'; pick.append(whole);
        m.rows.forEach((r, n) => {
          const os = r.opts.filter(o => o.name.trim() && low(o.name) !== 'none'); if (r.rule === 'always' || !r.name.trim() || (!os.length && !r.own)) return;
          put(whole, `${n}`, `any ${r.name}`); if (r === w.row && !w.opt) now = `${n}`; if (!os.length) return;
          const g = el('optgroup'); g.label = r.name;
          for (const o of os) { put(g, `${n}.${r.opts.indexOf(o)}`, o.name); if (o === w.opt) now = `${n}.${r.opts.indexOf(o)}`; } pick.append(g);
        });
        if (!whole.children.length) whole.remove();
        if (w.extra || m.combos.some(c => c.extra.length)) put(pick, 'extra', 'extras from combinations'); if (w.extra) now = 'extra';
        put(pick, 'new', '+ a new way to make it…'); pick.value = now;
        pick.addEventListener('change', () => {
          const v = pick.value; if (v === 'new') return naming();
          const [n, j] = v.split('.'); w.extra = v === 'extra'; w.row = w.extra ? 'extra' : v ? m.rows[n] : null; w.opt = v && !w.extra && j != null ? m.rows[n].opts[j] : null; back(k);
        });
        const naming = () => { // "Swirl" becomes a box in a row that isn't an ingredient
          const i = el('input'); i.type = 'text'; i.placeholder = 'name it, like Swirl'; i.setAttribute('aria-label', 'Name the new way to make it'); let done = false;
          const add = () => {
            const name = i.value.replace(/[:,()]/g, ' ').replace(/\s+/g, ' ').trim(); if (done) return; done = true; if (!name) return back(k);
            const same = find(m.rows, name); let r = same && low(same.opt.name) === low(name) ? same.row : m.rows.find(r => r.method), o = r && r.opts.find(o => low(o.name) === low(name));
            if (!r) m.rows.unshift(r = wayRow()); if (!o) r.opts.push(o = { name, info: '', prep: '' });
            w.extra = false; w.row = r; w.opt = o; back(k);
          };
          enter(i, add); i.addEventListener('change', () => settle(add)); pick.replaceWith(i); i.focus();
        };
        l.append(el('span', '', !k ? 'only' : same ? 'or' : 'and'), how, pick, btn('×', 'rf-x', () => { when.splice(k, 1); redraw(); }, 'Remove this condition')); box.append(l);
      });
      const add = btn(when.length ? '+ and…' : 'only if…', 'rf-ifadd', () => { when.push({ not: false, row: null, opt: null }); back(when.length - 1); }, `${when.length ? 'Add another condition for' : 'Say when to use'} ${what}`);
      return { box, add };
    }
    const wayRow = () => ({ name: m.rows.some(r => low(r.name) === 'how to make it') ? 'Another way' : 'How to make it', rule: 'pick one', optional: true, method: true, info: '', opts: [], own: false });
    const forget = opts => {
      for (const x of m.steps.flatMap(s => [s, ...s.in])) if (x.when) x.when = x.when.filter(w => !opts.includes(w.opt) && !opts.includes(w.row));
      for (const x of m.rows.flatMap(r => [r, ...r.opts])) x.ifs = ifsOf(x).filter(i => !i.opt || !opts.includes(i.opt));
    };

    // ----- "there is something special about this one", said at its box and shown again at the steps -----
    /** The ⚑ for a box, and the line for what is special about it. */
    function flagOf(x, at) {
      const on = x.flag != null, b = btn('⚑', 'rf-x rf-flag', () => { if (on) delete x.flag; else x.flag = ''; redraw(); const t = host.querySelector(`${at} ${on ? '.rf-flag' : '.rf-memo'}`); if (t) t.focus(); }, on ? `Stop reminding me about ${x.name || 'this'}` : `Remind me about ${x.name || 'this'} at the steps`);
      b.setAttribute('aria-pressed', on);
      return { b, line: on ? [input(x.flag, 'what’s special? like toast first', v => { x.flag = v; }, /[{}<>]/g, 'rf-oi rf-memo')] : [] };
    }
    function paintReminders() {
      const list = flagged(m); remindAt.hidden = !list.length; if (!list.length) return remindAt.replaceChildren();
      const go = s => { const f = host.querySelector(`[data-step="${m.steps.indexOf(s)}"] .rf-do`); if (f) { f.scrollIntoView({ block: 'center' }); f.focus({ preventScroll: true }); } };
      remindAt.replaceChildren(el('b', 'rf-remind-t', '⚑ Don’t forget'), ...list.map(f => {
        const s = ownStep(m, f), l = el('div', 'rf-memo-line' + (s ? ' done' : '')), what = el('span'), clear = f.x === f.row || boxOf(m.rows, `{${f.x.name}}`);
        what.append(el('b', '', f.x.name), memoText(f.x.flag) ? `: ${memoText(f.x.flag)}` : '');
        l.append(what, s ? btn(`✓ in step ${m.steps.indexOf(s) + 1}`, 'linkish', () => go(s), `Go to step ${m.steps.indexOf(s) + 1}`) : clear ? btn('+ Make it a step', 'btn-mini', () => { const s = giveStep(m, f); redraw(); go(s); }, `Make a step for ${f.x.name}`) : '',
          btn('×', 'rf-x', () => { delete f.x.flag; redraw(); }, `Stop reminding me about ${f.x.name}`)); return l;
      }));
    }

    // ----- 1. the boxes, which are also how a combination is picked -----
    const weighs = name => { const g = Amounts.weightOf(name); return g ? `1 cup = ${Math.round(g)} g (known)` : '1 cup = ? g (optional)'; };
    function tile(r, i, o) {
      const on = combo && combo.picks.find(p => p.opt === o);
      if (combo) {
        const b = btn('', 'rf-tile pick' + (on ? ' on' : ''), () => {
          combo.picks = combo.picks.filter(p => p.opt !== o && !(!on && r.rule === 'pick one' && p.row === r));
          if (!on) combo.picks.push({ row: r, opt: o });
          redraw(); const again = host.querySelectorAll('.rf-tile.pick')[at]; if (again) again.focus();
        });
        const at = quick ? r.opts.filter(y => y.name.trim()).indexOf(o) : m.rows.slice(0, i).reduce((t, x) => t + (x.rule === 'always' || folded(x) ? 0 : x.opts.filter(y => y.name.trim()).length), 0) + r.opts.filter(y => y.name.trim()).indexOf(o);
        b.setAttribute('aria-pressed', !!on); const g = given(o, combo.picks); b.append(el('b', '', o.name), el('span', '', g.by ? `${g.info}, with ${low(g.by)}` : o.info));
        if (!on || !ownAmount(r)) return b;
        const both = el('div', 'rf-both'), amt = input(on.amt || '', r.rule === 'share' ? 'an even share' : 'as written, or like 2 tbsp', v => { on.amt = v; }, /,/g, 'rf-amt'); amt.setAttribute('aria-label', `How much ${o.name}`); both.append(b, amt); return both;
      }
      const t = el('div', 'rf-tile' + (o.flag != null ? ' flagged' : ''));
      const name = input(o.name, 'Ingredient', v => {
        if (boxOf(m.rows, `{${o.name}}`)) for (const s of m.steps) for (const x of s.in) if (isSlot(x, o.name)) x.text = `{${v}}`; // the steps keep pointing at this box
        o.name = v; if (/ g\b/.test(info.placeholder)) info.placeholder = weighs(v); }, /[:,]/g, 'rf-on'), info = input(o.info, r.rule !== 'share' ? 'amount' : (Amounts.limit(r.info) || {}).kind === 'count' ? 'one serving, like ¼ cup' : weighs(o.name), v => { o.info = v; }, null, 'rf-oi');
      name.addEventListener('change', keepTyped); info.addEventListener('change', keepTyped);
      const next = () => { r.opts.splice(r.opts.indexOf(o) + 1, 0, { name: '', info: '', prep: '' }); redraw(); host.querySelectorAll(`[data-row="${i}"] .rf-on`)[r.opts.indexOf(o) + 1].focus(); };
      enter(name, () => info.focus()); enter(info, next);
      const prep = el('span', 'first', o.prep ? `${o.prep} first: a step, once ${r.name || 'this row'} is in one` : '');
      const more = changes(o, r, i, `.rf-tiles > :nth-child(${r.opts.indexOf(o) + 1})`);
      const flag = flagOf(o, `[data-row="${i}"] .rf-tiles > :nth-child(${r.opts.indexOf(o) + 1})`); flag.b.hidden = !!r.method;
      const tools = el('div', 'rf-tools'); tools.append(prep, more.add, flag.b, btn('×', 'rf-x', () => {
        forget([o]); if (boxOf(m.rows, `{${o.name}}`)) for (const s of m.steps) s.in = s.in.filter(x => !isSlot(x, o.name));
        r.opts.splice(r.opts.indexOf(o), 1); for (const c of m.combos) c.picks = c.picks.filter(p => p.opt !== o); redraw();
      }, `Remove ${o.name || 'this box'}`));
      const max = r.rule === 'share' ? [input(o.max || '', 'max, like 2 tbsp (optional)', v => { o.max = v; }, /[():]/g, 'rf-oi rf-max')] : [];
      if (max[0]) max[0].title = 'The most of this one, however much room the row has.';
      if (r.method) { info.placeholder = 'a few words about it (optional)'; more.add.hidden = true; }
      t.append(name, info, ...max, ...(r.method ? [] : flag.line), more.lines, tools); return t;
    }

    function rowOf(r, i) {
      const row = el('div', 'rf-row' + (r.optional && r.rule !== 'always' ? ' optional' : '')), lab = el('div', 'rf-label'), tiles = el('div', 'rf-tiles');
      row.dataset.row = i;
      const shutter = r.name.trim() ? [folder(foldKey(r), r.name, `[data-row="${i}"] .rf-fold`)] : [];
      if (folded(r)) {
        const os = r.opts.filter(o => o.name.trim()), picks = combo ? combo.picks.filter(p => p.row === r).map(p => p.opt.name) : [], bar = btn('', 'rf-bar', () => fold(foldKey(r), false, `[data-row="${i}"] .rf-fold`), `Open ${r.name}`);
        const says = r.rule === 'always' ? r.info || 'always in it' : combo ? picks.join(', ') || 'nothing picked' : `${os.length} box${os.length === 1 ? '' : 'es'}${os.length ? ': ' + os.map(o => o.name).join(', ') : ''}`;
        bar.classList.add('rf-fold'); bar.setAttribute('aria-expanded', 'false'); bar.append(el('b', '', `▸ ${r.name}`), el('span', '', ([r, ...r.opts].some(x => x.flag != null) ? '⚑ ' : '') + says)); row.classList.add('folded'); row.append(bar); return row;
      }
      if (!combo && r.rule !== 'always') row.addEventListener('focusout', e => { // A to Z once you are done with this row, so nothing moves while you type
        if (row.contains(e.relatedTarget)) return;
        settle(() => setTimeout(() => {
          const here = host.querySelector(`[data-row="${i}"]`); if (!host.isConnected || m.rows[i] !== r || (here && here.contains(document.activeElement))) return; const next = r.opts.slice().sort(byName); if (next.every((o, k) => o === r.opts[k])) return;
          const all = () => [...host.querySelectorAll('input, select, textarea, button, summary')], a = document.activeElement, at = all().indexOf(a), sel = at >= 0 && a.type === 'text' ? [a.selectionStart, a.selectionEnd] : null;
          r.opts = next; draw(); const f = all()[at]; if (f) { f.focus({ preventScroll: true }); if (sel && f.type === 'text') f.setSelectionRange(...sel); } // you stay where you went
        }));
      });
      if (combo) {
        lab.append(...shutter, el('b', '', r.name), el('span', '', LABEL[r.rule] + (r.optional && r.rule !== 'always' ? ', optional' : '')));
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
      for (const k of r.method ? RULES.slice(0, 2) : RULES) { const o = el('option', '', LABEL[k]); o.value = k; rule.append(o); }
      rule.value = r.rule; rule.addEventListener('change', () => { r.rule = rule.value; redraw(); });
      const swap = by => { const to = i + by; if (to < 0 || to >= m.rows.length) return; m.rows.splice(i, 1); m.rows.splice(to, 0, r); redraw(); };
      const tools = el('div', 'rf-tools');
      tools.append(...shutter, btn('↑', 'rf-x', () => swap(-1), 'Move this row up'), btn('↓', 'rf-x', () => swap(1), 'Move this row down'), btn('×', 'rf-x', () => {
        if (r.opts.some(o => o.name) && !confirm(`Remove the row “${r.name}” and its boxes?`)) return;
        forget([r, ...r.opts]); m.rows.splice(i, 1); for (const c of m.combos) c.picks = c.picks.filter(p => p.row !== r);
        for (const s of m.steps) s.in = s.in.filter(x => !isSlot(x, r.name) && !r.opts.some(o => isSlot(x, o.name) && !boxOf(m.rows, x.text))); redraw();
      }, 'Remove this row'));
      const skip = el('label', 'rf-skip'), tick = el('input'); tick.type = 'checkbox'; tick.checked = !!r.optional; tick.addEventListener('change', () => { r.optional = tick.checked; row.classList.toggle('optional', tick.checked); changed(); }); skip.append(tick, 'Optional');
      if (r.method) lab.append(el('em', '', 'A way to make it, not an ingredient'));
      const all = r.method || r.rule === 'always' ? null : flagOf(r, `[data-row="${i}"] .rf-label`); if (all) { tools.append(all.b); if (r.flag != null) row.classList.add('flagged'); }
      lab.append(name, rule, ...(r.rule === 'always' ? [] : [skip]), ...(all ? all.line : []), tools);
      const amount = input(r.info, r.rule === 'always' ? 'how much, like ½ cup' : r.rule === 'share' ? 'the most this row can hold, like ⅓ cup' : 'amount for the whole row, if they all use the same', v => { r.info = v; }, null, 'rf-amount' + (r.rule === 'share' ? ' total' : ''));
      if (r.rule === 'always') { name.addEventListener('change', keepTyped); amount.addEventListener('change', keepTyped); }
      const more = changes(r, r, i, '.rf-whole'), whole = el('div', 'rf-whole'), top = el('div', 'rf-wline'); top.append(amount, more.add); whole.append(top, more.lines);
      if (r.rule === 'always') { const t = el('div', 'rf-tile always' + (r.flag != null ? ' flagged' : '')), flag = flagOf(r, `[data-row="${i}"]`); top.append(flag.b); whole.append(...flag.line); t.append(whole); tiles.append(t); row.append(lab, tiles); return row; }
      r.opts.forEach(o => tiles.append(tile(r, i, o)));
      tiles.append(btn('+ Add a box', 'rf-tile rf-add', () => { r.opts.push({ name: '', info: '', prep: '' }); redraw(`[data-row="${i}"] .rf-on`); }));
      const own = btn(r.own ? 'My own: ________  ×' : '+ “My own” blank', 'rf-tile rf-add' + (r.own ? ' has' : ''), () => { r.own = !r.own; redraw(); }, r.own ? 'Take away the blank' : 'Leave a blank to write in');
      if (!r.method) tiles.append(own); const right = el('div', 'rf-right'); if (r.rule === 'share') { const t = el('div', 'rf-total'); t.append(el('span', '', 'Altogether, up to'), whole); right.append(t, tiles); } else right.append(tiles, ...(r.method ? [] : [whole]));
      row.append(lab, right); return row;
    }

    /** Extras need a step to go into: the last one, unless told otherwise. */
    const placeExtras = c => { if (!c.extra.length || !m.steps.length || m.steps.some(x => x.in.some(y => isSlot(y, ANY)))) return false; m.steps[m.steps.length - 1].in.push({ text: `{${ANY}}` }); changed(); return true; };
    /** Five stars to tap. The one it has already takes the rating away. */
    function starsOf(c) {
      const box = el('div', 'rf-stars'), said = el('span', 'rf-said'); box.setAttribute('role', 'group');
      const all = [1, 2, 3, 4, 5].map(n => btn('', '', () => { c.rating = c.rating === n ? 0 : n; show(); changed(); }));
      const show = () => {
        box.setAttribute('aria-label', `Rating of ${c.name || 'this combination'}`); said.textContent = c.rating ? `${c.rating}/5` : 'Not rated';
        all.forEach((b, i) => { b.textContent = i < c.rating ? '★' : '☆'; b.setAttribute('aria-pressed', c.rating === i + 1); b.title = c.rating === i + 1 ? 'Take the rating away' : `${i + 1} out of 5`; b.setAttribute('aria-label', `${i + 1} out of 5`); });
      };
      show(); box.append(...all, said); return box;
    }

    // ----- the quick view: every combination with its stars, or one of them in a picker like the website's -----
    function drawQuick() {
      const s = el('section', 'rf-q');
      if (!combo) {
        const free = () => { let n = 'New combination', k = 1; while (m.combos.some(c => low(c.name) === low(n))) n = `New combination ${++k}`; return n; };
        const add = btn('+ New combination', 'btn btn-primary', () => { combo = { name: free(), rating: 0, picks: [], extra: [] }; m.combos.push(combo); part = 0; draw(); const n = host.querySelector('.rf-combo'); n.focus(); n.select(); });
        const list = el('ul', 'rf-qlist');
        m.combos.forEach((c, i) => {
          const li = el('li'), open = btn('', 'rf-qopen', () => { combo = c; part = 0; draw(); host.querySelector('.rf-qback').focus({ preventScroll: true }); host.scrollIntoView({ block: 'nearest' }); });
          open.append(el('b', '', c.name || 'No name yet'), el('span', '', [...m.rows.flatMap(r => r.opts.filter(o => c.picks.some(p => p.opt === o)).map(o => o.name)), ...c.extra].join(', ') || 'Nothing picked yet')); open.dataset.at = i;
          li.append(open, starsOf(c)); list.append(li);
        });
        s.append(add, m.combos.length ? list : el('p', 'hint', 'No combinations yet. Add the first one you want to try.')); return host.replaceChildren(s);
      }
      const c = combo, was = m.combos.indexOf(c), rows = m.rows.filter(r => r.rule !== 'always' && r.name.trim() && r.opts.some(o => o.name.trim()));
      const leave = () => { if (!c.picks.length && !c.extra.length && !c.rating) { m.combos.splice(was, 1); changed(); } combo = null; draw(); const f = host.querySelector(`[data-at="${was}"]`) || host.querySelector('button'); f.focus(); };
      const head = el('div', 'rf-card rf-now'), unnamed = el('p', 'hint', 'Give it a name, or it won’t be saved.'); unnamed.hidden = !!c.name.trim();
      const name = input(c.name, 'Name it, like Mint chip', v => { c.name = v; unnamed.hidden = !!v.trim(); }, /:/g, 'rf-combo');
      const other = input(c.extra.join(', '), 'Anything not in a box, like sprinkles', v => { c.extra = v.split(',').map(x => x.trim()).filter(Boolean); }, null, 'rf-other'); other.addEventListener('change', () => placeExtras(c));
      head.append(name, starsOf(c), unnamed, other); s.append(btn('← All combinations', 'linkish rf-qback', leave), head);
      if (rows.length) {
        part = Math.min(part, rows.length - 1); const r = rows[part], box = el('div', 'rf-pick'), menu = el('nav', 'rf-menu'), panel = el('div', 'rf-panel' + (r.optional ? ' optional' : '')), top = el('div', 'rf-ptop'), tiles = el('div', 'rf-tiles');
        const go = (k, sel) => { part = k; draw(); const f = host.querySelector(sel); if (f) f.focus({ preventScroll: true }); }; menu.setAttribute('aria-label', 'Parts of the recipe');
        rows.forEach((q, k) => {
          const on = c.picks.filter(p => p.row === q).map(p => p.opt.name).join(', '), b = btn('', on ? 'has' : '', () => go(k, '.rf-menu [aria-current]')); if (k === part) b.setAttribute('aria-current', 'true');
          b.append(el('b', '', q.name), el('span', '', on || (q.optional ? 'Optional' : LABEL[q.rule]))); menu.append(b);
        });
        const title = el('div'); title.append(el('b', '', r.name), el('span', '', [LABEL[r.rule] + (r.optional ? ', optional' : ''), r.info].filter(Boolean).join(' · ')));
        const back = btn('‹', 'rf-turn', () => go(part - 1, '.rf-turn:not(:disabled)'), 'Previous part'), next = btn('›', 'rf-turn rf-next', () => go(part + 1, part + 1 < rows.length - 1 ? '.rf-next' : '.rf-turn:not(:disabled)'), 'Next part'); back.disabled = !part; next.disabled = part === rows.length - 1;
        top.append(title, back, next); r.opts.filter(o => o.name.trim()).forEach(o => tiles.append(tile(r, m.rows.indexOf(r), o))); panel.append(top, tiles); box.append(menu, panel); s.append(box);
      }
      const foot = el('div', 'rf-foot'); foot.append(btn('Done', 'btn-mini', leave), btn('Delete this combination', 'linkish', () => { if (!confirm(`Delete “${c.name || 'this combination'}”?`)) return; m.combos.splice(m.combos.indexOf(c), 1); combo = null; redraw(); }));
      s.append(warn, tableAt, foot); host.replaceChildren(s); after();
      const on = s.querySelector('.rf-menu [aria-current]'), menu = on && on.parentElement; if (menu) menu.scrollLeft = on.offsetLeft - (menu.clientWidth - on.offsetWidth) / 2; // on a phone the menu is a strip
    }

    function drawChart() {
      const s = section('1', 'Your boxes', combo ? 'Tap the boxes that go in this combination. Skip a row to decide when you cook.' : 'Type straight into the chart. Press Enter to go to the amount, then to a new box. Boxes sort themselves from A to Z when you move on. Something to melt, toast or soak first? Press its ⚑ and you’ll be reminded at the steps. “If…” is only for exceptions, like less purée with custard. Nothing to choose in this recipe? Skip to the steps.');
      if (m.rows.some(r => r.opts.some(o => o.name.trim()))) {
        const bar = el('div', 'rf-pills'); bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', 'What you are editing');
        const pill = (text, on, fn, cls = '') => { const b = btn(text, 'rf-pill ' + cls, fn); b.setAttribute('aria-pressed', on); bar.append(b); };
        pill('Edit the boxes', !combo, () => { combo = null; draw(); });
        m.combos.forEach(c => pill(c.name || 'New combination', combo === c, () => { combo = c; draw(); }));
        pill('+ New combination', false, () => { combo = { name: '', rating: 0, picks: [], extra: [] }; m.combos.push(combo); redraw('.rf-combo'); }, 'new'); s.append(bar);
      }
      if (combo) {
        const c = combo, card = el('div', 'rf-card rf-now');
        const name = input(c.name, 'Name it, like Mint chip', v => { c.name = v; const p = s.querySelector('.rf-pill[aria-pressed=true]'); if (p) p.textContent = v || 'New combination'; }, /:/g, 'rf-combo');
        const other = input(c.extra.join(', '), 'Anything not in a box, like mint, chocolate chips', v => { c.extra = v.split(',').map(x => x.trim()).filter(Boolean); }, null, 'rf-other');
        other.addEventListener('change', () => { if (placeExtras(c)) settle(drawSteps); });
        const done = el('div', 'rf-foot');
        done.append(btn('Done', 'btn-mini', () => { combo = null; if (!c.name.trim() && !c.picks.length && !c.extra.length) m.combos.splice(m.combos.indexOf(c), 1); redraw(); }), btn('Delete this combination', 'linkish', () => { m.combos.splice(m.combos.indexOf(c), 1); combo = null; redraw(); }));
        card.append(name, starsOf(c), other, done); s.append(card);
      }
      if (!combo) { const l = el('label', 'rf-makes', 'Makes'); l.append(input(m.makes || '', '2 servings, 12 cookies…', v => { m.makes = v; }, null, 'rf-yield'), el('span', 'hint', 'Every amount stays in proportion by itself.')); s.append(l); }
      const all = m.rows.filter(r => r.name.trim());
      if (all.length > 1) { const shut = all.every(folded), b = el('div', 'rf-foldall'); b.append(btn(shut ? 'Open all' : 'Fold all', 'linkish', () => { for (const r of all) folds[shut ? 'delete' : 'add'](foldKey(r)); draw(); host.querySelector('.rf-foldall button').focus({ preventScroll: true }); })); s.append(b); }
      m.rows.forEach((r, i) => { if (!combo || r.name.trim()) s.append(rowOf(r, i)); });
      if (!combo) s.append(btn('+ Add a row', 'btn-mini', () => { m.rows.push({ name: '', rule: 'pick one', info: '', opts: [{ name: '', info: '', prep: '' }], own: false }); redraw('.rf-label .rf-name'); }));
      if (!combo) s.append(btn('+ Add a way to make it, like Swirl', 'btn-mini', () => { const r = wayRow(); folds.delete(foldKey(r)); r.opts.push({ name: '', info: '', prep: '' }); m.rows.push(r); redraw(`[data-row="${m.rows.length - 1}"] .rf-on`); }));
      if (!combo) s.append(weightsAt);
      return s;
    }

    // ----- 2. the steps, and the table they make -----
    function stepCard(s, i) {
      const card = el('div', 'rf-card'), head = el('div', 'rf-head'); card.dataset.step = i;
      const name = input(s.text, i ? 'Then what? Like bake 30 min' : 'What do you do first? Like mix', v => { s.text = v; }, null, 'rf-do');
      const place = el('select', 'rf-place'); place.setAttribute('aria-label', `Step ${i + 1}: move it to`); place.title = 'Move this step'; m.steps.forEach((x, k) => { const o = el('option', '', String(k + 1)); o.value = k; place.append(o); }); place.value = i;
      const shift = (to, sel) => { moveStep(m, s, to); redraw(); const card = host.querySelector(`[data-step="${m.steps.indexOf(s)}"]`), f = card && [...card.querySelectorAll(sel)].find(x => !x.disabled) || (card && card.querySelector('.rf-place')); if (f) { f.focus({ preventScroll: true }); card.scrollIntoView({ block: 'nearest' }); } };
      place.addEventListener('change', () => shift(+place.value, '.rf-place'));
      const up = btn('↑', 'rf-x rf-up', () => shift(i - 1, '.rf-up'), `Move step ${i + 1} earlier`), down = btn('↓', 'rf-x rf-down', () => shift(i + 1, '.rf-down'), `Move step ${i + 1} later`); up.disabled = !i; down.disabled = i === m.steps.length - 1;
      head.append(place, name, up, down, btn('×', 'rf-x', () => { // what went into it goes into the step that used it
        m.steps.splice(i, 1); for (const t of m.steps) t.in = t.in.flatMap(x => (x.step === s ? s.in : [x])); redraw();
      }, `Remove step ${i + 1}`));
      const chips = el('div', 'rf-chips'), own = whenLines(s, `step ${i + 1}`, `[data-step="${i}"] > .rf-whens`), ifs = [];
      s.in.forEach((x, k) => {
        const slot = x.text && x.text.match(/^\{(.+)\}$/);
        const c = btn(`${x.step ? 'Step ' + (m.steps.indexOf(x.step) + 1) : slot ? slot[1] : x.text}  ×`, 'rf-chip in' + (x.step ? ' from' : ''), () => { s.in.splice(k, 1); redraw(); }, 'Take this out'); if (x.step) return chips.append(c);
        const one = whenLines(x, slot ? slot[1] : x.text, `[data-step="${i}"] [data-in="${k}"]`), both = el('span', 'rf-chipif'); both.append(c, one.add); chips.append(both);
        if (x.when.length) { const l = el('div', 'rf-onlyif'); l.dataset.in = k; l.append(el('b', '', slot ? slot[1] : x.text), one.box); ifs.push(l); }
      });
      const more = el('div', 'rf-chips more'), offer = (text, val) => more.append(btn('+ ' + text, 'rf-chip', () => { s.in.push(val); redraw(); }));
      const used = n => m.steps.some(t => t.in.some(x => isSlot(x, n)));
      for (const r of m.rows) if (r.name.trim() && !r.method) {
        const at = m.steps.flatMap(t => t.in.filter(x => isSlot(x, r.name)).map(x => ({ t, when: !set(x.when).length && set(t.when).length ? t.when : null })));
        if (!at.length) offer(r.name, { text: `{${r.name}}` });
        else if (at.length === 1 && at[0].when && !reaches(s, at[0].t)) { // somewhere else the rest of the time
          offer(`${r.name} otherwise`, { text: `{${r.name}}`, when: flip(at[0].when) || [] });
        }
      }
      const some = m.rows.filter(r => r.name.trim() && r.rule !== 'always' && !r.method).map(r => [r, r.opts.filter(o => o.name.trim() && low(o.name) !== 'none' && boxOf(m.rows, `{${o.name}}`) && !s.in.some(x => isSlot(x, o.name)))]).filter(x => x[1].length);
      const moved = r => { const n = m.steps.indexOf(rowFrom(m, s, r).t) + 1; return flip(s.when) && !reaches(rowFrom(m, s, r).t, s) ? `here if this step happens, otherwise step ${n}` : `move it here from step ${n}`; };
      const inStep = n => m.steps.findIndex(t => t.in.some(x => isSlot(x, n))) + 1, wholes = m.rows.filter(r => r.name.trim() && !r.method && used(r.name) && !s.in.some(x => isSlot(x, r.name)));
      if (some.length || wholes.length) { // "toast" is for the nuts, not for every topping
        const one = el('select', 'rf-chip rf-one'); one.setAttribute('aria-label', `Put a category or one box in step ${i + 1}`); one.append(el('option', '', wholes.length ? '+ category or box…' : '+ just one box…'));
        if (wholes.length) { const g = el('optgroup'); g.label = 'Whole categories'; for (const r of wholes) { const x = el('option', '', `${r.flag != null ? '⚑ ' : ''}${r.name}, also in step ${inStep(r.name)}`); x.value = `box ${r.name}`; g.append(x); if (rowFrom(m, s, r)) { const y = el('option', '', `${r.name}, ${moved(r)}`); y.value = `row ${m.rows.indexOf(r)}`; g.append(y); } } one.append(g); }
        for (const [r, os] of some) { const g = el('optgroup'); g.label = r.name; for (const o of os) { const x = el('option', '', (o.flag != null ? '⚑ ' : '') + o.name + (used(o.name) ? `, also in step ${inStep(o.name)}` : '')); x.value = `box ${o.name}`; g.append(x); } one.append(g); }
        one.addEventListener('change', () => { const v = one.value.slice(4); if (one.value.startsWith('row ')) bringRow(m, s, m.rows[v]); else s.in.push({ text: `{${v}}` }); redraw(); }); more.append(one);
      }
      if (m.combos.some(c => c.extra.length) && !used(ANY)) offer('Extras from combinations', { text: `{${ANY}}` });
      const ends = loose(m.steps); for (const t of m.steps.slice(0, i)) if (ends.includes(t)) offer(`Step ${m.steps.indexOf(t) + 1}`, { step: t });
      const typed = el('input', 'rf-ing'), found = el('div', 'rf-found'), find = el('div', 'rf-find'); let hits = [], on = -1;
      typed.type = 'text'; typed.autocomplete = 'off'; typed.placeholder = 'search, or type an ingredient'; typed.value = half.get(s) || ''; typed.setAttribute('aria-label', `Search or type an ingredient for step ${i + 1}`);
      found.id = `rf-found-${i}`; found.setAttribute('role', 'listbox'); found.setAttribute('aria-label', 'What fits'); found.hidden = true;
      for (const [k, v] of [['role', 'combobox'], ['aria-autocomplete', 'list'], ['aria-controls', found.id], ['aria-expanded', 'false']]) typed.setAttribute(k, v);
      const shut = () => { found.hidden = true; typed.setAttribute('aria-expanded', 'false'); typed.removeAttribute('aria-activedescendant'); };
      const mark = n => { on = n; found.querySelectorAll('[role=option]').forEach((o, k) => { o.setAttribute('aria-selected', k === on); if (k === on) { typed.setAttribute('aria-activedescendant', o.id); o.scrollIntoView({ block: 'nearest' }); } }); };
      const take = h => {
        if (h.kind === 'typed') { if (!put()) return; } else if (h.kind === 'step') s.in.push({ step: h.step }); else if (h.move) bringRow(m, s, h.row); else s.in.push({ text: `{${h.name}}` });
        half.delete(s); redraw(`[data-step="${i}"] .rf-ing`);
      };
      const look = () => {
        const v = typed.value.replace(/[{}]/g, '').trim(), all = v ? search(m, s, v) : []; found.replaceChildren(); if (!all.length) { hits = []; return shut(); }
        hits = [...all.filter(h => h.can), { kind: 'typed', name: `Add “${v}” as typed` }];
        const show = (h, k) => {
          const o = el('div', 'rf-hit' + (h.kind === 'typed' ? ' typed' : '')), no = h.at && m.steps.indexOf(h.at) + 1;
          o.append(el('b', '', h.name), el('span', '', [h.kind === 'row' ? (h.row.rule === 'always' ? 'always in it' : 'whole category') : h.kind === 'box' ? h.row.name : h.kind === 'step' ? `step ${m.steps.indexOf(h.step) + 1}` : '', h.at === s ? 'already here' : h.move ? moved(h.row) : no ? `also in step ${no}` : ''].filter(Boolean).join(', ')));
          if (k == null) { o.classList.add('used'); return found.append(o); }
          o.id = `rf-hit-${i}-${k}`; o.setAttribute('role', 'option'); o.addEventListener('click', () => take(h)); found.append(o);
        };
        hits.forEach(show); all.filter(h => !h.can).forEach(h => show(h)); found.hidden = false; typed.setAttribute('aria-expanded', 'true'); mark(0);
      };
      found.addEventListener('mousedown', e => e.preventDefault()); // keeps you in the box while you press one
      typed.addEventListener('input', () => { half.set(s, typed.value); look(); }); typed.addEventListener('focus', look); typed.addEventListener('blur', shut);
      typed.addEventListener('keydown', e => {
        if (found.hidden) return; const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
        if (step) { e.preventDefault(); mark((on + step + hits.length) % hits.length); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); shut(); }
      });
      const put = () => { const v = typed.value.replace(/[{}]/g, '').trim(); if (!v || s.in.some(x => x.text && low(x.text) === low(v))) return false; s.in.push({ text: v }); return true; };
      enter(typed, () => { if (!found.hidden && hits[on]) return take(hits[on]); if (put()) { half.delete(s); redraw(`[data-step="${i}"] .rf-ing`); } });
      typed.addEventListener('change', () => { if (typed.isConnected && !hits.length && put()) { half.delete(s); typed.value = ''; changed(); settle(drawSteps); } });
      find.append(typed, found); more.append(find); card.append(head, own.box, own.add, el('small', 'hint', 'What goes in'), chips, ...ifs, more); return card;
    }

    /** The merging table, as the page draws it, with row names where the picks will go. */
    function paintTable() {
      // while you edit a combination, it is that one's table; otherwise everything, with when it happens
      const told = x => (set(x.when).length ? Amounts.tell(set(x.when)) : ''), on = x => !combo || happens(x.when, combo), many = t => m.steps.flatMap(s => s.in).filter(x => isSlot(x, t)).length > 1;
      const alone = o => m.steps.some(s => s.in.some(x => isSlot(x, o.name) && boxOf(m.rows, x.text) && on(x)));
      const conv = s => {
        const go = on(s), pass = l => l.map(x => (x.tag ? { ...x, passed: true } : x)), kids = s.in.flatMap(x => { const got = put1(x), tag = x.text && /^\{.+\}$/.test(x.text) && many(x.text.slice(1, -1)) && low(x.text); if (!tag || !got.length) return got; shared.add(tag); return got.map(g => ({ ...g, tag, name: g.text })); });
        function put1(x) {
          if (x.step) return conv(x.step);
          const slot = (x.text.match(/^\{(.+)\}$/) || [])[1]; if (!on(x) || (!go && (!slot || set(x.when).length || (many(slot) && m.steps.some(t => on(t) && t.in.some(y => isSlot(y, slot) && on(y))))))) return [];
          const box = combo && slot && boxOf(m.rows, x.text), row = combo && slot && m.rows.find(r => low(r.name) === low(slot)), picks = !combo || !slot ? [] : low(slot) === low(ANY) ? combo.extra : combo.picks.filter(p => (box ? p.opt === box.opt : p.row === row && low(p.opt.name) !== 'none' && !alone(p.opt))).map(p => p.opt.name);
          if (box && !picks.length) return [];
          if (combo && slot && !picks.length && (!row || row.rule !== 'always') && (!row || row.optional || row.rule !== 'pick one' || combo.picks.some(p => p.row === row))) return [];
          return picks.length ? picks.map(text => ({ text, in: [] })) : [{ text: slot || x.text, slot: !!slot, only: combo ? '' : told(x), in: [] }];
        }
        if (!go || (combo && s.in.length && !kids.length) || (combo && kids.length === 1 && s.in.length > 1 && !told(s) && Amounts.joins(s.text) && !s.in.every(x => boxOf(m.rows, x.text)))) return pass(kids);
        return [{ text: s.text || '…', only: combo ? '' : told(s), at: m.steps.indexOf(s), src: { no: m.steps.indexOf(s) + 1, holds: s.in.map(x => low(x.text || '')), many: s.in.length > 1, cond: set(s.when).length > 0 }, in: kids.length ? kids : [{ text: 'nothing yet', empty: true, in: [] }] }];
      };
      const shared = new Set(), tops = Amounts.flow(loose(m.steps).flatMap(conv), shared); tableAt.hidden = !tops.length; if (!tops.length) return tableAt.replaceChildren();
      const deep = n => (n.d = n.in.length ? 1 + Math.max(...n.in.map(deep)) : 0), count = n => (n.n = n.in.length ? n.in.reduce((t, c) => t + count(c), 0) : 1);
      const cols = Math.max(...tops.map(deep)); tops.forEach(count);
      const trs = [], put = (r, td, rs, cs) => { td.rowSpan = rs; td.colSpan = cs; (trs[r] = trs[r] || []).push(td); };
      const walk = (n, r, until) => {
        let y = r; for (const c of n.in) { walk(c, y, n.d); y += c.n; }
        const td = el('td', n.in.length ? 'do' : n.slot ? 'slot' : n.empty ? 'none' : '');
        if (n.in.length && quick) td.append(el('span', '', n.text)); // no steps to go to here
        else if (n.in.length) td.append(btn(`${n.at + 1}. ${n.text}`, '', () => { const f = host.querySelector(`[data-step="${n.at}"] .rf-do`); if (f) { f.focus(); f.scrollIntoView({ block: 'center' }); } }, `Go to step ${n.at + 1}`)); else td.textContent = n.text;
        if (n.only) { td.classList.add('only'); td.append(el('small', '', `only ${n.only}`)); }
        put(r, td, n.n, 1); if (until - n.d > 1) put(r, el('td', 'gap'), n.n, until - n.d - 1);
      };
      let y = 0; for (const t of tops) { walk(t, y, cols + 1); y += t.n; }
      const table = el('table'); for (const b of m.before.filter(x => x.trim())) { const td = el('td', 'pre', b); td.colSpan = cols + 1; table.insertRow().append(td); }
      trs.forEach(c => table.insertRow().append(...c)); tableAt.replaceChildren(table);
    }

    let stepsAt; const half = new WeakMap(); // what is typed in a step's search box but not added yet
    function drawSteps() {
      const s = section('2', 'Your steps', 'What you do, in order: move a step with ↑ ↓ or its number. Tap what goes in, and the merging table builds itself underneath. Put something in more than one step, like the liquid, and it’s passed along in that order; a step is skipped when nothing else in it is picked. “Only if…” is for a step you sometimes skip: your boxes in it move on to the next step. What you typed into it, or gave its own “only if…”, is left out.');
      s.append(remindAt); m.steps.forEach((x, i) => s.append(stepCard(x, i)));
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
      go.append(btn('Make my chart', 'btn btn-primary', () => { if (!ta.value.trim()) return ta.focus(); m = sorted(fromNotes(ta.value)); begun = true; redraw(); }),
        btn('Start with an empty chart', 'btn', () => { begun = true; m.rows.push({ name: '', rule: 'pick one', info: '', opts: [{ name: '', info: '', prep: '' }], own: false }); draw(); after(); host.querySelector('.rf-name').focus(); }),
        btn('Just steps, nothing to choose', 'btn', () => { begun = true; m.steps.push({ text: '', in: [] }); draw(); after(); host.querySelector('.rf-do').focus(); }));
      s.append(el('h4', '', 'Already have it written down?'), el('p', 'hint', 'Paste it here, from Google Docs or anywhere. Each heading with a list under it becomes a row of boxes.'), ta, go);
      return s;
    }

    function draw() {
      if (!begun) return host.replaceChildren(drawStart());
      tidy(lift(m)); if (quick) return drawQuick();
      const notes = section('3', 'Notes', 'Tips, storage, where the idea came from. Leave it empty if there is nothing to add.');
      const nt = el('textarea', 'rf-notes'); nt.rows = 4; nt.value = m.notes; nt.setAttribute('aria-label', 'Notes'); nt.addEventListener('input', () => { m.notes = nt.value; changed(); });
      notes.append(nt); host.replaceChildren(drawChart(), drawSteps(), notes); after();
    }
    draw();
  };
})(this);
