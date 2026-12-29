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
    const cups = Math.floor(left / 48), part = [36, 32, 24, 16, 12].find(x => left - cups * 48 >= x) || 0;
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

  /** Shares a total. `set` has a number for each ingredient you decided and null for the rest, which split what is left. */
  function share(total, set) {
    const by = step(total), open = set.filter(x => x == null).length;
    let left = total.value; const out = set.map(x => { if (x == null) return null; const v = Math.max(0, Math.min(x, left)); left -= v; return v; });
    if (!open) return out;
    if (open === 1) return out.map(x => (x == null ? left : x));
    const each = Math.floor(left / open / by + 1e-6) * by; let spare = Math.floor((left - each * open) / by + 1e-6);
    return out.map(x => (x == null ? each + (spare-- > 0 ? by : 0) : x));
  }

  /** "1 cup (custard: ½)" → { info: "1 cup", ifs: [{ name: "custard", amt: "½" }] }: another amount for when custard is picked. */
  function whens(text) {
    const ifs = [], info = String(text || '').replace(/\s*\(([^():]+):\s*([^():]+)\)/g, (all, name, amt) => { ifs.push({ name: name.trim(), amt: amt.trim() }); return ''; });
    return { info: info.trim(), ifs };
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

  const api = { whens, swap, skipped, read, limit, lead, write, links, shows, step, share, KIND };
  if (typeof module !== 'undefined') module.exports = api; else root.Amounts = api;
})(this);
