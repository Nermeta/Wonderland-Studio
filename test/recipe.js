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
m.combos[0].picks[3].amt = '10 g'; assert.ok(/what it weighs/.test(R.check(m).join(' ')));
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
  ['Volume Adders', 'pick one', '¼ - ⅓ cup', 'Shredded carrots|grated fine'], ['Add-ins', 'pick one', '1 serving', 'Berries any kind|'], ['Toppings', 'optional', '', 'Nuts|']]);
assert.deepStrictEqual(f.steps.map(s => s.text), ['mix', 'chill overnight']);
assert.strictEqual(f.steps[1].in[0].step, f.steps[0]);
assert.strictEqual(f.notes, 'Overnight ideas');
assert.strictEqual(R.write(R.parse(R.write(f))), R.write(f));
console.log('recipe tests passed');
