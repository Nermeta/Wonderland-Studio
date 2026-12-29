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
- Monk fruit: 5 tbsp
- Monk fruit + agave: 2 tbsp + 2 tbsp
Oats: ½ cup
~~~

~~~ combinations
Caramel: Custard, Monk fruit, pretzels, sea salt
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
    - {Oats}
    - {Anything else}
~~~

## Tips

Keep it cold.`;

const m = R.parse(text);
assert.strictEqual(R.write(m), text, 'a recipe comes back exactly as it was');
assert.deepStrictEqual(m.rows.map(r => [r.name, r.rule, r.info, r.opts.length, r.own]), [['Body', 'pick one', '', 2, true], ['Sweetener', 'pick one', 'to taste', 3, false], ['Oats', 'always', '½ cup', 0, false]]);
assert.deepStrictEqual(m.combos[0].picks.map(p => p.opt.name), ['Custard', 'Monk fruit'], 'the exact name wins over a longer one');
assert.deepStrictEqual(m.combos[0].extra, ['pretzels', 'sea salt']);
assert.deepStrictEqual(m.steps.map(s => s.text), ['melt', 'blend', 'stir in', 'freeze'], 'steps are in the order you do them');
assert.deepStrictEqual(R.check(m), []);

m.rows[0].opts[1].name = 'Egg custard'; // a renamed box stays in its combinations
assert.ok(R.write(m).includes('Caramel: Egg custard, Monk fruit, pretzels, sea salt'));

const n = R.parse('');
assert.strictEqual(R.write(n), '');
n.rows.push({ name: 'Liquid', rule: 'pick one', info: '', opts: [{ name: '', info: '' }], own: false });
n.steps.push({ text: 'mix', in: [{ text: 'salt' }] }, { text: 'rest', in: [] });
const notes = R.check(n).join(' ');
assert.ok(/not in the table: Liquid/.test(notes) && /never join up: mix, rest/.test(notes) && /Nothing to pick from yet in: Liquid/.test(notes));
assert.strictEqual(R.parse('Just notes, no charts').notes, 'Just notes, no charts');
console.log('recipe tests passed');
