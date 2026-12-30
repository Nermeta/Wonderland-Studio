/** The travel journal, and that it stays out of the website's folder. No website needed:  node test/journal.js */
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-journal-')), site = path.join(tmp, 'site'), own = path.join(tmp, 'studio');
fs.mkdirSync(site); fs.mkdirSync(own); fs.writeFileSync(path.join(site, '_config.yml'), 'title: T\n');
Object.assign(process.env, { JEKYLL_REPO: site, STUDIO_CONFIG: path.join(own, 'config.json'), STUDIO_TEMPLATES: path.join(own, 't.json') });

const { COLLECTIONS } = require('../lib/schemas'), app = require('../server'), file = path.join(own, 'journal.json');
(async () => {
  const srv = app.listen(0, '127.0.0.1'); await new Promise(r => srv.once('listening', r));
  const call = async (method, p, body) => {
    const r = await fetch(`http://127.0.0.1:${srv.address().port}/api/${p}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    return { status: r.status, ...(await r.json()) };
  };
  const trip = 'trip-0001', note = { id: 'note-0001', trip, at: '2027-04-02T18:30', kind: 'surprise', text: ' The hall was silent \r\n\r\nat noon ' };

  let r = await call('GET', 'journal'); assert.deepStrictEqual(r.trips, []); assert.strictEqual(r.kinds.length, 4); assert.ok(!fs.existsSync(file), 'looking makes no file');
  assert.strictEqual((await call('POST', 'journal/notes', note)).status, 404, 'a note needs its trip');
  await call('POST', 'journal/trips', { id: trip, name: ' Roots  of Shaolin ' });
  await call('POST', 'journal/notes', note); r = await call('POST', 'journal/notes', note);
  assert.deepStrictEqual(r.notes, [{ ...note, text: 'The hall was silent \n\nat noon' }], 'sent twice, kept once'); assert.strictEqual(r.trips[0].name, 'Roots of Shaolin');

  for (const bad of [{ id: 'x' }, { id: 'note-0002', text: '  ' }, { id: 'note-0002', kind: 'nope' }, { id: 'note-0002', at: 'today' }, { id: 'note-0002', text: 'x'.repeat(10001) }]) assert.strictEqual((await call('POST', 'journal/notes', { ...note, ...bad })).status, 400);
  r = await call('PUT', 'journal/notes/note-0001', { text: 'Quiet', kind: 'found' }); assert.strictEqual(r.notes[0].text + r.notes[0].kind, 'Quietfound');
  r = await call('PUT', 'journal/trips/' + trip, { done: true }); assert.strictEqual(r.trips[0].done, true);
  assert.strictEqual((await call('DELETE', 'journal/trips/' + trip)).status, 400, 'a trip with notes stays');

  // pins
  const pin = { id: 'pin-00001', at: note.at, kind: 'favorite', name: 'Noodles', note: '', lat: 34.5, lng: -112.9, trip, date: '2019-05-04' };
  await call('POST', 'journal/pins', pin); r = await call('POST', 'journal/pins', pin); assert.deepStrictEqual(r.pins, [pin], 'sent twice, kept once');
  for (const bad of [{ lat: 91 }, { lng: '5' }, { lat: null }, { kind: 'x' }, { name: ' ' }, { date: '2027-02-30' }, { date: 'May' }]) assert.strictEqual((await call('POST', 'journal/pins', { ...pin, id: 'pin-00002', ...bad })).status, 400, JSON.stringify(bad));
  r = await call('PUT', 'journal/pins/pin-00001', { name: 'Best noodles' }); assert.deepStrictEqual(r.pins, [{ ...pin, name: 'Best noodles' }]);

  r = await call('PUT', 'journal/pins/pin-00001', { date: '' }); assert.strictEqual(r.pins[0].date, '', 'a date is optional');

  // nothing private reaches the website's folder
  assert.deepStrictEqual(fs.readdirSync(site), ['_config.yml']); assert.ok(fs.readFileSync(file, 'utf8').includes('Quiet'));

  // an update replaces the program, not the journal: a fresh copy, set up the way cloud/deploy.sh does, finds the same notes
  const { execFileSync } = require('child_process'), copy = path.join(tmp, 'new-version'), root = path.join(__dirname, '..');
  for (const d of ['lib', 'public', 'server.js', 'package.json']) fs.cpSync(path.join(root, d), path.join(copy, d), { recursive: true });
  fs.symlinkSync(path.join(root, 'node_modules'), path.join(copy, 'node_modules'));
  const seen = execFileSync(process.execPath, ['-e', `const s = require('./server').listen(0, '127.0.0.1', async () => { console.log(await (await fetch('http://127.0.0.1:' + s.address().port + '/api/journal')).text()); process.exit(); })`], { cwd: copy, encoding: 'utf8' });
  assert.strictEqual(JSON.parse(seen).notes[0].text, 'Quiet', 'notes survive an update');
  assert.match(fs.readFileSync(path.join(root, 'cloud/deploy.sh'), 'utf8'), /mount-path=\/state"[\s\S]*STUDIO_CONFIG=\/state\/config\.json/, 'online, that folder is the private bucket');

  // a damaged journal is reported and left alone
  const good = fs.readFileSync(file, 'utf8'); fs.writeFileSync(file, good.slice(0, 40));
  assert.strictEqual((await call('POST', 'journal/trips', { id: 'trip-0002', name: 'B' })).status, 500); assert.strictEqual(fs.readFileSync(file, 'utf8'), good.slice(0, 40));
  fs.writeFileSync(file, good);
  await call('DELETE', 'journal/notes/note-0001'); r = await call('DELETE', 'journal/trips/' + trip); assert.deepStrictEqual([r.trips, r.notes], [[], []]);
  assert.strictEqual(r.pins[0].trip, '', 'its pins stay'); r = await call('DELETE', 'journal/pins/pin-00001'); assert.deepStrictEqual(r.pins, []);
  fs.writeFileSync(file, '{"trips":[],"notes":[]}'); assert.deepStrictEqual((await call('GET', 'journal')).pins, [], 'a journal from before the map still opens');

  // journeys, and choosing one elsewhere
  assert.deepStrictEqual((await call('GET', 'c/field-notes')).journeys, []);
  assert.strictEqual((await call('POST', 'c/journeys', { kind: 'default', values: { title: 'Roots', region: '', season: 'spring', year: '2027' }, body: 'x' })).status, 400, 'a region is required');
  r = await call('POST', 'c/journeys', { kind: 'default', values: { title: 'Roots', region: 'Central China', season: 'spring', year: '2027', subjects: ['kung-fu'] }, body: 'x' });
  const text = fs.readFileSync(path.join(site, '_journeys', r.slug + '.md'), 'utf8');
  for (const l of ['type: journey', 'season: spring', 'year: 2027', 'region: Central China']) assert.ok(text.includes(l), l); assert.ok(!/^date:/m.test(text), 'no exact date');
  assert.deepStrictEqual((await call('GET', 'c/field-notes')).journeys, [{ slug: 'roots', title: 'Roots' }]);
  for (const id of ['library', 'discoveries', 'explorations', 'field-notes', 'chronicles']) assert.ok(Object.values(COLLECTIONS.find(c => c.id === id).kinds).some(k => k.fields.some(f => f.key === 'journey')), id);

  const { date: _, ...undated } = pin; fs.writeFileSync(file, JSON.stringify({ trips: [], notes: [], pins: [undated, { ...undated, id: 'pin-00003', kind: 'want' }] }));
  assert.deepStrictEqual((await call('GET', 'journal')).pins.map(p => p.date), ['2027-04-02', ''], 'older pins take the day they were made');

  srv.close(); fs.rmSync(tmp, { recursive: true, force: true });
  console.log('journal tests passed');
})().catch(e => { console.error(e); process.exit(1); });
