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
const realFetch = global.fetch;
global.fetch = (url, o) => (String(url).startsWith('https://www.gstatic.com/iap/')
  ? Promise.resolve(new Response(JSON.stringify({ keys: [{ ...good.publicKey.export({ format: 'jwk' }), kid: 'k' }] }))) : realFetch(url, o));
const now = Math.floor(Date.now() / 1000), b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const token = (claims = {}, { key = good.privateKey, head = {} } = {}) => {
  const d = `${b64({ alg: 'ES256', kid: 'k', ...head })}.${b64({ iss: 'https://cloud.google.com/iap', aud: AUD, iat: now, exp: now + 600, email: 'me@example.com', ...claims })}`;
  return `${d}.${crypto.sign('sha256', Buffer.from(d), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
};

const env = { STUDIO_HOSTED: '1', STUDIO_IAP_AUDIENCE: AUD, STUDIO_ALLOWED_EMAILS: 'Me@example.com', STUDIO_STATE_DIR: state, SITE_REMOTE: origin,
  JEKYLL_REPO: path.join(tmp, 'site'), STUDIO_CONFIG: path.join(state, 'config.json'), STUDIO_TEMPLATES: path.join(state, 'templates.json'), GITHUB_TOKEN: 'tok-123' };
const H = require('../lib/hosted');
for (const k of ['STUDIO_IAP_AUDIENCE', 'STUDIO_ALLOWED_EMAILS', 'STUDIO_STATE_DIR']) assert.throws(() => H.settings({ ...env, [k]: '' }), new RegExp(k), 'refuses to start without ' + k);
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
  assert.strictEqual((await call('/api/site/start', { method: 'POST', body: {} })).status, 400);

  srv.close(); fs.rmSync(tmp, { recursive: true, force: true });
  console.log('online mode tests passed');
})().catch(e => { console.error(e); process.exit(1); });
