/** Online mode: who gets in, and whether work survives a restart. Uses a throwaway site and a stand-in for Google's keys. */
const assert = require('assert'), crypto = require('crypto'), fs = require('fs'), os = require('os'), path = require('path');
const { execFileSync } = require('child_process');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-hosted-'));
const g = (args, cwd) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd, stdio: 'pipe' }).toString();
const origin = path.join(tmp, 'origin'), state = path.join(tmp, 'state'), AUD = '/projects/1/locations/r/services/s';
fs.mkdirSync(path.join(origin, '_book-reviews'), { recursive: true }); fs.mkdirSync(state);
fs.writeFileSync(path.join(origin, '_config.yml'), 'title: T\n');
fs.writeFileSync(path.join(origin, '_book-reviews', 'one.md'), '---\ntitle: "One"\n---\n\nHello\n');
g(['init', '-q', '-b', 'main'], origin); g(['add', '.'], origin); g(['commit', '-qm', 'x'], origin);

const good = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }), bad = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
const realFetch = global.fetch, gh = { pulls: [], status: 200, seen: [] };
const github = (url, o) => {
  if (gh.token) return gh.token(url, o); // while testing a new token
  gh.seen.push({ url, auth: o.headers.Authorization });
  if (gh.status !== 200) return new Response('{"message":"no"}', { status: gh.status });
  if (o.method === 'GET') return new Response(JSON.stringify(gh.pulls));
  const b = JSON.parse(o.body), p = { number: 7, html_url: 'https://github.com/o/r/pull/7', title: b.title, state: 'open', merged_at: null, head: { sha: g(['rev-parse', b.head], origin).trim() }, sent: b };
  gh.pulls = [p]; return new Response(JSON.stringify(p), { status: 201 });
};
const vault = { ok: true, saved: [] };
const google = (url, o) => {
  if (url.startsWith('http://metadata.google.internal/')) return new Response('{"access_token":"g"}');
  if (!vault.ok) return new Response('{}', { status: 403 });
  assert.strictEqual(url, 'https://secretmanager.googleapis.com/v1/projects/1/secrets/t:addVersion'); assert.strictEqual(o.headers.Authorization, 'Bearer g');
  vault.saved.push(Buffer.from(JSON.parse(o.body).payload.data, 'base64').toString()); return new Response('{}');
};
global.fetch = (url, o) => (/^http:\/\/metadata|^https:\/\/secretmanager/.test(url) ? Promise.resolve(google(url, o)) : String(url).startsWith('https://api.github.com/') ? Promise.resolve(github(url, o)) : (String(url).startsWith('https://www.gstatic.com/iap/')
  ? Promise.resolve(new Response(JSON.stringify({ keys: [{ ...good.publicKey.export({ format: 'jwk' }), kid: 'k' }] }))) : realFetch(url, o)));
