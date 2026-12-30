const assert = require('assert'), W = require('../lib/weights');
const first = n => W.find(n)[0] || {};
assert.deepStrictEqual(first('Jicama'), { name: 'Jicama, raw', grams: 130 }); assert.strictEqual(first('Tahini').grams, 240); assert.ok(/monk fruit/i.test(first('Monk fruit').name));
assert.deepStrictEqual(first('Shredded zucchini'), { name: 'Zucchini (not shredded)', grams: 124 }); assert.strictEqual(first('Milk of choice').grams, 244);
assert.ok(/^Spices, nutmeg/.test(first('Nutmeg').name)); assert.ok(!/oil|cream|spread/i.test(first('Hazelnuts').name)); assert.ok(!/bread|cake/i.test(first('zucchini').name)); assert.strictEqual(first('Water').name, 'Water'); assert.deepStrictEqual(W.find('Matcha'), []); assert.deepStrictEqual(W.find(''), []); assert.ok(W.find('beans').length <= 5);
assert.deepStrictEqual(W.parse({ grams: '119.6', what: 'Matcha', url: 'https://a.example/x', source: 'Chart' }), { name: 'Matcha', grams: 120, url: 'https://a.example/x', source: 'Chart' });
for (const bad of [null, { grams: 0, url: 'https://a.example' }, { grams: 5000, url: 'https://a.example' }, { grams: 100, url: 'javascript:alert(1)' }, { grams: 100 }]) assert.strictEqual(W.parse(bad), null);
(async () => {
  let sent; const reply = o => async (u, q) => { sent = JSON.parse(q.body); return { ok: true, json: async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(o) }] }) }; };
  assert.strictEqual((await W.ask(' Matcha  powder ', { apiKey: 'k', model: 'm', fetchImpl: reply({ grams: 100, what: 'Matcha', url: 'https://a.example/x', source: 'Chart' }) })).grams, 100); assert.ok(sent.messages[0].content.includes('Ingredient: Matcha powder\n')); assert.strictEqual(sent.tools[0].name, 'web_search');
  await assert.rejects(W.ask('', { apiKey: 'k' }), /Name the ingredient/); await assert.rejects(W.ask('Matcha', {}), /API key/);
  console.log('weight tests passed');
})();
