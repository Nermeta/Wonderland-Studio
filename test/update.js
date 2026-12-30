/** The online Studio's update button and the map's place search, with stand-ins for Google, GitHub and OpenStreetMap. */
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-update-')), sha = 'a'.repeat(40);
fs.writeFileSync(path.join(tmp, 'git'), `#!/bin/sh\necho "${sha}\trefs/heads/studio-online"\n`, { mode: 0o755 }); process.env.PATH = tmp + ':' + process.env.PATH;
const seen = [], fake = { setup: '1\n', run: null, status: 200, places: [] };
global.fetch = async (url, o = {}) => {
  url = String(url); seen.push({ url, method: o.method || 'GET', body: o.body, headers: o.headers });
  if (url.startsWith('http://metadata')) return new Response('{"access_token":"g"}');
  if (url.startsWith('https://raw.githubusercontent.com/')) { assert.ok(url.includes(sha)); return new Response(fake.setup); }
  if (url.startsWith('https://run.googleapis.com/')) return new Response(JSON.stringify(o.method === 'POST' ? {} : { latestCreatedExecution: fake.run }), { status: fake.status });
  if (url.startsWith('https://nominatim')) return new Response(JSON.stringify(fake.places));
  throw new Error('unexpected ' + url);
};
const { make } = require('../lib/update'), places = require('../lib/places'), job = 'projects/p/locations/r/jobs/studio-update';
(async () => {
  assert.match((await make({}).check()).note, /one-time setup/); await assert.rejects(make({}).start(), /one-time setup/);
  const old = make({ STUDIO_UPDATE_JOB: job, STUDIO_VERSION: 'b'.repeat(40), STUDIO_SETUP: '1' });
  let u = await old.check(); assert.ok(u.ready && u.available && u.state === 'idle');
  assert.strictEqual((await old.start()).state, 'running');
  const posts = () => seen.filter(s => s.method === 'POST'); assert.deepStrictEqual(posts().map(s => [s.url, s.body]), [[`https://run.googleapis.com/v2/${job}:run`, '{}']]);
  assert.match(u.log, /^https:\/\/console\.cloud\.google\.com\/run\/jobs\/details\/r\/studio-update\/executions\?project=p$/);
  fake.run = { completionStatus: 'EXECUTION_RUNNING', createTime: '2027-01-01T00:00:00Z' }; assert.strictEqual((await old.start()).since, '2027-01-01T00:00:00Z'); assert.strictEqual(posts().length, 1, 'one update at a time');
  fake.run = { completionStatus: 'EXECUTION_FAILED', completionTime: 'x' }; assert.strictEqual((await old.check()).state, 'failed');
  fake.setup = '2\n'; u = await old.check(); assert.ok(!u.ready); assert.match(u.note, /Google setup/); await assert.rejects(old.start(), /Google setup/);
  const same = make({ STUDIO_UPDATE_JOB: job, STUDIO_VERSION: sha, STUDIO_SETUP: '1' }); assert.strictEqual((await same.check()).available, false); await assert.rejects(same.start(), /newest/);
  fake.status = 403; await assert.rejects(old.check(), /HTTP 403/);

  await assert.rejects(places.find({ q: ' ' }), /Type an address/);
  fake.places = [{ name: 'Noodles', display_name: 'Noodles, Kyoto', lat: '35.0', lon: '135.7' }, { name: 'bad', lat: 'x', lon: '1' }];
  assert.deepStrictEqual(await places.find({ q: ' noodles  kyoto ', near: [135.71234, 35.11, 135.8, 34.9] }), [{ name: 'Noodles', where: 'Noodles, Kyoto', lat: 35, lng: 135.7 }]);
  const sent = new URL(seen.pop().url).searchParams; assert.strictEqual(sent.get('q'), 'noodles kyoto'); assert.strictEqual(sent.get('viewbox'), '135.6,35.3,135.9,34.8', 'only a rough area');
  await places.find({ q: 'x', near: [135.7681, 35.0117, 135.7682, 35.0116] }); assert.strictEqual(new URL(seen.pop().url).searchParams.get('viewbox'), '135.6,35.2,135.9,34.9', 'never empty, however close the map');
  const t = Date.now(); await Promise.all([places.find({ q: 'a' }), places.find({ q: 'b' })]); assert.ok(Date.now() - t > 1500, 'no more than one a second');
  fs.rmSync(tmp, { recursive: true, force: true }); console.log('update and place search tests passed');
})().catch(e => { console.error(e); process.exit(1); });
