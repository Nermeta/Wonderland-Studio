/**
 * Kitchen amounts: reads "1½ cups" or "2 tbsp + 1 tsp", converts, and shares a total between ingredients.
 * Used by recipe.js. Wonderland Studio keeps an identical copy (public/amounts.js); change both.
 *
 * Volume and weight only convert into each other for an ingredient that says how, like "1 cup = 110 g".
 */
(function (root) {
  const FRAC = { '¼': 1 / 4, '½': 1 / 2, '¾': 3 / 4, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 1 / 8, '⅜': 3 / 8, '⅝': 5 / 8, '⅞': 7 / 8 };
  const ML = 1 / 4.92892159375, OZ = 28.349523125; // teaspoons in a millilitre, grams in an ounce
  // [names, kind, how it is shown, size]: volume counts in teaspoons, weight in grams
  const UNITS = [
    ['fl\\.? ?oz|fluid ounces?', 'volume', 'us', 6], ['cups?|c', 'volume', 'us', 48], ['tablespoons?|tbsps?|tbs', 'volume', 'us', 3], ['teaspoons?|tsps?', 'volume', 'us', 1],
    ['pints?', 'volume', 'us', 96], ['quarts?', 'volume', 'us', 192], ['millilit(?:er|re)s?|ml', 'volume', 'ml', ML], ['lit(?:er|re)s?|l', 'volume', 'ml', 1000 * ML],
    ['grams?|g', 'weight', 'g', 1], ['kilograms?|kgs?', 'weight', 'g', 1000], ['ounces?|oz', 'weight', 'oz', OZ], ['pounds?|lbs?', 'weight', 'oz', 16 * OZ]
  ];
  const COUNTS = 'servings?|scoops?|handfuls?|pieces?|slices?|parts?';
  const NUM = '(?:\\d+\\s+\\d+/\\d+|\\d+/\\d+|\\d+(?:\\.\\d+)?\\s*[¼½¾⅓⅔⅛⅜⅝⅞]?|[¼½¾⅓⅔⅛⅜⅝⅞])';
  const NAMES = UNITS.map(u => u[0]).join('|') + '|' + COUNTS;
  const ONE = `${NUM}\\s*(?:${NAMES})(?![a-z])\\.?`, SUM = `${ONE}(?:\\s*\\+\\s*${ONE})*`;

  const number = t => t.trim().split(/\s+/).reduce((sum, part) => {
    const f = part.match(/^(\d+)\/(\d+)$/); if (f) return sum + (+f[2] ? f[1] / f[2] : 0);
    const last = FRAC[part.slice(-1)]; return sum + (last ? last + (parseFloat(part) || 0) : parseFloat(part) || 0);
  }, 0);
  const unit = name => {
    const u = UNITS.find(x => new RegExp(`^(?:${x[0]})$`, 'i').test(name)); if (u) return { kind: u[1], show: u[2], size: u[3] };
    return { kind: 'count', show: 'count', size: 1, word: name.toLowerCase().replace(/s$/, '') };
  };

  /** "2 tbsp + 1 tsp" → { kind, show, value, word }, or null. `bare` is the unit for a number on its own. */
  function read(text, bare) {
    const t = String(text || '').trim().replace(/\.$/, '');
    if (bare && new RegExp(`^${NUM}$`).test(t)) { const u = unit(bare); return { ...u, value: number(t) * u.size }; }
    if (!new RegExp(`^${SUM}$`, 'i').test(t)) return null;
    let out = null;
    for (const part of t.split('+')) {
      const m = part.trim().match(new RegExp(`^(${NUM})\\s*(.+?)\\.?$`)), u = unit(m[2]);
      if (out && out.kind !== u.kind) return null;
      out = { ...u, ...out, value: (out ? out.value : 0) + number(m[1]) * u.size };
    }
    return out;
  }

  /** A row's total: "⅓ cup", or "¼ to ⅓ cup", where the larger one is the most it can hold. */
  function limit(text) {
    const t = String(text || '').replace(/^\s*(?:up to|at most|max(?:imum)?)\s+/i, '').trim();
    const range = t.match(new RegExp(`^(${NUM})\\s*(${NAMES})?\\.?\\s*(?:to|-|–)\\s*(${ONE})`, 'i'));
    const hit = range ? range[3] : (t.match(new RegExp(`^${SUM}`, 'i')) || [])[0], most = read(hit);
    if (!most || !(most.value > 0)) return null;
    const low = range && read(`${range[1]} ${range[2] || range[3].replace(new RegExp(`^${NUM}\\s*`), '')}`);
    return { ...most, least: low && low.kind === most.kind && low.value < most.value ? low.value : 0 };
  }

  /** "2 tbsp shredded carrots" → ["2 tbsp", "shredded carrots"], or null. */
  const lead = text => { const m = String(text).trim().match(new RegExp(`^(${SUM})\\s+(?:of\\s+)?(\\S.*)$`, 'i')); return m && [m[1].trim(), m[2].trim()]; };

  const near = n => { // 1.5 → "1½"
    const w = Math.floor(n + 1e-6), f = n - w; if (f < 0.02) return String(w);
    const [sign, v] = Object.entries(FRAC).sort((a, b) => Math.abs(a[1] - f) - Math.abs(b[1] - f))[0];
    return Math.abs(v - f) < 0.03 ? (w || '') + sign : f > 0.97 ? String(w + 1) : n.toFixed(2).replace(/0$/, '');
  };
  /** An amount in words you can measure: teaspoons become "¼ cup + 2 tsp". */
  function write(value, show, word) {
    if (show === 'count') return `${near(value)} ${word}${value > 1.01 ? 's' : ''}`;
    if (show === 'ml' || show === 'g') { const n = show === 'ml' ? value / ML : value; return `${n < 10 ? +n.toFixed(1) : Math.round(n)} ${show}`; }
    if (show === 'oz') return `${near(Math.round(value / OZ * 8) / 8)} oz`;
    let left = Math.round(value * 4) / 4; const out = [];
    const cups = Math.floor(left / 48), over = left - cups * 48;
    const pieces = x => (over - x >= 3 ? 1 : 0) + ((over - x) % 3 ? 1 : 0); // the cup measure that leaves the least to spoon
    const part = [36, 32, 24, 16, 12].filter(x => over >= x && over - x < 12).sort((a, b) => pieces(a) - pieces(b) || b - a)[0] || 0;
    if (cups || part) { out.push(`${near(cups + part / 48)} cup${cups * 48 + part > 48 ? 's' : ''}`); left -= cups * 48 + part; }
    const spoons = Math.floor(left / 3); if (spoons) { out.push(`${spoons} tbsp`); left -= spoons * 3; }
    if (left || !out.length) out.push(`${near(left)} tsp`);
    return out.join(' + ');
  }

  /**
   * How one ingredient converts inside a row: what one unit of each kind is worth in the row's own unit.
   * "1 cup = 110 g" links its volume and weight. In a row that counts servings, its amount is one serving.
   */
  function links(info, total) {
    const worth = { [total.kind]: 1 }, sides = String(info || '').split('=').map(s => read(s)).filter(Boolean);
    if (total.kind === 'count' && sides[0] && sides[0].kind !== 'count' && sides[0].value) worth[sides[0].kind] = 1 / sides[0].value;
    if (sides.length > 1 && sides[0].value && sides[1].value) for (const [a, b] of [sides, [sides[1], sides[0]]]) if (worth[a.kind] && !worth[b.kind]) worth[b.kind] = worth[a.kind] * a.value / b.value;
    return worth;
  }
  /** Ways this ingredient's amount can be shown, the row's own first. */
  const shows = (worth, total) => [total.show, ...Object.entries({ us: 'volume', ml: 'volume', g: 'weight', oz: 'weight' }).filter(([s, kind]) => worth[kind] && s !== total.show).map(([s]) => s)];
  const KIND = { us: 'volume', ml: 'volume', g: 'weight', oz: 'weight', count: 'count' };

  /** The smallest change worth measuring, in the row's own unit. */
  function step(total) {
    if (total.show === 'count') return 1 / 4;
    if (total.show === 'us') return total.value >= 12 ? 1 : 1 / 4;
    if (total.show === 'oz') return OZ / 4;
    const one = total.show === 'ml' ? ML : 1; return total.value / one >= 50 ? 5 * one : one;
  }

  /**
   * Shares a total. `set` has a number for each ingredient you decided and null for the rest, which split what is left.
   * `caps` is the most each one can be, if it has a most.
   */
  function share(total, set, caps = []) {
    const by = step(total), cap = i => caps[i] ?? Infinity; let left = total.value;
    const out = set.map((x, i) => { if (x == null) return null; const v = Math.max(0, Math.min(x, left, cap(i))); left -= v; return v; });
    for (;;) {
      const open = out.flatMap((x, i) => (x == null ? [i] : [])); if (!open.length) return out;
      const tight = open.filter(i => cap(i) <= left / open.length + 1e-9); // these take their most, the rest split again
      if (tight.length) { for (const i of tight) { out[i] = Math.min(cap(i), left); left -= out[i]; } continue; }
      if (open.length === 1) { out[open[0]] = left; return out; }
      const each = Math.floor(left / open.length / by + 1e-6) * by; let spare = Math.floor((left - each * open.length) / by + 1e-6);
      for (const i of open) { const more = spare > 0 && each + by <= cap(i) + 1e-9; out[i] = each + (more ? by : 0); if (more) spare--; left -= out[i]; }
      const roomy = open.find(i => out[i] + left <= cap(i) + 1e-9); if (left > 1e-9 && roomy != null) out[roomy] += left; // less than one step is left
      return out;
    }
  }

  /**
   * Pulls the changes out of an amount:
   *   "1 cup (custard: ½)"                → use ½ cup instead when custard is picked
   *   "1 cup (per 1 tbsp carrots: -1 tsp)" → a ratio: 1 tsp less for every tablespoon of carrots in use
   *   "1 cup = 96 g (max 2 tbsp)"          → in a row with a limit, the most this one can be
   */
  function whens(text) {
    const ifs = []; let max = '';
    const info = String(text || '').replace(/\s*\(max ([^():]+)\)/i, (all, m) => { max = m.trim(); return ''; }).replace(/\s*\(([^():]+):\s*([^():]+)\)/g, (all, name, amt) => {
      const p = name.trim().match(new RegExp(`^per\\s+(${SUM}|${NUM})\\s+(?:of\\s+)?(\\S.*)$`, 'i')), sign = amt.trim().match(/^([+−-]?)\s*(.*)$/);
      ifs.push(p ? { name: p[2].trim(), per: p[1].trim(), less: !!sign[1] && sign[1] !== '+', amt: sign[2].trim() } : { name: name.trim(), amt: amt.trim().replace(/^max\s+/i, '') }); return '';
    });
    return { info: info.trim(), ifs, max };
  }
  const SPAN = `${NUM}(?:\\s*(?:${NAMES})(?![a-z])\\.?)?`, SPANS = `(?:(?:up to|at most)\\s+)?${SPAN}(?:\\s*(?:to|-|–|\\+)\\s*${SPAN})*`;
  /** Puts one amount in place of another: ("1 cup, packed", "½") → "½ cup, packed". */
  function swap(base, alt) {
    const was = String(base || '').match(new RegExp(`^${SPANS}`, 'i')), to = String(alt || '').trim();
    if (!was || !new RegExp(`^${SPANS}$`, 'i').test(to)) return to;
    let rest = base.slice(was[0].length).trim(), unit = '';
    if (!new RegExp(`(?:${NAMES})\\.?$`, 'i').test(to)) { // only a number: keep the unit it had
      unit = (was[0].match(new RegExp(`(?:${NAMES})(?![a-z])`, 'gi')) || []).pop() || '';
      const many = number(to.match(new RegExp(`${NUM}$`))[0]) > 1;
      if (new RegExp(`^(?:cup|pint|quart|${COUNTS})s?$`, 'i').test(unit)) unit = unit.replace(/s$/i, '') + (many ? 's' : '');
    }
    return `${to}${unit ? ' ' + unit : ''}${rest ? (/^[,;.)]/.test(rest) ? '' : ' ') + rest : ''}`;
  }
  const skipped = amt => /^(?:0|none|skip|leave (?:it )?out)$/i.test(String(amt).trim());

  /** The amount a text starts with: "1½ cups, packed", or a plain count like "4 yolks" (kind "each"). Not a range. */
  function first(text) {
    const t = String(text || '').trim(), m = t.match(new RegExp(`^${SUM}`, 'i')) || t.match(new RegExp(`^${NUM}`)); if (!m) return null;
    const rest = t.slice(m[0].length); if (new RegExp(`^\\s*(?:to|-|–)\\s*${NUM}`).test(rest)) return null;
    return { ...(read(m[0]) || { kind: 'each', show: 'each', size: 1, word: '', value: number(m[0]) }), rest: rest.trim() };
  }
  const say = (value, show, word) => (show === 'each' ? near(value) : show === 'us' && value > 0.01 && value < 0.12 ? 'a pinch' : show === 'us' && value > 0.1 && value < 0.2 ? '⅛ tsp' : write(value, show, word));
  /** Everything an amount says about itself: "1 cup = 96 g" holds 48 tsp and 96 g. */
  function holds(text) {
    const map = {}; for (const side of String(text || '').split('=')) { const a = first(side); if (a && !(a.kind in map)) map[a.kind] = a.value; }
    return map;
  }

  /** What ratios add to an amount, in its own unit. Each is { per, amt, less, has }, `has` being what the other ingredient holds. Null if one can't be worked out. */
  function shift(kind, map, text, ratios) {
    let sum = 0;
    for (const q of ratios) {
      const per = first(q.per), amt = first(text ? swap(text, q.amt) : q.amt); if (!per || !amt || !(per.value > 0) || !(per.kind in q.has)) return null;
      let v = amt.value; if (amt.kind !== kind) { if (!map[kind] || !map[amt.kind]) return null; v *= map[kind] / map[amt.kind]; }
      sum += (q.less ? -1 : 1) * v * q.has[per.kind] / per.value;
    }
    return sum;
  }
  /** An amount after its ratios: { text, map }, or null if it can't be worked out. No amount of its own means it is all ratio. */
  function vary(text, ratios) {
    const own = first(text); if (text && !own) return null;
    const a = own || { ...first(ratios[0].amt), value: 0, rest: (first(ratios[0].amt) || {}).rest }, map = own ? holds(text) : { [a.kind]: 1 }; if (!a.kind) return null;
    const by = shift(a.kind, map, text, ratios); if (by == null) return null;
    const value = Math.max(0, a.value + by), rest = (a.rest || '').replace(/^=\s*[^,;(]*/, '').trim(), out = {};
    for (const k in map) out[k] = own && a.value ? map[k] * value / a.value : k === a.kind ? value : 0;
    return { text: say(value, a.show, a.word) + (rest ? (/^[,;.)]/.test(rest) ? '' : ' ') + rest : ''), map: out, none: value < 0.01 };
  }

  const NOT_FOOD = '(?!\\s*-?\\s*(?:min|hour|hr|sec|day|week|degree|deg|°|%|inch|in\\b|cm|mm|x\\b|time|"|”))';
  /** Every amount in a text, for more or fewer servings: "4 yolks + 1 cup milk" doubled is "8 yolks + 2 cups milk". Times and sizes stay. */
  function scale(text, by) {
    if (Math.abs(by - 1) < 1e-6) return text;
    const range = `(${NUM})(\\s*(?:to|-|–)\\s*)(${NUM})(\\s*(?:${NAMES})(?![a-z]))?`, held = `(${SUM})`, bare = `(^\\s*|\\+\\s*)(${NUM})(?![\\d/])${NOT_FOOD}`;
    return String(text || '').split(/(\([^)]*\))/).map((t, k) => {
      if (k % 2) return t;
      const done = [], keep = x => `\u0001${done.push(x) - 1}\u0002`;
      const gap = m => (/\s$/.test(m) ? ' ' : '');
      t = t.replace(new RegExp(`(^|[^\\d.])${range}${NOT_FOOD}`, 'gi'), (m, pre, a, mid, b, u) => pre + keep(near(number(a) * by) + mid + near(number(b) * by) + (u ? unitFor(u.trim(), number(b) * by, true) : gap(m))));
      t = t.replace(new RegExp(held, 'gi'), m => keep(grown(m, by)));
      t = t.replace(new RegExp(bare, 'g'), (m, pre, n) => pre + keep(near(number(n) * by) + gap(m)));
      return t.replace(/\u0001(\d+)\u0002/g, (m, i) => done[i]);
    }).join('');
  }
  const unitFor = (u, n, space) => (space ? ' ' : '') + (new RegExp(`^(?:cup|pint|quart|${COUNTS})s?$`, 'i').test(u) ? u.replace(/s$/i, '') + (n > 1.01 ? 's' : '') : u);
  /** One amount made bigger or smaller, in the unit it was written in if that still measures well. */
  function grown(text, by) {
    const a = read(text), m = text.trim().match(new RegExp(`^(${NUM})\\s*(${NAMES})\\.?$`, 'i')), n = m && number(m[1]) * by;
    if (!a) return text;
    const whole = n && Math.abs(n - Math.round(n)) < 0.01, part = n && Object.values(FRAC).some(f => Math.abs(n % 1 - f) < 0.012);
    if (m && a.show === 'us' && (whole || part) && !(unit(m[2]).size <= 3 && a.value * by >= 12 - 1e-6)) return near(n) + unitFor(m[2], n, true);
    return say(a.value * by, a.show, a.word);
  }

  const api = { whens, first, holds, shift, vary, scale, say, swap, skipped, read, limit, lead, write, links, shows, step, share, KIND };
  if (typeof module !== 'undefined') module.exports = api; else root.Amounts = api;
})(this);
