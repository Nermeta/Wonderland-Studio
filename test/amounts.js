/** Kitchen amounts: reading, converting and sharing.  node test/amounts.js */
const assert = require('assert'), fs = require('fs'), path = require('path');
const A = require('../public/amounts');
const near = (a, b, why) => assert.ok(Math.abs(a - b) < 0.02 * Math.max(1, b), `${why || ''} ${a} is not ${b}`);
const tsp = t => A.read(t).value;

for (const [t, n] of [['⅓ cup', 16], ['1/3 cup', 16], ['1½ cups', 72], ['1 1/2 cups', 72], ['2 tbsp + 2 tsp', 8], ['4 Tbs', 12], ['0.5 tsp', 0.5], ['60 ml', 12.17], ['1 fl oz', 6], ['2 tbsp.', 6]]) near(tsp(t), n, t);
assert.strictEqual(A.read('4 oz').kind, 'weight'); near(A.read('4 oz').value, 113.4); near(A.read('1 lb').value, 453.6);
for (const t of ['to taste', '', '2 carrots', 'cup', '1 cup + 5 g']) assert.strictEqual(A.read(t), null, t);

for (const [n, t] of [[16, '⅓ cup'], [8, '2 tbsp + 2 tsp'], [5, '1 tbsp + 2 tsp'], [14, '¼ cup + 2 tsp'], [48, '1 cup'], [72, '1½ cups'], [0.25, '¼ tsp'], [0, '0 tsp'], [1.5, '1½ tsp']]) { assert.strictEqual(A.write(n, 'us'), t); near(tsp(t), n, 'back again'); }
assert.strictEqual(A.write(48, 'ml'), '237 ml'); assert.strictEqual(A.write(100, 'oz'), '3½ oz'); assert.strictEqual(A.write(0.5, 'count', 'serving'), '½ serving'); assert.strictEqual(A.write(2, 'count', 'scoop'), '2 scoops');

const v = A.limit('¼ - ⅓ cup'); near(v.value, 16); near(v.least, 12); assert.strictEqual(v.show, 'us');
near(A.limit('¼ to ⅓ cup').value, 16); near(A.limit('2 tbsp to ¼ cup').least, 6); near(A.limit('up to 60 g').value, 60); near(A.limit('½ cup, packed').value, 24);
assert.strictEqual(A.limit('1 serving').kind, 'count'); assert.strictEqual(A.limit('to taste'), null); assert.strictEqual(A.limit('0 cups'), null);

assert.deepStrictEqual(A.lead('2 tbsp + 2 tsp Shredded carrots'), ['2 tbsp + 2 tsp', 'Shredded carrots']);
assert.deepStrictEqual(A.lead('½ serving of Berries'), ['½ serving', 'Berries']);
assert.strictEqual(A.lead('Greek yogurt'), null); assert.strictEqual(A.lead('7 grain bread'), null); assert.strictEqual(A.lead('2 large eggs'), null);

// weight and volume only mix when the ingredient says how
assert.deepStrictEqual(A.shows(A.links('', v), v), ['us', 'ml']);
const carrots = A.links('1 cup = 96 g', v); assert.deepStrictEqual(A.shows(carrots, v), ['us', 'ml', 'g', 'oz']); near(48 * carrots.weight * 1, 24, '48 g is half a cup');
const one = A.limit('1 serving'), berries = A.links('¼ cup', one); near(6 * berries.volume, 0.5, '2 tbsp is half a ¼ cup serving');
near(15 * A.links('¼ cup = 30 g', one).weight, 0.5);

assert.deepStrictEqual(A.whens('1 cup (custard: ½) (cream cheese: 3 tbsp)'), { info: '1 cup', ifs: [{ name: 'custard', amt: '½' }, { name: 'cream cheese', amt: '3 tbsp' }], max: '' });
assert.deepStrictEqual(A.whens('1 cup (packed)'), { info: '1 cup (packed)', ifs: [], max: '' });
for (const [a, b, c] of [['1 cup', '½', '½ cup'], ['1 cup, packed', '½', '½ cup, packed'], ['1½ cups', '½', '½ cup'], ['1 cup', '2', '2 cups'], ['1 cup', '2 tbsp', '2 tbsp'], ['1 cup mashed', '2 tbsp', '2 tbsp mashed'],
  ['¼ to ⅓ cup', '¼', '¼ cup'], ['4 yolks', '2', '2 yolks'], ['1 cup + ½ cup', '1', '1 cup'], ['1 cup', '¼ to ½', '¼ to ½ cup'], ['1 cup', 'just a splash', 'just a splash'], ['', '½ cup', '½ cup'], ['to taste', '1 tsp', '1 tsp'], ['100 g', '50', '50 g']]) assert.strictEqual(A.swap(a, b), c);
assert.ok(A.skipped('0') && A.skipped('none') && !A.skipped('½'));

