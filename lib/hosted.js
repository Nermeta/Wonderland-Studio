/**
 * Online mode (STUDIO_HOSTED=1): the Studio on Google Cloud Run behind Google sign-in (IAP).
 *
 *  - Every request must carry IAP's signed header, issued for this service, for an allowed email.
 *    IAP already checks this; verifying again means a misconfigured service stays shut.
 *  - Cloud Run's disk is wiped whenever the Studio goes to sleep, so the whole site folder (drafts,
 *    branches, trash) is archived to STUDIO_STATE_DIR, a private bucket, before a change is confirmed.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const JWKS_URL = 'https://www.gstatic.com/iap/verify/public_key-jwk';
const ISSUER = 'https://cloud.google.com/iap';
const SKEW = 30; // seconds
const CHANGES_SITE = /^\/(c|badges|git|publish|site-config|conversions|daily)(\/|$)/;

const fail = (status, message) => Object.assign(new Error(message), { status });

function settings(env = process.env) {
  const cfg = {
    audience: env.STUDIO_IAP_AUDIENCE || '',
    emails: String(env.STUDIO_ALLOWED_EMAILS || '').split(/[\s,]+/).filter(Boolean).map(e => e.toLowerCase()),
    stateDir: env.STUDIO_STATE_DIR || '',
    tokenSecret: env.STUDIO_TOKEN_SECRET || '', // projects/N/secrets/NAME
    remote: env.SITE_REMOTE || 'https://github.com/Nermeta/nermeta.github.io'
  };
  const missing = [['STUDIO_IAP_AUDIENCE', cfg.audience], ['STUDIO_ALLOWED_EMAILS', cfg.emails.length], ['STUDIO_STATE_DIR', cfg.stateDir], ['STUDIO_TOKEN_SECRET', cfg.tokenSecret]]
    .filter(([, v]) => !v).map(([k]) => k);
  if (missing.length) throw new Error(`Online mode needs ${missing.join(', ')}. Use cloud/deploy.sh to set them.`);
  return cfg;
}

// ---------- sign-in ----------
let keys = new Map(), keysAt = 0;
async function keyFor(kid) {
  const age = Date.now() - keysAt;
  if (age > 3600e3 || (!keys.has(kid) && age > 60e3)) { // Google rotates these; an unknown id refetches at most once a minute
    const r = await fetch(JWKS_URL, { signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw fail(503, 'Could not load Google’s sign-in keys. Try again in a minute.');
    keys = new Map((await r.json()).keys.map(k => [k.kid, crypto.createPublicKey({ key: k, format: 'jwk' })]));
    keysAt = Date.now();
  }
  return keys.get(kid);
}

async function verify(token, cfg) {
  const denied = () => fail(403, 'Not signed in.');
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw denied();
  let head, claims;
  try { [head, claims] = parts.slice(0, 2).map(p => JSON.parse(Buffer.from(p, 'base64url').toString('utf8'))); } catch { throw denied(); }
  if (!head || !claims || head.alg !== 'ES256') throw denied();
  const key = await keyFor(head.kid);
  if (!key || !crypto.verify('sha256', Buffer.from(`${parts[0]}.${parts[1]}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(parts[2], 'base64url'))) throw denied();
  const now = Date.now() / 1000;
  if (claims.iss !== ISSUER || claims.aud !== cfg.audience || !(claims.exp > now - SKEW) || !(claims.iat < now + SKEW)) throw denied();
  const email = String(claims.email || '').toLowerCase();
  if (!cfg.emails.includes(email)) throw fail(403, 'This Google account is not allowed to use the Studio.');
  return email;
}

/** Runs before everything else, static files included. */
const guard = cfg => (req, res, next) => {
  res.set({ 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin' });
  verify(req.get('x-goog-iap-jwt-assertion'), cfg).then(email => {
    if (!['GET', 'HEAD'].includes(req.method)) { // another website must not be able to act as you
      let from = '';
      try { from = new URL(req.get('origin')).host; } catch { /* missing or "null" */ }
      if (!from || from !== req.get('host')) throw fail(403, 'Cross-origin request blocked.');
    }
    req.studioUser = email;
    next();
  }).catch(next);
};

// ---------- git sign-in ----------
/** git asks this helper for GITHUB_TOKEN when it needs it, so the token is never in a URL, a command line or .git/config. */
function useGithubToken(env = process.env) {
  Object.assign(env, {
    GIT_CONFIG_COUNT: '2',
    GIT_CONFIG_KEY_0: 'credential.https://github.com.helper',
    GIT_CONFIG_VALUE_0: '!f() { test "$1" = get && echo username=x-access-token && echo "password=$GITHUB_TOKEN"; }; f',
    GIT_CONFIG_KEY_1: 'gc.auto', GIT_CONFIG_VALUE_1: '0',
    GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0'
  });
}

// ---------- keeping work ----------
const run = (cmd, args, opts = {}) => new Promise((resolve, reject) =>
  execFile(cmd, args, { timeout: 90000, maxBuffer: 10 * 1024 * 1024, ...opts }, (err, out, stderr) =>
    (err ? reject(new Error((stderr || err.message).trim())) : resolve(out))));

function store(repo, cfg) {
  const saved = path.join(cfg.stateDir, 'site.tar.gz');
  const tmp = repo + '.tar.gz';

  /** Bring back the saved site folder, or clone the site the first time. */
  async function restore() {
    if (!fs.existsSync(cfg.stateDir)) throw new Error(`Storage folder ${cfg.stateDir} is not there.`);
    fs.rmSync(repo, { recursive: true, force: true });
    if (fs.existsSync(saved)) {
      // If this fails, stop: starting from a fresh clone would overwrite the drafts in storage.
      fs.mkdirSync(repo, { recursive: true });
      await run('tar', ['-xzf', saved, '-C', repo]);
      await run('git', ['fetch', '--prune', 'origin'], { cwd: repo, timeout: 20000 }).catch(e => console.error('Fetch at start failed: ' + e.message));
      return 'restored';
    }
    await run('git', ['clone', cfg.remote, repo]);
    await save();
    return 'cloned';
  }

  async function save() {
    // posix format keeps sub-second file times, which the "changed since you opened it" check compares
    await run('tar', ['--format=posix', '-czf', tmp, '-C', repo, '.']);
    // A bucket object only replaces the old one once the file closes, so an interrupted write keeps the last good copy.
    await fs.promises.writeFile(saved, await fs.promises.readFile(tmp));
  }

  /** One change at a time, and each is in storage before the browser hears it worked. */
  let queue = Promise.resolve();
  function keep(req, res, next) {
    if (['GET', 'HEAD'].includes(req.method) || !CHANGES_SITE.test(req.path)) return next();
    const turn = queue;
    let done;
    queue = new Promise(r => { done = r; });
    turn.then(() => {
      if (res.destroyed) return done(); // the browser gave up while waiting
      const send = res.json.bind(res);
      res.json = body => {
        res.json = send;
        // every API route ends in res.json, so the next change waits for this one to be stored even if the browser leaves
        save().then(() => send(body), e => {
          console.error('Saving to storage failed: ' + e.message);
          res.status(500); send({ error: 'The change was made but could not be stored, so it may be lost. Keep this tab open and save again.' });
        }).finally(done);
        return res;
      };
      next();
    });
  }
  return { restore, save, keep };
}

module.exports = { settings, verify, guard, useGithubToken, store };
