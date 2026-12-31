/** Recipe text ↔ form. No repo needed:  node test/recipe.js */
const assert = require('assert');
const R = require('../public/recipe');

const text = `~~~ choices
Body (pick one)
- None: Skip this step
- Custard: 4 yolks (cook first)
- My own
Sweetener (pick one): to taste
- White sugar: ⅓ cup
- Dates: 1 cup (soak overnight first)
- Butter: (melt first)
- Monk fruit: 5 tbsp
- Monk fruit + agave: 2 tbsp + 2 tbsp
Volume (share): ¼ to ⅓ cup
- Carrots: 1 cup = 96 g
- Zucchini
Oats: ½ cup
~~~

~~~ combinations
Caramel: Custard, Monk fruit, 30 g Carrots, Zucchini, 2 tbsp pretzels, sea salt
~~~

~~~ steps
Preheat oven to 350°F
- freeze
  - stir in
    - melt
      - 4 oz butter
    - blend
      - {Body}
      - {Sweetener}
      - {Volume}
    - {Oats}
    - {Anything else}
~~~

## Tips

Keep it cold.`;

const m = R.parse(text);
assert.strictEqual(R.write(m), text, 'a recipe comes back exactly as it was');
assert.deepStrictEqual(m.rows.map(r => [r.name, r.rule, r.info, r.opts.length, r.own]), [['Body', 'pick one', '', 2, true], ['Sweetener', 'pick one', 'to taste', 5, false], ['Volume', 'share', '¼ to ⅓ cup', 2, false], ['Oats', 'always', '½ cup', 0, false]]);
assert.deepStrictEqual(m.combos[0].picks.map(p => p.opt.name), ['Custard', 'Monk fruit', 'Carrots', 'Zucchini'], 'the exact name wins over a longer one');
assert.deepStrictEqual(m.combos[0].extra, ['2 tbsp pretzels', 'sea salt']);
assert.strictEqual(m.combos[0].picks[2].amt, '30 g');
assert.deepStrictEqual(m.steps.map(s => s.text), ['melt', 'blend', 'stir in', 'freeze'], 'steps are in the order you do them');
assert.deepStrictEqual(R.check(m), []);
assert.deepStrictEqual([m.rows[0].opts[1].prep, ...m.rows[1].opts.slice(1, 3).map(o => `${o.info}|${o.prep}`)], ['cook', '1 cup|soak overnight', '|melt']);

m.rows[0].opts[1].name = 'Egg custard'; // a renamed box stays in its combinations
assert.ok(R.write(m).includes('Caramel: Egg custard, Monk fruit, 30 g Carrots, Zucchini, 2 tbsp pretzels, sea salt'));
m.combos[0].picks[3].amt = '3 tbsp'; assert.ok(/Volume adds up to .*, over the ⅓ cup/.test(R.check(m).join(' ')), R.check(m).join(' '));
m.combos[0].picks[3].amt = '10 g'; assert.ok(!/what it weighs/.test(R.check(m).join(' ')), 'zucchini is in the standard list');
m.combos[0].picks[3].opt.name = 'Jicama'; assert.ok(/what it weighs/.test(R.check(m).join(' ')));
m.rows[2].info = 'some'; assert.ok(/how much there is to share/.test(R.check(m).join(' ')));

const n = R.parse('');
assert.strictEqual(R.write(n), '');
n.rows.push({ name: 'Liquid', rule: 'pick one', info: '', opts: [{ name: '', info: '' }], own: false });
n.steps.push({ text: 'mix', in: [{ text: 'salt' }] }, { text: 'rest', in: [] });
const notes = R.check(n).join(' ');
assert.ok(/not in the table: Liquid/.test(notes) && /never join up: mix, rest/.test(notes) && /Nothing to pick from yet in: Liquid/.test(notes));
assert.strictEqual(R.parse('Just notes, no charts').notes, 'Just notes, no charts');

