/** The daily log, and the Subject link every section has. No website needed:  node test/daily.js */
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-daily-'));
const put = (f, s) => { fs.mkdirSync(path.dirname(path.join(tmp, f)), { recursive: true }); fs.writeFileSync(path.join(tmp, f), s); };
put('_config.yml', 'title: T\n');
put('_learning-logs/kung-fu.md', '---\ntitle: "Kung Fu"\ndomain: Martial Arts\nstatus: in-progress\nrhythm: [stances, forms]\n---\n');
put('_learning-logs/stance.md', '---\ntitle: "Stance"\nparent: kung-fu\n---\n');
put('_tutorials/smoothie.md', '---\ntitle: "Smoothie"\nlayout: recipe\nskill: kung-fu\n---\n');
Object.assign(process.env, { JEKYLL_REPO: tmp, STUDIO_CONFIG: path.join(tmp, 'c.json'), STUDIO_TEMPLATES: path.join(tmp, 't.json') });

const { COLLECTIONS } = require('../lib/schemas'), app = require('../server');
(async () => {
  const srv = app.listen(0, '127.0.0.1'); await new Promise(r => srv.once('listening', r));
  const call = async (p, body, method = body ? 'PUT' : 'GET') => {
    const r = await fetch(`http://127.0.0.1:${srv.address().port}${p}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    return { status: r.status, ...(await r.json()) };
  };
  const day = '/api/daily/2026-12-30', file = path.join(tmp, '_data/daily/2026-12-30.json');

  let r = await call('/api/daily');
  assert.deepStrictEqual(r.days, []); assert.deepStrictEqual(Object.keys(r.skills), ['kung-fu'], 'leaves are not subjects'); assert.deepStrictEqual(r.skills['kung-fu'].rhythm, ['stances', 'forms']);

  // only what was filled in is kept
  r = await call(day, { skills: { 'kung-fu': { did: ['stances', ' stances ', ''], minutes: '40', note: ' Low\n stance ', private: true }, math: { did: [], minutes: '', note: '', private: true } }, mtime: null });
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { skills: { 'kung-fu': { did: ['stances'], minutes: 40, note: 'Low stance', private: true } } });
  assert.deepStrictEqual((await call('/api/daily')).days, [{ date: '2026-12-30', skills: ['kung-fu'], minutes: 40 }]);

  // a day changed elsewhere is not overwritten by accident
  assert.strictEqual((await call(day, { skills: {}, mtime: null })).status, 409);
  assert.strictEqual((await call(day, { skills: { 'kung-fu': { minutes: 5 } }, mtime: null, force: true })).status, 200);

  for (const bad of [{ minutes: 'x' }, { minutes: -1 }, { minutes: 2.5 }, { minutes: 2000 }, { note: 'x'.repeat(501) }]) assert.strictEqual((await call(day, { skills: { 'kung-fu': bad }, force: true })).status, 400);
  for (const p of ['2026-02-30', 'nope', '..%2f..%2fx']) assert.strictEqual((await call('/api/daily/' + p, { skills: {} })).status, 400);
  assert.strictEqual((await call(day, { skills: { '../x': { minutes: 5 } }, force: true })).status, 400);

  // an emptied day goes away
  assert.strictEqual((await call(day, { skills: {}, force: true })).mtime, null); assert.ok(!fs.existsSync(file));

  // every section can link to a subject, but only leaves and recipes start on the last one used
  for (const [coll, kind] of [['library', 'default'], ['discoveries', 'default'], ['explorations', 'default'], ['explorations', 'recipe'], ['field-notes', 'default'], ['emblems', 'badge']]) {
    const fd = COLLECTIONS.find(c => c.id === coll).kinds[kind].fields.find(f => f.key === 'skill');
    assert.strictEqual(fd.type, 'ref', coll); assert.strictEqual(!!fd.inherits, kind === 'recipe', coll);
    assert.deepStrictEqual((await call('/api/c/' + coll)).skills, ['kung-fu'], coll);
  }
  assert.deepStrictEqual((await call('/api/c/explorations')).suggestions.skill, ['kung-fu']);
  r = await call('/api/c/discoveries', { kind: 'default', values: { title: 'Chan', skill: 'kung-fu' }, body: 'x' }, 'POST');
  assert.match(fs.readFileSync(path.join(tmp, '_deep-dives', r.slug + '.md'), 'utf8'), /^skill: kung-fu$/m);

  // a field note can go in a notebook for any domain in the Garden
  const nb = (await call('/api/c/field-notes')).suggestions.platform;
  assert.strictEqual(nb[0], 'Martial Arts'); assert.ok(nb.includes('HackTheBox')); assert.strictEqual(new Set(nb).size, nb.length);

  // guides point only to kinds that exist
  const kinds = COLLECTIONS.flatMap(c => Object.values(c.kinds)), names = new Set([...kinds.map(k => k.label), 'Daily log', 'Journal']);
  for (const k of kinds) { assert.ok(k.guide && k.guide.put, k.label); for (const [, where] of k.guide.not || []) assert.ok(names.has(where), where); }

  srv.close(); fs.rmSync(tmp, { recursive: true, force: true });
  console.log('daily log tests passed');
})().catch(e => { console.error(e); process.exit(1); });
