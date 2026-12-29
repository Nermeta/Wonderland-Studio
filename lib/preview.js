/**
 * The whole website, really built with Jekyll from what is saved in the Studio (drafts included), for your eyes only.
 * It is built from a copy, so nothing is written to the site folder.
 */
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const BASE = '/site-preview';
const SKIP = new Set(['.git', '.studio-trash', '_site', 'node_modules', 'vendor', '.jekyll-cache', '.sass-cache']);

function make({ repo, dir, bundle = 'bundle' }) {
  const src = path.join(dir, 'src'), out = path.join(dir, 'site');

  function run() {
    // The site's own code runs here, so it gets none of the Studio's keys.
    const env = { JEKYLL_ENV: 'production', LANG: 'C.UTF-8', HOME: dir, BUNDLE_GEMFILE: path.join(src, 'Gemfile'), BUNDLE_FROZEN: 'true' };
    for (const k of Object.keys(process.env)) if (/^(PATH|GEM_\w+|BUNDLE_(PATH|APP_CONFIG|SILENCE_ROOT_WARNING)|RUBY\w*)$/.test(k)) env[k] = process.env[k];
    return new Promise((resolve, reject) => execFile(bundle, ['exec', 'jekyll', 'build', '--source', src, '--destination', out, '--baseurl', BASE], { cwd: src, env, timeout: 150000, maxBuffer: 10 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (!err) return resolve();
      const text = `${stdout}\n${stderr}`;
      if (err.code === 'ENOENT') return reject(Object.assign(new Error('Ruby is not installed here, so the site cannot be built.'), { status: 400 }));
      if (/Could not find|GemNotFound|frozen/i.test(text)) return reject(Object.assign(new Error('The website’s Gemfile changed since the Studio was set up. Run cloud/deploy.sh again to update it.'), { status: 400 }));
      const why = text.split('\n').map(l => l.trim()).filter(l => /error|exception|invalid|unknown tag/i.test(l) && !/--trace|^from /.test(l)).slice(0, 2).join(' ').split(src + '/').join('');
      reject(Object.assign(new Error(`The website could not be built: ${why || (err.killed ? 'it took too long.' : 'unknown problem.')}`), { status: 400 }));
    }));
  }

  /** covers: [[isbn as written in the entry, picture path]]; newest(folder) puts the live site's newer files in the copy */
  async function once(covers, newest) {
    await fs.promises.rm(src, { recursive: true, force: true });
    await fs.promises.cp(repo, src, { recursive: true, filter: p => !SKIP.has(path.basename(p)) });
    if (newest) await newest(src);
    const dest = path.join(src, 'assets/images/covers');
    await fs.promises.mkdir(dest, { recursive: true });
    for (const [isbn, file] of covers) if (/^[\dXx-]+$/.test(isbn) && !fs.existsSync(path.join(dest, isbn + '.jpg'))) await fs.promises.copyFile(file, path.join(dest, isbn + '.jpg'));
    await run();
  }

  let queue = Promise.resolve();
  const build = (covers, newest) => { const p = queue.then(() => once(covers, newest)); queue = p.catch(() => {}); return p; };

  /** Is this address a page or file of the built site? */
  function has(url) {
    let p; try { p = decodeURIComponent(url); } catch { return false; }
    const f = path.join(out, p);
    return f.startsWith(out + path.sep) && f.length > out.length + 1 && fs.existsSync(f);
  }
  return { build, has, out, BASE };
}

module.exports = { make, BASE };