const now = Math.floor(Date.now() / 1000), b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const token = (claims = {}, { key = good.privateKey, head = {} } = {}) => {
  const d = `${b64({ alg: 'ES256', kid: 'k', ...head })}.${b64({ iss: 'https://cloud.google.com/iap', aud: AUD, iat: now, exp: now + 600, email: 'me@example.com', ...claims })}`;
  return `${d}.${crypto.sign('sha256', Buffer.from(d), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
};

const env = { STUDIO_HOSTED: '1', STUDIO_IAP_AUDIENCE: AUD, STUDIO_ALLOWED_EMAILS: 'Me@example.com', STUDIO_STATE_DIR: state, STUDIO_TOKEN_SECRET: 'projects/1/secrets/t', SITE_REMOTE: origin,
  JEKYLL_REPO: path.join(tmp, 'site'), STUDIO_CONFIG: path.join(state, 'config.json'), STUDIO_TEMPLATES: path.join(state, 'templates.json'), GITHUB_TOKEN: 'tok-123' };
const H = require('../lib/hosted');
for (const k of ['STUDIO_IAP_AUDIENCE', 'STUDIO_ALLOWED_EMAILS', 'STUDIO_STATE_DIR', 'STUDIO_TOKEN_SECRET']) assert.throws(() => H.settings({ ...env, [k]: '' }), new RegExp(k), 'refuses to start without ' + k);
Object.assign(process.env, env);
const app = require('../server');

(async () => {
  const store = H.store(env.JEKYLL_REPO, H.settings());
  assert.strictEqual(await store.restore(), 'cloned');
  const srv = app.listen(0, '127.0.0.1'); await new Promise(r => srv.once('listening', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const call = async (p, { method = 'GET', body, tok = token(), from = base } = {}) => {
    const r = await realFetch(base + p, { method, headers: { ...(tok && { 'x-goog-iap-jwt-assertion': tok }), ...(from && { origin: from }), 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    return { status: r.status, body: await r.json().catch(() => null) };
  };

  // who gets in
  const no = { 'no header': '', 'not a token': 'a.b.c', 'wrong signer': token({}, { key: bad.privateKey }), 'alg none': token({}, { head: { alg: 'none' } }), 'unknown key': token({}, { head: { kid: 'zz' } }),
    'other service': token({ aud: AUD + 'x' }), 'other issuer': token({ iss: 'https://evil.example' }), expired: token({ exp: now - 60 }), 'no expiry': token({ exp: undefined }), 'someone else': token({ email: 'you@example.com' }), 'no email': token({ email: undefined }) };
  for (const [why, tok] of Object.entries(no)) for (const p of ['/', '/app.js', '/media/x.png', '/api/schema']) assert.strictEqual((await call(p, { tok })).status, 403, `${why} on ${p}`);
  assert.strictEqual((await call('/')).status, 200);
  assert.strictEqual((await call('/api/settings')).body.info.hosted.user, 'me@example.com');
  for (const from of ['https://evil.example', 'null', '']) assert.strictEqual((await call('/api/c/library', { method: 'POST', body: { values: { title: 'Evil' } }, from })).status, 403, 'blocks writes from ' + from);

  // work survives a restart, including uncommitted drafts, branches and file times
  assert.strictEqual((await call('/api/git/branch', { method: 'POST', body: { name: 'studio/a', create: true } })).status, 200);
  const made = await Promise.all(['Two', 'Three', 'Four'].map(title => call('/api/c/library', { method: 'POST', body: { values: { title }, body: 'Draft ' + title } })));
  made.forEach(m => assert.strictEqual(m.status, 201, JSON.stringify(m.body)));
  const opened = (await call('/api/c/library/two')).body;
  assert.strictEqual(await store.restore(), 'restored');
  const after = (await call('/api/c/library/two')).body;
  assert.strictEqual(after.body, 'Draft Two'); assert.strictEqual((await call('/api/git')).body.branch, 'studio/a');
  assert.strictEqual((await call('/api/git')).body.changes.length, 3);
  assert.strictEqual((await call('/api/c/library/two', { method: 'PUT', body: { values: opened.values, body: 'Edited', mtime: opened.mtime } })).status, 200, 'a tab left open across a restart can still save');

  // so do the weights you keep, even when nothing else is saved after them
  assert.strictEqual((await call('/api/conversions', { method: 'PUT', body: { weights: { 'Oat flour': '1 cup = 92 g' }, units: {} } })).status, 200);
  assert.strictEqual(await store.restore(), 'restored'); assert.strictEqual((await call('/api/conversions')).body.weights['Oat flour'], '1 cup = 92 g');
  assert.strictEqual((await call('/api/conversions', { method: 'PUT', body: { weights: {}, units: {} } })).status, 200); fs.rmSync(path.join(env.JEKYLL_REPO, '_data/conversions.json'), { force: true });

  // a failed store is reported, and a damaged archive never falls back to a fresh clone
  const archive = path.join(state, 'site.tar.gz');
  fs.renameSync(archive, archive + '.ok'); fs.mkdirSync(archive);
  const err = await call('/api/c/library/two', { method: 'PUT', body: { values: opened.values, body: 'Again' } });
  assert.strictEqual(err.status, 500); assert.match(err.body.error, /could not be stored/);
  fs.rmdirSync(archive); fs.writeFileSync(archive, 'junk');
  await assert.rejects(store.restore()); assert.strictEqual(fs.readFileSync(archive, 'utf8'), 'junk');

  // the token reaches git only through the helper
  const cred = execFileSync('git', ['credential', 'fill'], { input: 'protocol=https\nhost=github.com\n\n' }).toString();
  assert.match(cred, /username=x-access-token\npassword=tok-123/);
  fs.renameSync(archive + '.ok', archive); await store.restore();
  assert.ok(!fs.readFileSync(path.join(env.JEKYLL_REPO, '.git', 'config'), 'utf8').includes('tok-123'));
  assert.strictEqual((await call('/api/quit', { method: 'POST', body: {} })).status, 400);
  for (const p of ['/site-preview/', '/api/cover/9780770436193']) assert.strictEqual((await call(p, { tok: '' })).status, 403, 'preview and covers are private');
  assert.strictEqual((await call('/api/site/start', { method: 'POST', body: {} })).status, 400);

  // pull requests: a github.com address that really goes to the throwaway site
  const site = env.JEKYLL_REPO, post = (p, body = {}) => call(p, { method: 'POST', body });
  g(['remote', 'set-url', 'origin', 'https://github.com/o/r'], site); g(['config', `url.${origin}.insteadOf`, 'https://github.com/o/r'], site);
  g(['config', 'user.name', 't'], site); g(['config', 'user.email', 't@example.com'], site);
  assert.strictEqual((await call('/api/git/pr')).body.canCreate, false, 'not pushed yet');
  const commitAll = async message => { const paths = (await call('/api/git')).body.changes.map(x => x.path); assert.strictEqual((await post('/api/git/commit', { message, paths })).status, 200); };
  await commitAll('Add reviews');
  assert.strictEqual((await post('/api/git/push')).status, 200);
  let d = (await call('/api/git/pr')).body;
  assert.deepStrictEqual([d.pr, d.canCreate, d.title], [null, true, 'Add reviews']);
  assert.strictEqual((await post('/api/git/pr', { title: ' ' })).status, 400);
  gh.status = 403; assert.match((await post('/api/git/pr', { title: 'T' })).body.error, /Pull requests: Read and write/); gh.status = 200;
  const pr = await post('/api/git/pr', { title: 'My reviews', body: 'Why' });
  assert.strictEqual(pr.status, 201, JSON.stringify(pr.body)); assert.strictEqual(pr.body.pr.number, 7);
  assert.deepStrictEqual(gh.pulls[0].sent, { title: 'My reviews', body: 'Why', head: 'studio/a', base: 'main' });
  assert.ok(gh.seen.every(x => x.auth === 'Bearer tok-123' && x.url.startsWith('https://api.github.com/repos/o/r/pulls')));
  assert.strictEqual((await post('/api/git/pr', { title: 'Again' })).status, 409);
  gh.pulls[0].merged_at = 'x'; gh.pulls[0].state = 'closed';
  d = (await call('/api/git/pr')).body; assert.deepStrictEqual([d.pr.state, d.canCreate], ['MERGED', false]);
  await post('/api/c/library', { values: { title: 'Five' } });
  await commitAll('Add five');
  assert.match((await post('/api/git/pr', { title: 'Five' })).body.error, /push everything first/);
  await post('/api/git/push'); assert.strictEqual((await call('/api/git/pr')).body.canCreate, true, 'new commits after a merge can go in a new one');
  // a new token is tested, then stored, then used; a bad one changes nothing
  const NEW = 'github_pat_' + 'a'.repeat(40), put = (token = NEW) => call('/api/settings/github-token', { method: 'PUT', body: { token } });
  let can = { refs: 422, pulls: 422 };
  gh.token = (url, o) => (o.method === 'GET' ? new Response('{}', { headers: { 'github-authentication-token-expiration': '2027-03-28 16:00:00 UTC' } })
    : new Response('{}', { status: url.endsWith('/git/refs') ? can.refs : can.pulls }));
  const info = (await call('/api/settings/github-token')).body;
  assert.strictEqual(info.expires, '2027-03-28'); assert.strictEqual(info.ok, true);
  const q = new URL(info.link).searchParams; assert.deepStrictEqual([q.get('target_name'), q.get('contents'), q.get('pull_requests')], ['o', 'write', 'write']);
  assert.ok(q.get('name').length <= 40);
  assert.strictEqual((await put('ghp_x')).status, 400);
  can = { refs: 403, pulls: 422 }; assert.match((await put()).body.error, /Contents: Read and write/);
  can = { refs: 422, pulls: 403 }; assert.match((await put()).body.error, /Pull requests: Read and write/);
  can = { refs: 401, pulls: 401 }; assert.match((await put()).body.error, /does not recognise/);
  can = { refs: 422, pulls: 422 }; vault.ok = false; assert.match((await put()).body.error, /old one is still in use/);
  assert.strictEqual(process.env.GITHUB_TOKEN, 'tok-123'); assert.deepStrictEqual(vault.saved, []);
  vault.ok = true; const ok = await put(); assert.strictEqual(ok.status, 200, JSON.stringify(ok.body));
  assert.deepStrictEqual(vault.saved, [NEW]); assert.strictEqual(process.env.GITHUB_TOKEN, NEW); assert.ok(!JSON.stringify(ok.body).includes(NEW));

  assert.ok(!JSON.stringify((await call('/api/settings')).body).includes('tok-123'));

  srv.close(); fs.rmSync(tmp, { recursive: true, force: true });
  console.log('online mode tests passed');
})().catch(e => { console.error(e); process.exit(1); });
