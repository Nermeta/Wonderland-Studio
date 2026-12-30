/**
 * Kitchen amounts: reads "1½ cups" or "2 tbsp + 1 tsp", converts, and shares a total between ingredients.
 * Used by recipe.js. Wonderland Studio keeps an identical copy (public/amounts.js); change both.
 *
 * Volume and weight only convert into each other for an ingredient whose weight is known: from its own box
 * ("1 cup = 110 g"), from your list (_data/conversions.json, edited in the Studio's Settings), or from STANDARD below.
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
  let own = { weights: new Map(), units: [] }; // yours: weights by name in grams a cup, units as UNITS plus their name
  let NAMES, ONE, SUM, SPAN, SPANS, COUNTED; // patterns that know every unit, yours included
  const patterns = () => {
    NAMES = [...own.units, ...UNITS].map(u => u[0]).join('|') + '|' + COUNTS;
    ONE = `${NUM}\\s*(?:${NAMES})(?![a-z])\\.?`; SUM = `${ONE}(?:\\s*\\+\\s*${ONE})*`;
    SPAN = `${NUM}(?:\\s*(?:${NAMES})(?![a-z])\\.?)?`; SPANS = `(?:(?:up to|at most)\\s+)?${SPAN}(?:\\s*(?:to|-|–|\\+)\\s*${SPAN})*`;
    COUNTED = new RegExp(`^(?:cups?|pints?|quarts?|${COUNTS}${own.units.map(u => '|' + u[0]).join('')})$`, 'i');
  };
  patterns();
  const mine = name => own.units.find(x => new RegExp(`^(?:${x[0]})$`, 'i').test(name));
  const plural = (word, n) => { if (!COUNTED.test(word)) return word; const u = mine(word), one = u ? u[4] : word.replace(/s$/i, ''); return n > 1.01 ? one + (/(?:ch|sh|x|s)$/.test(one) ? 'es' : 's') : one; };

  const number = t => t.trim().split(/\s+/).reduce((sum, part) => {
    const f = part.match(/^(\d+)\/(\d+)$/); if (f) return sum + (+f[2] ? f[1] / f[2] : 0);
    const last = FRAC[part.slice(-1)]; return sum + (last ? last + (parseFloat(part) || 0) : parseFloat(part) || 0);
  }, 0);
  const unit = name => {
    const u = mine(name) || UNITS.find(x => new RegExp(`^(?:${x[0]})$`, 'i').test(name)); if (u) return { kind: u[1], show: u[2], size: u[3] };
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
  function links(info, total, name) {
    const worth = { [total.kind]: 1 }, sides = String(info || '').split('=').map(s => read(s)).filter(Boolean);
    if (total.kind === 'count' && sides[0] && sides[0].kind !== 'count' && sides[0].value) worth[sides[0].kind] = 1 / sides[0].value;
    if (sides.length > 1 && sides[0].value && sides[1].value) for (const [a, b] of [sides, [sides[1], sides[0]]]) if (worth[a.kind] && !worth[b.kind]) worth[b.kind] = worth[a.kind] * a.value / b.value;
    const g = weightOf(name); // 1 g is 48 / g teaspoons
    if (g && worth.volume && !worth.weight) worth.weight = worth.volume * 48 / g; else if (g && worth.weight && !worth.volume) worth.volume = worth.weight * g / 48;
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
  /** Puts one amount in place of another: ("1 cup, packed", "½") → "½ cup, packed". */
  function swap(base, alt) {
    const was = String(base || '').match(new RegExp(`^${SPANS}`, 'i')), to = String(alt || '').trim();
    if (!was || !new RegExp(`^${SPANS}$`, 'i').test(to)) return to;
    let rest = base.slice(was[0].length).trim(), unit = '';
    if (!new RegExp(`(?:${NAMES})\\.?$`, 'i').test(to)) { // only a number: keep the unit it had
      unit = (was[0].match(new RegExp(`(?:${NAMES})(?![a-z])`, 'gi')) || []).pop() || '';
      const many = number(to.match(new RegExp(`${NUM}$`))[0]) > 1;
      unit = plural(unit, many ? 2 : 1);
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
  /** Everything an amount says about itself: "1 cup = 96 g" holds 48 tsp and 96 g, and so does "1 cup" of something with a known weight. */
  function holds(text, name) {
    const map = {}; for (const side of String(text || '').split('=')) { const a = first(side); if (a && !(a.kind in map)) map[a.kind] = a.value; }
    return known(map, name);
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
  function vary(text, ratios, name) {
    const own = first(text); if (text && !own) return null;
    const a = own || { ...first(ratios[0].amt), value: 0, rest: (first(ratios[0].amt) || {}).rest }, map = own ? holds(text, name) : known({ [a.kind]: 1 }, name); if (!a.kind) return null;
    const by = shift(a.kind, map, text, ratios); if (by == null) return null;
    const value = Math.max(0, a.value + by), rest = (a.rest || '').replace(/^=\s*[^,;(]*/, '').trim(), out = {};
    for (const k in map) out[k] = own ? (a.value ? map[k] * value / a.value : k === a.kind ? value : 0) : map[k] * value;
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
  const unitFor = (u, n, space) => (space ? ' ' : '') + plural(u, n);
  /** One amount made bigger or smaller, in the unit it was written in if that still measures well. */
  function grown(text, by) {
    const a = read(text), m = text.trim().match(new RegExp(`^(${NUM})\\s*(${NAMES})\\.?$`, 'i')), n = m && number(m[1]) * by;
    if (!a) return text;
    const whole = n && Math.abs(n - Math.round(n)) < 0.01, part = n && Object.values(FRAC).some(f => Math.abs(n % 1 - f) < 0.012);
    if (m && (a.show === 'us' || mine(m[2])) && (whole || part) && !(!mine(m[2]) && unit(m[2]).size <= 3 && a.value * by >= 12 - 1e-6)) return near(n) + unitFor(m[2], n, true);
    return say(a.value * by, a.show, a.word);
  }

  // Grams in a US cup: "grams:name,other name". Measured by the USDA (FoodData Central, public domain), collected by
  // github.com/KaladinX/cooking-density (MIT). A kind of flour or a fuller cup can differ, which is what your own list is for.
  const STANDARD = "125:all purpose flour,all-purpose flour,ap flour,plain flour,white flour,flour,wheat flour,plain white flour" +
    "|125:self rising flour,self-rising flour,self raising flour,self-raising flour|137:bread flour,strong flour,strong white flour,strong bread flour|137:cake flour,soft flour" +
    "|120:whole wheat flour,wholemeal flour,whole-grain flour,wholewheat flour,whole grain wheat flour,wholemeal plain flour|102:rye flour,medium rye flour" +
    "|158:rice flour,white rice flour|104:oat flour|95:almond flour,almond meal,ground almonds|128:cornstarch,corn starch,cornflour,maize starch" +
    "|157:cornmeal,yellow cornmeal,corn meal,degermed cornmeal|200:granulated sugar,sugar,white sugar,table sugar,white granulated sugar,cane sugar,regular sugar" +
    "|220:brown sugar,light brown sugar,dark brown sugar,soft brown sugar,packed brown sugar|120:powdered sugar,confectioners sugar,confectioners' sugar,icing sugar,10x sugar" +
    "|202:turbinado sugar,raw sugar,sugar in the raw,demerara sugar|339:honey,runny honey,liquid honey|315:maple syrup,pure maple syrup" +
    "|341:light corn syrup,corn syrup,white corn syrup|337:molasses,blackstrap molasses|227:butter,salted butter|205:vegetable shortening,shortening,white vegetable fat,crisco" +
    "|216:olive oil,extra virgin olive oil,extra-virgin olive oil,evoo,virgin olive oil|218:vegetable oil,cooking oil,refined soybean oil|218:canola oil,rapeseed oil" +
    "|218:coconut oil|216:peanut oil,groundnut oil|218:sesame oil|244:whole milk,milk,full-fat milk,full fat milk,full cream milk,homogenised milk,homogenized milk,3.25% milk" +
    "|245:skim milk,skimmed milk,nonfat milk,non-fat milk,fat-free milk,fat free milk|245:buttermilk,cultured buttermilk,lowfat buttermilk|252:evaporated milk" +
    "|306:sweetened condensed milk,condensed milk|120:nonfat dry milk,skim milk powder,powdered milk,milk powder,dry milk powder,nonfat milk powder" +
    "|238:heavy cream,heavy whipping cream,36% cream|240:light cream,coffee cream,table cream|230:sour cream,soured cream" +
    "|245:plain yogurt,yogurt,yoghurt,natural yogurt,plain yoghurt,whole milk yogurt|232:cream cheese|210:cottage cheese,creamed cottage cheese|246:ricotta cheese,ricotta" +
    "|113:cheddar cheese,cheddar,shredded cheddar,grated cheddar|113:mozzarella cheese,mozzarella,shredded mozzarella" +
    "|100:parmesan cheese,parmesan,grated parmesan,parmigiano reggiano (grated)|150:feta cheese,feta,crumbled feta|240:almond milk,almond drink,vanilla almond milk" +
    "|243:soy milk,soymilk,soya milk,soy drink,soya drink|226:coconut milk,canned coconut milk|240:coconut cream" +
    "|81:rolled oats,oats,old-fashioned oats,old fashioned oats,quick oats,porridge oats|156:steel cut oats,steel-cut oats,irish oats,pinhead oats,pinhead oatmeal" +
    "|185:white rice,rice,long-grain rice,long grain white rice,long grain rice,uncooked rice,raw rice|185:brown rice,long-grain brown rice|158:cooked white rice,cooked rice" +
    "|86:cocoa powder,unsweetened cocoa powder,cocoa,natural cocoa powder,cocoa (unsweetened)" +
    "|182:semisweet chocolate chips,semi-sweet chocolate chips,chocolate chips,dark chocolate chips,chocolate chunks|170:white chocolate chips" +
    "|173:mini chocolate chips,mini semisweet chocolate chips|93:shredded coconut,sweetened shredded coconut,flaked coconut" +
    "|258:smooth peanut butter,peanut butter,creamy peanut butter|143:whole almonds,almonds|92:sliced almonds,flaked almonds|117:chopped walnuts,walnuts,english walnuts" +
    "|109:chopped pecans,pecans|129:pumpkin seeds,pepitas|168:whole flaxseed,flaxseed,flax seeds,linseed,whole linseed|112:ground flaxseed,flaxseed meal,ground flax,linseed meal" +
    "|145:raisins,dark raisins,sultanas|160:dried cranberries,craisins|148:blueberries,fresh blueberries|123:raspberries,fresh raspberries|144:blackberries,fresh blackberries" +
    "|100:cranberries,fresh cranberries,whole cranberries,raw cranberries|166:sliced strawberries,strawberries|225:mashed bananas|244:unsweetened applesauce,applesauce" +
    "|248:apple juice|245:canned pumpkin,pumpkin purée|128:chopped carrots,diced carrots,carrots|110:grated carrot,shredded carrots" +
    "|124:zucchini,courgette,diced zucchini,chopped courgette,diced courgette|30:fresh spinach,spinach,baby spinach" +
    "|145:green peas,peas,fresh peas,fresh green peas,garden peas,shelled peas,english peas,petits pois|134:frozen peas,frozen green peas,frozen petits pois" +
    "|133:sweet potato,sweet potatoes,cubed sweet potato,diced sweet potato,raw sweet potato|328:mashed sweet potato,sweet potato purée,mashed sweet potatoes,sweet potato mash" +
    "|152:chickpeas,garbanzo beans,garbanzos,canned chickpeas,cooked chickpeas,tinned chickpeas,chick peas,canned garbanzo beans|292:table salt,salt,fine salt,iodized salt" +
    "|221:baking powder,double-acting baking powder|221:baking soda,bicarbonate of soda,bicarb soda,bicarb,sodium bicarbonate,bicarbonate soda" +
    "|192:active dry yeast,dry yeast,baker's yeast,bakers yeast,yeast|208:vanilla extract,vanilla,pure vanilla extract|125:ground cinnamon,cinnamon|168:chia seeds,chia";
  const key = name => String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\(.*?\)/g, ' ').replace(/\b(?:fresh|organic|unsalted|salted|softened|melted|cold|warm)\b/g, ' ').trim().split(/[\s-]+/).map(w => w.replace(/ies$/, 'y').replace(/([^s])s$/, '$1')).join(' ');
  const weights = STANDARD.split('|').map(x => { const [g, names] = x.split(':'); return { grams: +g, names: names.split(',') }; });
  const standard = new Map(weights.flatMap(w => w.names.map(n => [key(n), w.grams])));
  /** Grams in a cup of this ingredient, yours first, or null. Only for a name it knows: "almond butter" is not butter. */
  const weightOf = name => (name ? own.weights.get(key(name)) || standard.get(key(name)) || null : null);
  const known = (map, name) => {
    const g = weightOf(name); if (g && map.volume != null && map.weight == null) map.weight = map.volume * g / 48; else if (g && map.weight != null && map.volume == null) map.volume = map.weight * 48 / g; return map;
  };

  /** Checks your own conversions: { weights: { Flour: "1 cup = 120 g" }, units: { stick: "8 tbsp" } }. Returns what is wrong, in plain words. */
  function problems(list) {
    const out = [], before = own, seen = new Set(), once = (k, name) => { if (seen.has(k)) out.push(`${name} is in the list twice.`); seen.add(k); };
    own = { weights: new Map(), units: [] }; patterns(); // judged by the standard units alone
    for (const [name, is] of Object.entries((list && list.units) || {})) {
      const a = read(is); once('u ' + key(name), name);
      if (!/^\p{L}[\p{L} '’-]{0,29}$/u.test(name)) out.push(`“${name}” can’t be the name of a measure. Use letters only, like stick.`);
      else if (/^servings?$/i.test(name) || UNITS.some(u => new RegExp(`^(?:${u[0]})$`, 'i').test(name))) out.push(`“${name}” already has a standard meaning, so it can’t be changed.`);
      if (!a || a.kind === 'count' || !(a.value > 0)) out.push(`${name}: “${is}” isn’t an amount I can read. Try 8 tbsp or 30 g.`);
    }
    for (const [name, is] of Object.entries((list && list.weights) || {})) {
      const [v, w] = String(is).split('=').map(s => read(s)); once('w ' + key(name), name);
      if (!/^\p{L}[^<>{}=:]{0,59}$/u.test(name)) out.push(`“${name}” can’t be an ingredient’s name here.`);
      if (!v || !w || v.kind !== 'volume' || w.kind !== 'weight' || !(v.value > 0) || !(w.value > 0)) out.push(`${name}: “${is}” should be like 1 cup = 120 g.`);
    }
    own = before; patterns(); return out;
  }
  /** Uses your own conversions from here on. Anything that can't be read is left out. */
  function custom(list) {
    const units = [], map = new Map(), exact = new Set(Object.keys((list && list.weights) || {}).map(key)); own = { weights: map, units: [] }; patterns();
    for (const [name, is] of Object.entries((list && list.units) || {})) if (!problems({ units: { [name]: is } }).length) {
      const a = read(is), n = name.trim(); units.push([n.toLowerCase().replace(/ +/g, ' +') + '(?:es|s)?', a.kind, a.show, a.value, n]);
    }
    const main = name => weights.some(x => key(x.names[0]) === key(name)); // goes last, so it decides for the other names
    for (const [name, is] of Object.entries((list && list.weights) || {}).sort((a, b) => main(a[0]) - main(b[0]))) if (!problems({ weights: { [name]: is } }).length) {
      const [v, w] = is.split('=').map(s => read(s)), g = w.value * 48 / v.value, same = weights.find(x => x.names.some(n => key(n) === key(name)));
      map.set(key(name), g); if (same) for (const n of same.names) if (!exact.has(key(n))) map.set(key(n), g); // rolled oats are also "oats"
    }
    own = { weights: map, units: units.sort((a, b) => b[0].length - a[0].length) }; patterns();
  }
  /** The conversions everyone has, to show in Settings. */
  const measures = [['1 tbsp', '3 tsp'], ['1 cup', '16 tbsp'], ['1 fl oz', '2 tbsp'], ['1 pint', '2 cups'], ['1 quart', '4 cups'], ['1 tsp', '4.93 ml'], ['1 cup', '237 ml'], ['1 liter', '1000 ml'], ['1 oz', '28.35 g'], ['1 lb', '16 oz'], ['1 kg', '1000 g']];

  /* Steps that only happen sometimes: "whip (with Swirl) (without Strawberry, Blueberry)". */
  /** Takes those off the end of a line: { text, when: [{ not, name }] }. */
  function clauses(line) {
    let text = String(line), m; const when = [];
    while ((m = text.match(/^(.*?)\s*\((with|without)\s+([^()]+)\)\s*$/i))) { text = m[1]; when.unshift(...m[3].split(',').map(n => ({ not: /out$/i.test(m[2]), name: n.trim() })).filter(w => w.name)); }
    return { text: text.trim(), when };
  }
  const byRow = when => { const g = new Map(); for (const w of when) if (!w.not) g.set(w.row, [...(g.get(w.row) || []), w]); return [...g.values()]; };
  /** Does it happen? One of the boxes named from each row must be picked, and none of the "without" ones. */
  const met = (when, has) => byRow(when || []).every(g => g.some(has)) && !(when || []).some(w => w.not && has(w));
  /** "with Swirl and Mint or Basil, without Strawberry or Blueberry" */
  const tell = when => [byRow(when).map(g => g.map(w => w.name).join(' or ')).join(' and ').replace(/^(?=.)/, 'with '), when.filter(w => w.not).map(w => w.name).join(' or ').replace(/^(?=.)/, 'without ')].filter(Boolean).join(', ');

  /** A step that only puts things together, like "stir in", has nothing to do when one thing is left. "Mix, then bake" does. */
  const joins = text => /^(?:mix|stir|fold|combine|add|toss|top|garnish|sprinkle|swirl|layer)\b|\btogether\b/i.test(text) && !/,|\bthen\b|\d/i.test(text);

  /**
   * An ingredient in more than one step goes through them in order: melted into the liquid first, then that liquid into the custard.
   * roots: { text, in, tag, name, src }, with tag on what a shared slot gave, and src on a step: { no, holds: [tags written in it], many, cond }.
   * A step where only the shared ingredient is left, and no other step goes in, is skipped. A later step that already gets it and asks for it again gets the rest.
   */
  function flow(roots, tags) {
    const top = { in: roots };
    for (const T of new Set(tags)) {
      const mine = n => n.tag === T, has = n => mine(n) || n.in.some(has), leaf = n => n.tag || !n.in.length;
      const skip = n => { n.in = n.in.flatMap(c => {
        if (leaf(c)) return [c]; skip(c); const s = c.src;
        return s && s.holds.includes(T) && s.many && !s.cond && c.in.every(mine) ? c.in.map(x => (mine(x) ? { ...x, passed: true } : x)) : [c];
      }); };
      skip(top);
      const asks = n => n.in.some(c => (mine(c) ? !c.passed : !leaf(c) && asks(c))); // a step that asks for it gets it, not the one after a skipped step
      const drop = n => { n.in = n.in.filter(c => { if (mine(c)) return !c.passed; if (leaf(c)) return true; const had = c.in.length; drop(c); return c.in.length || !had; }); };
      if (asks(top)) drop(top);
      const at = [], find = n => { for (const c of n.in) if (!leaf(c)) find(c); if (n.in.some(mine)) at.push(n); }; find(top);
      const under = (n, x) => n === x || (!leaf(n) && n.in.some(c => under(c, x)));
      let cur = null, first = [];
      for (const h of at) {
        const own = h.in.filter(mine), asked = own.filter(x => !x.passed), keep = (asked.length ? asked : own).filter((x, i, a) => a.findIndex(y => y.text === x.text) === i);
        const swap = list => { const spot = h.in.find(x => mine(x) && !x.passed) || h.in.find(mine); h.in = h.in.flatMap(x => (x === spot ? list : mine(x) ? [] : [x])); };
        if (!cur) { swap(keep); first = keep; }
        else if (under(h, cur)) { swap(asked.length ? keep.map(x => ({ ...x, text: `the rest of the ${x.name}`, blank: undefined })) : []); if (asked.length) for (const x of first) if (!x.saved) { x.saved = true; x.text += ', save some'; } }
        else { let up = top; for (let c; (c = up.in.find(c => !leaf(c) && under(c, cur) && under(c, h)));) up = c; const from = up.in.find(c => under(c, cur)); up.in = up.in.filter(c => c !== from); h.in = [from, ...h.in.filter(x => !mine(x) && x !== from)]; } // the earlier step goes on top, so it reads downwards
        cur = h;
      }
    }
    const steps = [], walk = n => { if (n.src) steps.push(n); n.in.forEach(walk); }; top.in.forEach(walk);
    steps.sort((a, b) => a.src.no - b.src.no).forEach((n, i) => { n.num = steps.length > 1 ? i + 1 : 0; });
    return top.in;
  }
  const api = { flow, joins, clauses, met, tell, custom, problems, weightOf, weights, measures, key, whens, first, holds, shift, vary, scale, say, swap, skipped, read, limit, lead, write, links, shows, step, share, KIND };
  if (typeof module !== 'undefined') module.exports = api; else root.Amounts = api;
})(this);