// ratios
const w = A.whens('1 cup = 96 g (max 2 tbsp) (custard: max 1 tbsp) (per 1 tbsp shredded carrots: -1 tsp) (per 2 eggs: +¼ cup)');
assert.deepStrictEqual([w.info, w.max, w.ifs], ['1 cup = 96 g', '2 tbsp', [{ name: 'custard', amt: '1 tbsp' }, { name: 'shredded carrots', per: '1 tbsp', less: true, amt: '1 tsp' }, { name: 'eggs', per: '2', less: false, amt: '¼ cup' }]]);
const ratio = (text, per, amt, has, less) => (A.vary(text, [{ per, amt, less, has: A.holds(has) }]) || {}).text;
assert.strictEqual(ratio('½ cup', '1 tbsp', '1 tbsp', '2 tbsp', true), '⅓ cup + 2 tsp'); // half as many carrots takes away half as much
assert.strictEqual(ratio('½ cup', '1 tbsp', '1 tbsp', '1 tbsp', true), '¼ cup + 3 tbsp');
assert.strictEqual(ratio('½ cup', '1 tbsp', '1 tsp', '1 tsp', true), '⅓ cup + 2 tbsp + 1¾ tsp');
assert.strictEqual(ratio('', '1 cup', '2 cups', '½ cup'), '1 cup', 'all ratio: twice the oats');
assert.strictEqual(ratio('4 yolks', '1 cup', '2', '2 cups'), '8 yolks'); assert.strictEqual(ratio('100 g, sifted', '10 g', '5', '20 g'), '110 g, sifted');
assert.strictEqual(ratio('½ cup', '10 g', '1 tbsp', '1 cup = 100 g', true), '0 tsp', 'never below nothing');
assert.strictEqual(ratio('1 cup = 100 g', '1 cup', '50 g', '1 cup', true), '½ cup', 'grams from cups, when it says what a cup weighs');
for (const [t, per, amt, has] of [['½ cup', '10 g', '1 tbsp', '1 cup'], ['½ cup', '1 cup', '10 g', '1 cup'], ['to taste', '1 cup', '1 tsp', '1 cup'], ['¼ to ⅓ cup', '1 cup', '1 tsp', '1 cup']]) assert.strictEqual(ratio(t, per, amt, has), undefined, t);

// servings
for (const [t, by, want] of [['½ cup', 2, '1 cup'], ['⅓ cup', 2, '⅔ cup'], ['1 tbsp', 4, '¼ cup'], ['1 tbsp', 3, '3 tbsp'], ['1½ cups', 2, '3 cups'], ['1 cup', 0.5, '½ cup'], ['¼ to ⅓ cup', 2, '½ to ⅔ cup'], ['¼ - ⅓ cup', 2, '½ - ⅔ cup'],
  ['4 yolks + 1 cup liquid', 2, '8 yolks + 2 cups liquid'], ['3 tbsp + ½ tsp', 2, '⅓ cup + 1 tbsp'], ['Up to 1¾ cups', 2, 'Up to 3½ cups'], ['1 (14 oz) can', 2, '2 (14 oz) can'], ['100 g', 1.5, '150 g'], ['⅛ tsp, any base', 0.5, 'a pinch, any base'],
  ['1 cup cream + ¼ cup', 2, '2 cups cream + ½ cup'], ['2 large eggs', 1.5, '3 large eggs'], ['1 cup = 96 g', 2, '2 cups = 192 g'], ['2-3 carrots', 2, '4-6 carrots'], ['30 min rest', 2, '30 min rest'], ['Skip this step', 2, 'Skip this step'], ['1 cup, bake 30 min', 2, '2 cups, bake 30 min'], ['8 inch pan', 2, '8 inch pan'], ['½ cup', 1, '½ cup'], ['to taste', 3, 'to taste']]) assert.strictEqual(A.scale(t, by), want, t);

// a most for one ingredient
assert.strictEqual(A.write(44, 'us'), '¾ cup + 2 tbsp + 2 tsp'); assert.deepStrictEqual(A.share(A.limit('60 g'), [12, null, null]), [12, 28, 20]);
for (let n = 1; n < 400; n++) near(tsp(A.write(n / 4, 'us')), n / 4, 'reads back');
assert.deepStrictEqual(A.share(v, [null, null], [3, null]), [3, 13]); assert.deepStrictEqual(A.share(v, [10, null], [3]), [3, 13]);
assert.deepStrictEqual(A.share(v, [null, null, null], [3, 3, 3]), [3, 3, 3]); assert.deepStrictEqual(A.share(v, [null, null, null], [3]), [3, 7, 6]); assert.deepStrictEqual(A.share(v, [null], [3]), [3]);

