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

assert.deepStrictEqual(A.whens('1 cup (custard: ½) (cream cheese: 3 tbsp)'), { info: '1 cup', ifs: [{ name: 'custard', amt: '½' }, { name: 'cream cheese', amt: '3 tbsp' }] });
assert.deepStrictEqual(A.whens('1 cup (packed)'), { info: '1 cup (packed)', ifs: [] });
for (const [a, b, c] of [['1 cup', '½', '½ cup'], ['1 cup, packed', '½', '½ cup, packed'], ['1½ cups', '½', '½ cup'], ['1 cup', '2', '2 cups'], ['1 cup', '2 tbsp', '2 tbsp'], ['1 cup mashed', '2 tbsp', '2 tbsp mashed'],
  ['¼ to ⅓ cup', '¼', '¼ cup'], ['4 yolks', '2', '2 yolks'], ['1 cup + ½ cup', '1', '1 cup'], ['1 cup', '¼ to ½', '¼ to ½ cup'], ['1 cup', 'just a splash', 'just a splash'], ['', '½ cup', '½ cup'], ['to taste', '1 tsp', '1 tsp'], ['100 g', '50', '50 g']]) assert.strictEqual(A.swap(a, b), c);
assert.ok(A.skipped('0') && A.skipped('none') && !A.skipped('½'));

const total = x => x.reduce((a, b) => a + b, 0);
assert.deepStrictEqual(A.share(v, [null]), [16]);
assert.deepStrictEqual(A.share(v, [null, null]), [8, 8]);
assert.deepStrictEqual(A.share(v, [null, null, null]), [6, 5, 5], 'whole teaspoons, nothing lost');
assert.deepStrictEqual(A.share(v, [10, null]), [10, 6], 'the other one takes what is left');
assert.deepStrictEqual(A.share(v, [12, 12]), [12, 4], 'never over');
assert.deepStrictEqual(A.share(one, [null, null, null]), [0.5, 0.25, 0.25]);
for (const t of ['⅓ cup', '80 ml', '35 g', '3 oz', '1 tsp', '2 scoops']) for (let n = 1; n < 8; n++) assert.ok(total(A.share(A.limit(t), Array(n).fill(null))) <= A.limit(t).value + 1e-6, `${t} between ${n}`);

const site = path.join(process.env.JEKYLL_REPO || path.join(__dirname, '..', 'site'), 'assets', 'js', 'amounts.js');
if (fs.existsSync(site)) assert.strictEqual(fs.readFileSync(site, 'utf8'), fs.readFileSync(path.join(__dirname, '..', 'public', 'amounts.js'), 'utf8'), 'the website and the Studio must use the same amounts.js');
console.log('amount tests passed');