// ordinary notes become a chart, and nothing in them is lost
const f = R.fromNotes(`Overnight ideas

½ cup oats
½ cup Liquid
¼ - ⅓ cup Volume
1 serving of Add In

Sweeteners
- Maple syrup
- 2 tbsp honey

Volume Adders
  - Shredded carrots: grated fine
Add-ins
* Berries, any kind
Toppings
• Nuts
Steps
1. mix
2. chill overnight`);
assert.deepStrictEqual(f.rows.map(r => [r.name, r.rule, r.info, r.opts.map(o => [o.name, o.info].join('|')).join('/')]), [
  ['Oats', 'always', '½ cup', ''], ['Liquid', 'always', '½ cup', ''], ['Sweeteners', 'pick one', '', 'Maple syrup|/Honey|2 tbsp'],
  ['Volume Adders', 'pick one', '¼ - ⅓ cup', 'Shredded carrots|grated fine'], ['Add-ins', 'pick one', '1 serving', 'Berries any kind|'], ['Toppings', 'pick any', '', 'Nuts|']]);
assert.deepStrictEqual(f.steps.map(s => s.text), ['mix', 'chill overnight']);
assert.strictEqual(f.steps[1].in[0].step, f.steps[0]);
assert.strictEqual(f.notes, 'Overnight ideas');
assert.strictEqual(R.write(R.parse(R.write(f))), R.write(f));
{ // an amount that depends on another box
  const text = '~~~ choices\nOats: ½ cup (custard: ¼)\nBody (pick one)\n- Custard: 4 yolks (cook first)\nVeg (pick one)\n- Sweet potato purée: 1 cup (custard: ½) (cook first)\n- Kale\n~~~';
  const n = R.parse(text), puree = n.rows[2].opts[0];
  assert.strictEqual(R.write(n), text); assert.deepStrictEqual([puree.info, puree.prep, puree.ifs[0].amt, puree.ifs[0].opt.name], ['1 cup', 'cook', '½', 'Custard']);
  n.rows[1].opts[0].name = 'Egg base'; assert.ok(R.write(n).includes('1 cup (Egg base: ½) (cook first)') && R.write(n).includes('Oats: ½ cup (Egg base: ¼)'), 'follows a rename');
  assert.ok(/no box called “gelato”/.test(R.check(R.parse(text.replace('(custard: ½)', '(gelato: ½)'))).join(' ')));
  const p = R.fromNotes('Body\n- Custard\nVeg\n- 1 cup sweet potato (custard: ½)'); assert.ok(R.write(p).includes('- Sweet potato: 1 cup (custard: ½)'), R.write(p));
}
{ // ratios, a most for one box, and what it makes
  const text = '~~~ choices\nMakes (yield): 2 servings\nOats: ½ cup\nLiquid (pick one)\n- Milk: (per 1 cup Oats: +2 cups) (per 1 tbsp Carrots: -1 tsp)\nVolume (share): ⅓ cup\n- Carrots: 1 cup = 96 g (max 2 tbsp) (Milk: max 1 tbsp)\n- Zucchini\n~~~\n\n~~~ combinations\nBig: Milk, 2 tbsp Carrots\n~~~';
  const n = R.parse(text), milk = n.rows[1].opts[0], carrots = n.rows[2].opts[0];
  assert.strictEqual(R.write(n), text); assert.strictEqual(n.makes, '2 servings'); assert.strictEqual(milk.ifs[0].opt, n.rows[0]); assert.deepStrictEqual([carrots.max, carrots.ifs[0].amt], ['2 tbsp', '1 tbsp']);
  const said = () => R.check(n).join(' '); assert.ok(/2 tbsp of Carrots is over its max of 1 tbsp with milk/.test(said()), said()); assert.ok(!/can’t/.test(said()), said());
  n.rows[0].name = 'Barley flakes'; assert.ok(R.write(n).includes('(per 1 cup Barley flakes: +2 cups)'));
  milk.ifs[0].per = '10 g'; assert.ok(/is measured differently/.test(said()), said()); n.rows[0].info = 'to taste'; milk.ifs[0].per = '1 cup'; assert.ok(/has no amount/.test(said()), said());
  assert.strictEqual(R.fromNotes('Serves 4\n½ cup oats').makes, '4 servings');
}
{ // optional is its own switch
  const text = '~~~ choices\nA (pick one, optional): 1 cup\n- x\nB (share, optional): ⅓ cup\n- y\nC (optional)\n- z\nD (pick any)\n- w\nE: 1 cup\n~~~', n = R.parse(text);
  assert.deepStrictEqual(n.rows.map(r => [r.rule, r.optional]), [['pick one', true], ['share', true], ['pick any', true], ['pick any', false], ['always', false]]); assert.strictEqual(R.write(n), text);
  assert.deepStrictEqual(R.fromNotes('Toppings\n- Nuts\nBase (pick one, optional)\n- Oats').rows.map(r => [r.rule, r.optional]), [['pick any', true], ['pick one', true]]);
}
assert.deepStrictEqual(R.unweighed(R.parse('~~~ choices\nOats: ½ cup\nJicama: 1 cup\nEggs: 2\nFill (share): ⅓ cup\n- Tahini\n- Taro: 1 cup = 100 g\n- My own\nTop (pick any)\n- Matcha: 5 g\n- Nuts\n- None: 1 cup\n~~~')), ['Jicama', 'Tahini', 'Matcha'], 'only what is measured and has no weight');
{ // steps that only happen sometimes
  const text = '~~~ choices\nHow to make it (pick one, optional, method)\n- Swirl\nBase: 2 cups\nFlavors (pick any)\n- Strawberry\n- Mint\nSyrup liquid (pick one)\n- Juice\n- Water\n~~~\n\n~~~ combinations\nMint swirl: Swirl, Mint, Water\nPlain mint: Mint\n~~~\n\n~~~ steps\n- churn\n  - fold in (with Swirl)\n    - whip to stiff peaks (with Swirl)\n      - {Base}\n    - simmer into a syrup (with Swirl)\n      - {Flavors}\n      - ¼ cup sugar\n      - {Syrup liquid} (without Strawberry)\n      - food coloring (without Strawberry, any Syrup liquid)\n  - serve it (with cream)\n~~~';
  const n = R.parse(text), way = n.rows[0]; assert.strictEqual(R.write(n), text); assert.strictEqual(way.method, true); assert.deepStrictEqual(R.check(n), []);
  assert.strictEqual(n.steps.length, 4); assert.strictEqual(n.steps[0].text, 'whip to stiff peaks'); assert.ok(n.steps[3].in.some(x => x.text === 'serve it (with cream)'), 'just words');
  way.opts[0].name = 'Ripple'; assert.ok(R.write(n).includes('whip to stiff peaks (with Ripple)'), 'follows a new name');
  way.opts.push({ name: 'Chunky', info: '' }); assert.ok(/Picking Chunky changes nothing/.test(R.check(n).join(' ')));
}
{ // "melt first" becomes a step for that box
  const n = R.lift(R.parse('~~~ choices\nFat (pick one)\n- Butter: 2 tbsp (melt first)\n- Oil\n- Ghee: (melt first)\nTop (pick any)\n- Nuts: (toast first)\n~~~\n\n~~~ steps\n- mix\n  - {Fat}\n~~~')), out = R.write(n);
  assert.ok(out.includes('- mix\n  - melt\n    - {Butter}\n    - {Ghee}\n  - {Fat}\n'), out); assert.ok(out.includes('- Butter: 2 tbsp\n')); assert.ok(out.includes('- Nuts: (toast first)'), 'waits until its row is in a step');
  assert.strictEqual(R.write(R.lift(R.parse(out))), out); assert.ok(!/Fat/.test(R.check(n).join(' ')));
  assert.ok(!/Not used/.test(R.check(R.parse('~~~ choices\nTop (pick any)\n- Nuts\n- Seeds\n~~~\n\n~~~ steps\n- mix\n  - {Nuts}\n  - {Seeds}\n~~~')).join(' ')));
}
{ // a combination can say how much of each flavor
  const text = '~~~ choices\nFlavors (pick any): ½ cup\n- Mint\n- Cocoa\nBase (pick one)\n- Milk\n~~~\n\n~~~ combinations\nMint chip: 2 tbsp Mint, Cocoa, 1 cup Milk\n~~~', n = R.parse(text), c = n.combos[0];
  assert.deepStrictEqual(c.picks.map(p => [p.opt.name, p.amt]), [['Mint', '2 tbsp'], ['Cocoa', undefined]]); assert.deepStrictEqual(c.extra, ['1 cup Milk']); assert.strictEqual(R.write(n), text);
}
{ // boxes you flagged for yourself
  const text = '~~~ choices\nOats: 1 cup\nBody (pick one)\n- Cream cheese: 2 tbsp\n- Custard\n~~~\n\n~~~ steps\n- mix\n  - {Oats}\n  - {Body}\n~~~\n\n<!-- remember\nOats\nBody / Cream cheese: whip first\n-->\n\nA tip.', n = R.parse(text), [oats, cc] = R.flagged(n);
  assert.deepStrictEqual([oats.x.flag, cc.x.flag, n.notes], ['', 'whip first', 'A tip.']); assert.strictEqual(R.write(n), text);
  assert.strictEqual(R.ownStep(n, cc), null); const s = R.giveStep(n, cc); assert.strictEqual(R.ownStep(n, cc), s); assert.strictEqual(R.ownStep(n, oats), null); R.giveStep(n, oats).text = 'toast'; assert.ok(R.ownStep(n, oats));
  assert.match(R.write(n), /- mix\n  - toast\n    - \{Oats\}\n  - whip\n    - \{Cream cheese\}\n  - \{Body\}\n/);
  cc.x.name = 'Ricotta'; cc.x.flag = 'a --> b {{x}}'; assert.match(R.write(n), /Body \/ Ricotta: a - b x\n-->/); delete cc.x.flag; delete oats.x.flag; assert.ok(!/<!--/.test(R.write(n)));
}
assert.deepStrictEqual(['1 cup = 92 g', '2 tbsp (½ cup = 46 g)', '30 g = ¼ cup', '1 cup', '1 serving = 30 g', '1 cup = ', ''].map(R.typedWeight), [92, 92, 120, null, null, null, null]);
{ // whole categories: moving one into a step that only happens sometimes
  const base = '~~~ choices\nHow (pick one, optional, method)\n- Swirl\nBody (pick one)\n- Custard\nFlavors (pick any)\n- Mint\n- Berry\n~~~\n\n~~~ steps\n';
  const make = steps => R.parse(base + steps + '\n~~~'), row = (n, name) => n.rows.find(r => r.name === name), step = (n, t) => n.steps.find(s => s.text === t);
  let n = make('- fold (with Swirl)\n  - blend\n    - {Body}\n    - {Flavors}'); R.bringRow(n, step(n, 'fold'), row(n, 'Flavors'));
  assert.match(R.write(n), /- fold \(with Swirl\)\n  - blend\n    - \{Body\}\n    - \{Flavors\} \(without Swirl\)\n  - \{Flavors\}\n/); assert.strictEqual(R.rowFrom(n, step(n, 'fold'), row(n, 'Flavors')), null);
  n = make('- blend\n  - simmer (with any Flavors)\n    - sugar\n  - {Body}\n  - {Flavors}'); assert.strictEqual(step(n, 'simmer').when[0].opt, null); R.bringRow(n, step(n, 'simmer'), row(n, 'Flavors'));
  assert.match(R.write(n), /- simmer \(with any Flavors\)\n    - sugar\n    - \{Flavors\}\n  - \{Body\}\n~~~/, 'moved: a skipped step hands it on');
  n = make('- blend\n  - {Body}\n  - {Flavors}'); row(n, 'Flavors').flag = 'simmer first'; const f = R.flagged(R.parse(R.write(n)))[0]; assert.deepStrictEqual([f.x.name, f.x === f.row], ['Flavors', true]);
  const s = R.giveStep(n, R.flagged(n)[0]); s.in.push({ text: 'sugar' }); assert.strictEqual(R.ownStep(n, R.flagged(n)[0]), s); assert.match(R.write(n), /- blend\n  - \{Body\}\n  - simmer\n    - \{Flavors\}\n    - sugar\n/);
}
{ // a combination's rating
  const text = '~~~ choices\nBase (pick one)\n- Milk\n~~~\n\n~~~ combinations\nPlain (4/5): Milk\nOdd (half): Milk\nHigh (9/5): Milk\n~~~', n = R.parse(text);
  assert.deepStrictEqual(n.combos.map(c => [c.name, c.rating]), [['Plain', 4], ['Odd (half)', 0], ['High (9/5)', 0]]); assert.strictEqual(R.write(n), text);
  n.combos[0].rating = 0; n.combos[1].rating = 5; assert.ok(/\nPlain: Milk\nOdd \(half\) \(5\/5\): Milk\n/.test(R.write(n)));
}
{ // searching the recipe from a step
  const n = R.parse('~~~ choices\nOats: 1 cup\nSwirl (pick any, method)\n- Mint way\nFlavors (pick any)\n- Mint\n- Peppermint\n- Berry\nMint oil (pick one)\n- Drops\n~~~\n\n~~~ steps\n- bake\n  - mint sugar\n    - {Mint}\n    - {Oats}\n~~~'), [first, bake] = n.steps;
  const got = (s, t) => R.search(n, s, t).map(h => `${h.kind} ${h.name}${h.can ? '' : ' no'}`);
  assert.deepStrictEqual(got(bake, 'mint'), ['box Mint', 'row Mint oil', 'box Peppermint', 'box Drops']); assert.deepStrictEqual(got(bake, 'flav'), ['row Flavors', 'box Mint', 'box Peppermint', 'box Berry']);
  assert.deepStrictEqual(got(bake, 'oats'), ['row Oats', 'row Oats']); assert.deepStrictEqual(got(first, 'oats'), ['row Oats no']); assert.deepStrictEqual([got(bake, ' '), got(bake, 'salt')], [[], []]);
  bake.in = []; assert.ok(got(bake, 'mint').includes('step mint sugar'));
}
{ // moving steps: contents stay with their step, the order survives saving
  const order = n => n.steps.map(s => s.text).join(' '), A = '~~~ steps\n- mix\n  - custard\n    - egg\n  - melt\n    - candy\n  - oats\n~~~', n = R.parse(A);
  R.moveStep(n, n.steps[1], 0); assert.strictEqual(order(n), 'melt custard mix'); assert.match(R.write(n), /- mix\n  - melt\n    - candy\n  - custard\n    - egg\n  - oats/);
  R.moveStep(n, n.steps[2], 1); assert.match(R.write(n), /- custard\n  - mix\n    - melt\n      - candy\n    - oats\n  - egg/, 'past the step that uses it');
  let seed = 7; const rnd = k => (seed = (seed * 1103515245 + 12345) % 2147483648) % k; let moved = 0, near = 0;
  for (let t = 0; t < 400; t++) {
    const m = R.parse(''); for (let i = 0; i < 2 + rnd(6); i++) { const s = { text: 's' + i, in: [{ text: 'x' + i, when: [] }], when: [] }; for (const l of R.loose(m.steps)) if (rnd(2)) s.in.splice(rnd(2), 0, { step: l }); m.steps.push(s); }
    const s = m.steps[rnd(m.steps.length)], to = rnd(m.steps.length), names = order(m).split(' ').sort().join(); R.moveStep(m, s, to); moved++; near += m.steps.indexOf(s) === to;
    assert.strictEqual(order(m).split(' ').sort().join(), names); for (const x of m.steps) { assert.ok(x.in.some(i => i.text === 'x' + x.text.slice(1))); for (const i of x.in) if (i.step) assert.ok(m.steps.indexOf(i.step) < m.steps.indexOf(x)); }
    assert.strictEqual(order(R.parse(R.write(m))), order(m));
  }
  assert.ok(near / moved > 0.7, `reached ${near} of ${moved}`);
}
{ // one ingredient in several steps goes through them in order
  const A = require('../public/amounts'), I = (t, tag) => ({ text: t, in: [], tag, name: t }), St = (no, text, holds, kids, x = {}) => ({ text, in: kids, src: { no, holds, many: true, cond: false, ...x } });
  const L = () => I('Milk', '{l}'), say = n => (n.in.length ? `${n.num ? n.num + ' ' : ''}${n.text}(${n.in.map(say).join(', ')})` : n.text), go = (egg, candy, own) => A.flow([St(3, 'mix', own ? ['{l}'] : [], [St(1, 'melt', ['{l}'], [...(candy ? [I('Red Hots')] : []), L()]), St(2, 'custard', ['{l}'], [...(egg ? [I('Egg')] : []), L()]), I('Sugar'), ...(own ? [L()] : [])])], ['{l}']).map(say).join();
  assert.deepStrictEqual([go(1, 1), go(1, 0), go(0, 1), go(0, 0)], ['3 mix(2 custard(1 melt(Red Hots, Milk), Egg), Sugar)', '2 mix(1 custard(Egg, Milk), Sugar)', '2 mix(1 melt(Red Hots, Milk), Sugar)', 'mix(Milk, Sugar)'].map(t => t));
  assert.strictEqual(go(1, 1, 1), '3 mix(2 custard(1 melt(Red Hots, Milk, save some), Egg), Sugar, the rest of the Milk)'); assert.strictEqual(go(0, 0, 1), 'mix(Sugar, Milk)'); // topped off later: it waits for that step when the earlier ones are skipped
  const top = egg => A.flow([St(4, 'top off', ['{l}'], [St(3, 'mix', [], [St(1, 'melt', ['{l}'], [L()]), St(2, 'custard', ['{l}'], [...(egg ? [I('Egg')] : []), L()]), I('Sugar')]), L()])], ['{l}']).map(say).join();
  assert.deepStrictEqual([top(0), top(1)], ['2 top off(1 mix(Sugar), Milk)', '3 top off(2 mix(1 custard(Egg, Milk, save some), Sugar), the rest of the Milk)']);
 assert.strictEqual(go(1, 0, 1), '2 mix(1 custard(Egg, Milk, save some), Sugar, the rest of the Milk)');
}
{ // boxes from A to Z; picks, conditions and reminders stay with their box
  const n = R.sorted(R.parse('~~~ choices\nOats: 1 cup\nTop (pick any)\n- None\n- vanilla: 10 g\n- Éclair\n- 10 nuts\n- 2 nuts\n- Apple (vanilla: ½)\n- My own\n~~~\n\n~~~ combinations\nA: vanilla, Apple\n~~~\n\n~~~ steps\n- mix\n  - {Oats}\n  - {Top}\n  - {vanilla}\n~~~\n\n<!-- remember\nTop / vanilla: split\n-->'));
  assert.deepStrictEqual(n.rows[1].opts.map(o => o.name.split(' (')[0]), ['2 nuts', '10 nuts', 'Apple', 'Éclair', 'vanilla', 'None']);
  const w = R.write(n); assert.match(w, /- None\n- My own\n/); assert.match(w, /\nA: Apple.*vanilla\n/); assert.match(w, /Top \/ vanilla: split/); assert.strictEqual(R.write(R.sorted(R.parse(w))), w);
}
console.log('recipe tests passed');