const total = x => x.reduce((a, b) => a + b, 0);
assert.deepStrictEqual(A.share(v, [null]), [16]);
assert.deepStrictEqual(A.share(v, [null, null]), [8, 8]);
assert.deepStrictEqual(A.share(v, [null, null, null]), [6, 5, 5], 'whole teaspoons, nothing lost');
assert.deepStrictEqual(A.share(v, [10, null]), [10, 6], 'the other one takes what is left');
assert.deepStrictEqual(A.share(v, [12, 12]), [12, 4], 'never over');
assert.deepStrictEqual(A.share(one, [null, null, null]), [0.5, 0.25, 0.25]);
for (const t of ['⅓ cup', '80 ml', '35 g', '3 oz', '1 tsp', '2 scoops']) for (let n = 1; n < 8; n++) assert.ok(total(A.share(A.limit(t), Array(n).fill(null))) <= A.limit(t).value + 1e-6, `${t} between ${n}`);

// known weights, and your own conversions
assert.strictEqual(A.weightOf('All-Purpose Flour'), 125); assert.strictEqual(A.weightOf('Shredded carrots'), 110); assert.strictEqual(A.weightOf('Unsalted butter'), 227); assert.strictEqual(A.weightOf('Sweet potato puree'), 328); assert.strictEqual(A.weightOf('Almond butter'), null); assert.strictEqual(A.weightOf(''), null);
near(A.holds('½ cup', 'Flour').weight, 62.5); near(A.links('', v, 'Honey').weight, 48 / 339); assert.strictEqual(A.holds('½ cup = 50 g', 'Flour').weight, 50, 'its own box wins');
A.custom({ weights: { Flour: '1 cup = 120 g', 'Protein powder': '2 tbsp = 15 g' }, units: { stick: '8 tbsp', scoop: '30 g', pinch: '1/16 tsp', 'big mug': '1½ cups' } });
assert.strictEqual(A.weightOf('flour'), 120); near(A.weightOf('Protein powder'), 120); near(tsp('2 sticks'), 48); near(tsp('1 big mug'), 72); assert.strictEqual(A.read('2 scoops').kind, 'weight');
for (const [t, by, want] of [['1 stick', 2, '2 sticks'], ['2 sticks, cold', 0.5, '1 stick, cold'], ['1 scoop', 3, '3 scoops'], ['1 pinch', 2, '2 pinches'], ['1 cup', 2, '2 cups']]) assert.strictEqual(A.scale(t, by), want, t);
assert.strictEqual(A.swap('1 stick', '2'), '2 sticks'); near(A.limit('2 scoops').value, 60);
for (const [bad, why] of [[{ units: { cup: '9 tbsp' } }, /standard meaning/], [{ units: { stick: 'lots' } }, /isn’t an amount/], [{ units: { 'a|b': '1 cup' } }, /name of a measure/], [{ weights: { Flour: '1 cup = 2 cups' } }, /should be like/], [{ weights: { '<b>': '1 cup = 1 g' } }, /ingredient’s name/], [{ weights: { Flour: '1 cup = 1 g', flours: '1 cup = 2 g' } }, /twice/]]) assert.ok(why.test(A.problems(bad).join(' ')), JSON.stringify(bad));
A.custom({ weights: { 'Rolled oats': '1 cup = 90 g', 'Quick oats': '1 cup = 95 g' } }); assert.deepStrictEqual(['oats', 'Old-fashioned oats', 'quick oats', 'steel cut oats'].map(A.weightOf), [90, 90, 95, 156], 'every name for the same thing, unless it has its own');
A.custom(null); assert.strictEqual(A.weightOf('flour'), 125); assert.strictEqual(A.read('1 stick'), null);

// steps that only happen sometimes
assert.deepStrictEqual(A.clauses('whip (2 min) (with Swirl) (without Kiwi, Fig)'), { text: 'whip (2 min)', when: [{ not: false, name: 'Swirl' }, { not: true, name: 'Kiwi' }, { not: true, name: 'Fig' }] });
{ const w = [{ row: 1, name: 'a' }, { row: 1, name: 'b' }, { row: 2, name: 'c' }, { row: 2, not: true, name: 'd' }], met = (...on) => A.met(w, x => on.includes(x.name));
  assert.deepStrictEqual([met('a', 'c'), met('b', 'c'), met('a', 'b'), met('a', 'c', 'd'), A.met([], () => false), A.met(undefined)], [true, true, false, false, true, true]); assert.strictEqual(A.tell(w), 'with a or b and c, without d'); }

assert.deepStrictEqual(['stir in', 'whip together', 'freeze, then churn', 'bake 30 min', 'mix, then bake', 'blend'].map(A.joins), [true, true, false, false, false, false]);

const site = path.join(process.env.JEKYLL_REPO || path.join(__dirname, '..', 'site'), 'assets', 'js', 'amounts.js');
if (fs.existsSync(site)) assert.strictEqual(fs.readFileSync(site, 'utf8'), fs.readFileSync(path.join(__dirname, '..', 'public', 'amounts.js'), 'utf8'), 'the website and the Studio must use the same amounts.js');
console.log('amount tests passed');
