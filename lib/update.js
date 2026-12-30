/**
 * "Update Studio", online only. The Studio can't install anything itself: it may only start one Cloud Run job, made by
 * cloud/deploy.sh, that puts the newest published version online (cloud/self-update.sh). It can't change what that job does.
 */
const { execFile } = require('child_process');
const REMOTE = 'https://github.com/Nermeta/Wonderland-Studio', BRANCH = 'studio-online';
const fail = (status, message) => Object.assign(new Error(message), { status });
const CONSOLE = 'Run “bash cloud/update.sh” in Cloud Shell once.';

const newest = () => new Promise((ok, no) => execFile('git', ['ls-remote', REMOTE, 'refs/heads/' + BRANCH], { timeout: 20000 }, (e, out) => {
  const sha = String(out || '').split(/\s/)[0];
  if (e || !/^[0-9a-f]{40}$/.test(sha)) no(fail(502, 'Could not check GitHub for a newer version. Try again in a minute.')); else ok(sha);
}));
/** The number in cloud/setup.txt goes up when an update also changes the Google setup, which only the console can do. */
async function setupOf(sha) {
  const r = await fetch(`https://raw.githubusercontent.com/Nermeta/Wonderland-Studio/${sha}/cloud/setup.txt`, { signal: AbortSignal.timeout(15000) }).catch(() => null);
  if (!r || !r.ok) throw fail(502, 'Could not check GitHub for a newer version. Try again in a minute.');
  return (await r.text()).trim();
}
async function google(method, path) {
  try {
    const m = await fetch('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token', { headers: { 'Metadata-Flavor': 'Google' }, signal: AbortSignal.timeout(5000) });
    if (!m.ok) throw new Error(`sign-in ${m.status}`);
    const r = await fetch(`https://run.googleapis.com/v2/${path}`, { method, signal: AbortSignal.timeout(20000), headers: { Authorization: `Bearer ${(await m.json()).access_token}`, 'Content-Type': 'application/json' }, ...(method === 'POST' && { body: '{}' }) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } catch (e) { throw fail(502, `Google did not answer the way it should (${e.message}).`); }
}

const make = (env = process.env) => {
  const job = env.STUDIO_UPDATE_JOB || '', version = env.STUDIO_VERSION || '';
  /** running, failed or idle. A failed update leaves the version you have in place. */
  async function state() {
    const e = (await google('GET', job)).latestCreatedExecution;
    if (!e) return 'idle';
    if (!e.completionTime && !/SUCCEEDED|FAILED|CANCELLED/.test(e.completionStatus || '')) return 'running';
    return /FAILED|CANCELLED/.test(e.completionStatus || '') ? 'failed' : 'idle';
  }
  async function check() {
    if (!job) return { version, ready: false, note: `This button needs a one-time setup. ${CONSOLE}` };
    const [sha, now] = await Promise.all([newest(), state()]);
    const out = { version, ready: true, newest: sha, available: sha !== version, state: now };
    if (out.available && (await setupOf(sha)) !== env.STUDIO_SETUP) return { ...out, ready: false, note: `This update also changes the Google setup, so it can’t be installed from here. ${CONSOLE}` };
    return out;
  }
  async function start() {
    const c = await check();
    if (!c.ready) throw fail(400, c.note);
    if (!c.available) throw fail(400, 'You already have the newest version.');
    if (c.state !== 'running') await google('POST', job + ':run');
    return { ...c, state: 'running' };
  }
  return { check, start };
};
module.exports = { make };
