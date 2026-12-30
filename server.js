/**
 * Wonderland Studio — local editor for the Wynter's Wonderland Jekyll site.
 * Binds to 127.0.0.1 only. Writes files directly into the Jekyll repo.
 * STUDIO_HOSTED=1 runs it online instead, behind Google sign-in (lib/hosted.js, cloud/).
 *
 * Repo location (first match wins):
 *   1. JEKYLL_REPO env var
 *   2. config.json  { "repo": "...", "port": 4747 }
 *   3. ./site (a clone of the website inside this folder; `npm run setup` creates it)
 */
const express = require('express');
const multer = require('multer');
const yaml = require('js-yaml');
const { marked } = require('marked');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const FM = require('./lib/frontmatter');
const { COLLECTIONS } = require('./lib/schemas');
const Tags = require('./lib/tags');
const SiteConfig = require('./lib/siteconfig');
const Templates = require('./lib/templates').make(process.env.STUDIO_TEMPLATES ? path.resolve(process.env.STUDIO_TEMPLATES) : path.join(__dirname, 'templates.json'));

// ---------- config ----------
const CONFIG_FILE = process.env.STUDIO_CONFIG ? path.resolve(process.env.STUDIO_CONFIG) : path.join(__dirname, 'config.json');
let fileCfg = {};
try { fileCfg = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')); } catch { /* optional */ }

// Relative paths in config.json resolve against this folder, so "./site" travels with the Studio.
const REPO = process.env.JEKYLL_REPO
  ? path.resolve(process.env.JEKYLL_REPO)
  : path.resolve(__dirname, fileCfg.repo || 'site');
const HOST = process.env.STUDIO_HOST || '127.0.0.1'; // only change inside a container; publish the port to localhost
const PORT = Number(process.env.PORT || fileCfg.port || 4747);
const DEFAULT_MODEL = 'claude-haiku-5-5';
// Settings can be changed in the Settings tab (saved to config.json); environment variables win.
const apiKey = () => process.env.ANTHROPIC_API_KEY || fileCfg.anthropicApiKey || '';
const tagModel = () => process.env.STUDIO_TAG_MODEL || fileCfg.tagModel || DEFAULT_MODEL;
const searchModel = () => process.env.STUDIO_SEARCH_MODEL || fileCfg.searchModel || tagModel();
const previewPort = () => Number(fileCfg.previewPort) || 4000;
const onlineCovers = () => fileCfg.onlineCovers !== false;
const branchPrefix = () => (typeof fileCfg.branchPrefix === 'string' ? fileCfg.branchPrefix : 'studio/');
const IMG_DIR = path.join(REPO, 'assets', 'images');
const BADGE_DIR = path.join(IMG_DIR, 'badges');
const COVER_DIR = path.join(IMG_DIR, 'covers');
const TRASH = '.studio-trash'; // dot-folder: Jekyll ignores it
const TRASH_DIR = path.join(REPO, TRASH);
const BADGE_PREFIX_DEFAULT = '/assets/images/badges/';
const PROTECTED_BRANCHES = ['main', 'master'];

// ---------- helpers ----------
const repoExists = () => fs.existsSync(REPO);
const slugOk = s => /^[a-z0-9][a-z0-9._-]*$/i.test(s) && !s.includes('..');
// ---------- online mode ----------
const Hosted = process.env.STUDIO_HOSTED === '1' ? require('./lib/hosted') : null;
const hostedCfg = Hosted && Hosted.settings(); // throws if anything is missing, so it never starts unprotected
const hostedStore = Hosted && Hosted.store(REPO, hostedCfg);
if (Hosted) Hosted.useGithubToken();

const byId = id => COLLECTIONS.find(c => c.id === id);
const colDir = c => path.join(REPO, c.dir);
const httpErr = (status, message, extra) => Object.assign(new Error(message), { status, extra });

function slugify(s, fallback = 'untitled') {
  return String(s).toLowerCase()
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || fallback;
}

function findFile(c, slug) {
  if (!slugOk(slug)) return null;
  for (const ext of ['.md', '.markdown']) {
    const p = path.join(colDir(c), slug + ext);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function uniqueSlug(c, base) {
  let slug = base, n = 2;
  while (findFile(c, slug)) slug = `${base}-${n++}`;
  return slug;
}

// _config.yml → per-collection defaults (layout, public)
function configDefaults(c) {
  try {
    const cfg = yaml.safeLoad(fs.readFileSync(path.join(REPO, '_config.yml'), 'utf8')) || {};
    const out = {};
    for (const d of cfg.defaults || []) {
      const t = d.scope && d.scope.type;
      if (t === c.config || !d.scope || (!t && !(d.scope.path))) Object.assign(out, d.values || {});
    }
    return out;
  } catch { return {}; }
}

function kindOf(c, data) {
  const name = c.detect ? c.detect(data) : 'default';
  return c.kinds[name] ? name : Object.keys(c.kinds)[0];
}

function readDoc(c, slug) {
  const file = findFile(c, slug);
  if (!file) return null;
  const raw = fs.readFileSync(file, 'utf8');
  const split = FM.splitFile(raw);
  const blocks = FM.parseBlocks(split.fm || '');
  const { data, warnings } = FM.readData(blocks);
  const kind = kindOf(c, data);
  const known = new Set(c.kinds[kind].fields.map(x => x.key));
  const other = {};
  for (const k of Object.keys(data)) if (!known.has(k)) other[k] = data[k];
  return { file, raw, split, blocks, data, warnings, kind, other, body: split.rest.replace(/^\s+|\s+$/g, ''), mtime: fs.statSync(file).mtimeMs };
}

const effectivePublic = (data, dflt) => (data.public != null ? !!data.public : (dflt.public != null ? !!dflt.public : true));

function summarize(c, slug, doc, dflt) {
  const d = doc.data;
  return {
    slug,
    kind: doc.kind,
    title: d.title != null ? String(d.title) : slug,
    date: String(d.date || d.finished_date || d.date_end || d.date_start || '').slice(0, 10),
    status: d.status || d.outcome || '',
    sub: d.region ? [d.region, [d.season, d.year].filter(Boolean).join(' ')].filter(Boolean).join(' · ') : String(d.author || d.institution || d.subject || d.parent || d.topic || d.platform || ''),
    difficulty: d.difficulty || '',
    shape: d.shape || '',
    badge_image: d.badge_image ? String(d.badge_image) : '',
    isbn: d.isbn ? String(d.isbn) : '',
    public: effectivePublic(d, dflt),
    warnings: doc.warnings.length
  };
}

function listDocs(c) {
  const dir = colDir(c);
  if (!fs.existsSync(dir)) return [];
  const dflt = configDefaults(c);
  return fs.readdirSync(dir)
    .filter(f => /\.(md|markdown)$/.test(f))
    .map(f => f.replace(/\.(md|markdown)$/, ''))
    .filter(slugOk)
    .map(slug => {
      try { return summarize(c, slug, readDoc(c, slug), dflt); }
      catch (e) { return { slug, title: slug, kind: 'default', error: e.message, warnings: 1 }; }
    });
}

function listFiles(dir, re) {
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => re.test(f)).sort() : [];
}

// ---------- validation ----------
function coerce(field, v) {
  switch (field.type) {
    case 'list': return FM.norm(v, field);
    case 'number': return FM.norm(v, field);
    case 'bool': return FM.norm(v, field, field.default);
    default: return FM.norm(v, field);
  }
}

function validateFields(kind, values, { create, orig = {} }) {
  const errs = [], clean = {};
  for (const fd of kind.fields) {
    if (fd.hidden || !(fd.key in values)) continue;
    const v = coerce(fd, values[fd.key]);
    const empty = FM.isEmpty(v) || v === null;
    if (fd.required && empty) { errs.push(`${fd.label} is required.`); continue; }
    if (!empty) {
      if (fd.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) errs.push(`${fd.label} must be YYYY-MM-DD.`);
      const untouched = !create && FM.same(v, FM.norm(orig[fd.key], fd, fd.default)); // never block saving over a legacy value you didn't change
      if (fd.type === 'select' && !untouched && !fd.options.includes(v)) errs.push(`${fd.label} must be one of: ${fd.options.join(', ')}.`);
      if (fd.type === 'number') {
        if (!Number.isFinite(v)) errs.push(`${fd.label} must be a number.`);
        else {
          if (fd.integer && !Number.isInteger(v)) errs.push(`${fd.label} must be a whole number.`);
          if (fd.min != null && v < fd.min) errs.push(`${fd.label} must be at least ${fd.min}.`);
          if (fd.max != null && v > fd.max) errs.push(`${fd.label} must be at most ${fd.max}.`);
        }
      }
      if (fd.pattern && !new RegExp(fd.pattern).test(v)) errs.push(`${fd.label} doesn't look right.`);
      if (fd.type === 'ref' && !slugOk(v)) errs.push(`${fd.label} is not a valid slug.`);
      if (typeof v === 'string' && /[\r\n]/.test(v) && fd.type !== 'longtext') errs.push(`${fd.label} must be a single line.`);
    }
    clean[fd.key] = v;
  }
  return { errs, clean };
}

// ---------- tags ----------
function allDocs() {
  const docs = [];
  for (const c of COLLECTIONS) {
    const dir = colDir(c);
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir).filter(x => /\.(md|markdown)$/.test(x))) {
      const slug = f.replace(/\.(md|markdown)$/, '');
      if (!slugOk(slug)) continue;
      try {
        const d = readDoc(c, slug);
        docs.push({ coll: c.id, collLabel: c.label, slug, title: d.data.title != null ? String(d.data.title) : slug, data: d.data });
      } catch { /* unreadable file: skip */ }
    }
  }
  return docs;
}
const inventory = () => Tags.buildInventory(allDocs());

/** Newly added tag-like values take the spelling already used elsewhere. */
function normalizeTagFields(kind, clean, orig) {
  const inv = inventory(), notes = [];
  for (const fd of kind.fields) {
    if (fd.type !== 'list' || !Tags.TAG_FIELDS.includes(fd.key) || !Array.isArray(clean[fd.key])) continue;
    const existing = new Set(Tags.asList(orig && orig[fd.key]));
    const r = Tags.normalizeItems(clean[fd.key], inv[fd.key].canonical, existing);
    clean[fd.key] = r.items;
    r.changed.forEach(ch => notes.push({ field: fd.key, ...ch }));
  }
  return notes;
}

// ---------- git ----------
const git = (args, env) => new Promise((resolve, reject) => {
  execFile('git', args, { cwd: REPO, maxBuffer: 10 * 1024 * 1024, windowsHide: true, timeout: 90000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...env } }, (err, stdout, stderr) => {
    if (err) return reject(httpErr(400, (stderr || err.message).trim().split('\n').slice(0, 4).join(' ')));
    resolve(stdout);
  });
});

/** Where origin is on GitHub, and how this branch compares with origin (from the last fetch). */
async function remoteInfo(branch) {
  const out = { web: null, upstream: null, ahead: 0, behind: 0, onRemote: false, baseBehind: 0, base: null };
  try {
    const url = (await git(['config', '--get', 'remote.origin.url'])).trim();
    const m = url.match(/github\.com[:/]([^/]+)\/([^/]+?)(?:\.git)?$/);
    if (m) out.web = `https://github.com/${m[1]}/${m[2]}`;
  } catch { return out; }
  if (!branch) return out;
  try {
    out.upstream = (await git(['rev-parse', '--abbrev-ref', '--symbolic-full-name', `${branch}@{u}`])).trim();
    const [a, b] = (await git(['rev-list', '--left-right', '--count', `${branch}...${out.upstream}`])).trim().split(/\s+/).map(Number);
    out.ahead = a || 0; out.behind = b || 0;
  } catch { /* no upstream yet */ }
  try { await git(['rev-parse', '--verify', '-q', `refs/remotes/origin/${branch}`]); out.onRemote = true; } catch { out.onRemote = false; }
  for (const base of ['main', 'master']) {
    try {
      await git(['rev-parse', '--verify', '-q', `refs/remotes/origin/${base}`]);
      out.base = base;
      if (branch !== base) out.baseBehind = Number((await git(['rev-list', '--count', `${branch}..origin/${base}`])).trim()) || 0;
      break;
    } catch { /* try next */ }
  }
  return out;
}

async function gitState() {
  try { await git(['rev-parse', '--is-inside-work-tree']); } catch { return { isRepo: false }; }
  let branch = null;
  try { branch = (await git(['symbolic-ref', '--short', '-q', 'HEAD'])).trim() || null; } catch { /* detached */ }
  const status = await git(['status', '--porcelain=v1', '-z', '-uall']);
  const parts = status.split('\0').filter(Boolean);
  const changes = [];
  for (let i = 0; i < parts.length; i++) {
    const code = parts[i].slice(0, 2), p = parts[i].slice(3);
    if (code[0] === 'R' || code[0] === 'C') i++; // skip the "from" path of a rename
    if (p.startsWith(TRASH + '/')) continue;
    changes.push({ path: p, code: code.trim() || '?', label: code === '??' ? 'new' : code.includes('D') ? 'deleted' : code.includes('A') ? 'new' : 'modified' });
  }
  const branches = (await git(['for-each-ref', '--format=%(refname:short)', 'refs/heads'])).split('\n').filter(Boolean);
  const remote = await remoteInfo(branch);
  return { isRepo: true, branch, protected: !branch || PROTECTED_BRANCHES.includes(branch), branches, changes, remote };
}

// ---------- app ----------
const app = express();
if (Hosted) app.use(Hosted.guard(hostedCfg));
app.use(express.json({ limit: '2mb' }));

// A local tool that writes files and runs git must not be drivable by a random web page.
if (!Hosted) app.use((req, res, next) => {
  const host = (req.get('host') || '').replace(/:\d+$/, '');
  if (!['localhost', '127.0.0.1'].includes(host)) return res.status(403).json({ error: 'Bad host.' }); // DNS-rebinding guard
  next();
});
if (!Hosted) app.use('/api', (req, res, next) => {
  const origin = req.get('origin');
  if (origin && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
    return res.status(403).json({ error: 'Cross-origin request blocked.' });
  }
  next();
});

if (Hosted) app.use('/api', hostedStore.keep);

app.use(express.static(path.join(__dirname, 'public')));
app.use('/media', express.static(IMG_DIR, { fallthrough: true })); // /media/badges/x.png ↔ /assets/images/badges/x.png

const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
const colOr404 = req => { const c = byId(req.params.coll); if (!c) throw httpErr(404, 'Unknown collection.'); return c; };
const needRepo = () => { if (!repoExists()) throw httpErr(400, `Jekyll repo not found at ${REPO}`); };

app.get('/api/schema', (req, res) => {
  res.json({
    repo: REPO,
    repoExists: repoExists(),
    collections: COLLECTIONS.map(c => ({
      id: c.id, label: c.label, singular: c.singular, glyph: c.glyph, about: c.about, dir: c.dir, datePrefix: !!c.datePrefix,
      dirExists: fs.existsSync(colDir(c)),
      defaults: configDefaults(c),
      kinds: Object.fromEntries(Object.entries(c.kinds).map(([k, v]) => [k, { label: v.label, about: v.about, guide: v.guide, fields: v.fields, datePrefix: v.datePrefix !== false && !!c.datePrefix }]))
    }))
  });
});

/** Subjects in the Garden (`skill` in the files): what a leaf or recipe takes from its subject, and what the Daily log lists. */
function gardenSkills(logs = listDocs(byId('chronicles'))) {
  const out = {};
  for (const i of logs) {
    if (i.error || i.kind !== 'skill') continue;
    const d = readDoc(byId('chronicles'), i.slug).data;
    out[i.slug] = { title: i.title, domain: String(d.domain || ''), status: String(d.status || ''), rhythm: Tags.asList(d.rhythm), audience: Tags.asList(d.audience), tags: Tags.asList(d.tags) };
  }
  return out;
}

app.get('/api/c/:coll', wrap(async (req, res) => {
  const c = colOr404(req);
  const items = listDocs(c);
  // Suggestions for combo / list fields: configured options ∪ values already used.
  const suggestions = {};
  for (const kind of Object.values(c.kinds)) {
    for (const fd of kind.fields) {
      if (!['combo', 'list'].includes(fd.type) || fd.hidden) continue;
      const set = new Set(fd.options || []);
      for (const it of items) {
        if (it.error) continue;
        const doc = readDoc(c, it.slug);
        const v = doc.data[fd.key];
        (Array.isArray(v) ? v : v != null ? [v] : []).forEach(x => x !== '' && set.add(String(x)));
      }
      suggestions[fd.key] = [...set].sort((a, b) => a.localeCompare(b));
    }
  }
  const skillInfo = gardenSkills(c.id === 'chronicles' ? items : undefined);
  const parentKey = c.id === 'chronicles' ? 'parent' : 'skill';
  // leaves and recipes are listed under their subject
  const mine = items.filter(i => !i.error && (i.kind === 'session' || i.kind === 'recipe')).sort((x, y) => y.date.localeCompare(x.date));
  const from = mine.map(i => readDoc(c, i.slug).data[parentKey]);
  mine.forEach((i, n) => { if (skillInfo[from[n]]) Object.assign(i, { sub: skillInfo[from[n]].title, status: '' }); });
  if (skillInfo[from[0]]) suggestions[parentKey] = [from[0]]; // a new one starts on the subject you used last
  const skills = Object.keys(skillInfo).sort();
  if (c.id === 'chronicles') suggestions.requires = skills;
  if (c.id === 'journeys') suggestions.subjects = skills;
  // a field note's notebook can be any domain in the Garden
  if (c.id === 'field-notes') suggestions.platform = [...new Set([...Object.values(skillInfo).map(s => s.domain).filter(Boolean).sort((a, b) => a.localeCompare(b)), ...suggestions.platform])];
  res.json({
    items,
    suggestions,
    skills,
    skillInfo,
    journeys: listDocs(byId('journeys')).filter(i => !i.error).map(i => ({ slug: i.slug, title: i.title })),
    badges: c.id === 'emblems' ? listFiles(BADGE_DIR, /\.(png|jpe?g|webp|svg|gif)$/i) : [],
    covers: c.id === 'library' ? listFiles(COVER_DIR, /\.(jpe?g|png|webp)$/i) : [],
    badgePrefix: c.id === 'emblems' ? detectBadgePrefix(items) : null
  });
}));

function detectBadgePrefix(items) {
  for (const it of items) {
    if (it.badge_image) { const i = it.badge_image.lastIndexOf('/'); return i === -1 ? '' : it.badge_image.slice(0, i + 1); }
  }
  return BADGE_PREFIX_DEFAULT;
}

app.get('/api/c/:coll/:slug', wrap(async (req, res) => {
  const c = colOr404(req);
  const doc = readDoc(c, req.params.slug);
  if (!doc) throw httpErr(404, 'Not found.');
  const dflt = configDefaults(c);
  const values = { ...doc.data };
  values.public = effectivePublic(doc.data, dflt);
  res.json({
    slug: req.params.slug, kind: doc.kind, values, body: doc.body, mtime: doc.mtime,
    other: doc.other, warnings: doc.warnings, defaults: dflt,
    file: path.relative(REPO, doc.file).replace(/\\/g, '/')
  });
}));

app.post('/api/c/:coll', wrap(async (req, res) => {
  needRepo();
  const c = colOr404(req);
  const kindName = req.body.kind && c.kinds[req.body.kind] ? req.body.kind : Object.keys(c.kinds)[0];
  const kind = c.kinds[kindName];
  const { errs, clean } = validateFields(kind, req.body.values || {}, { create: true });
  if (errs.length) throw httpErr(400, errs.join(' '));
  const normalized = normalizeTagFields(kind, clean, null);

  const entries = [];
  for (const fd of kind.fields) {
    let v = fd.key in clean ? clean[fd.key] : undefined;
    if (fd.hidden) v = fd.default;
    if (fd.type === 'bool' && v == null) v = fd.default;
    if (FM.isEmpty(v) || v === null || v === undefined) continue;
    entries.push({ key: fd.key, value: v, field: fd });
  }
  fs.mkdirSync(colDir(c), { recursive: true });
  let base = String(req.body.slug || '').trim();
  if (base && !slugOk(base)) throw httpErr(400, 'Filename may only use letters, numbers, dots, dashes and underscores.');
  if (!base) base = slugify(clean.title);
  if (req.body.slug && findFile(c, base)) throw httpErr(409, `A file named ${base} already exists.`);
  // Refuse a second copy of the same entry (a double click or double submit) instead of quietly writing title-2.md
  const sameTitle = String(clean.title || '').trim().toLowerCase();
  const isbnOf = v => String(v || '').replace(/[^0-9Xx]/g, '').toUpperCase();
  for (const it of listDocs(c)) {
    if (it.error) continue;
    const other = readDoc(c, it.slug);
    if (!other) continue;
    if (sameTitle && String(other.data.title || '').trim().toLowerCase() === sameTitle && other.kind === kindName)
      throw httpErr(409, `"${clean.title}" already exists (${path.basename(other.file)}). Open that entry instead, or give this one a different title.`);
    if (c.id === 'library' && isbnOf(clean.isbn) && isbnOf(other.data.isbn) === isbnOf(clean.isbn))
      throw httpErr(409, `A book with ISBN ${clean.isbn} is already in the library ("${other.data.title}", ${path.basename(other.file)}).`);
  }
  const slug = req.body.slug ? base : uniqueSlug(c, base);
  const body = String(req.body.body || '').replace(/\r\n/g, '\n').trim();
  const text = FM.joinFile({ bom: false, eol: '\n', fm: FM.buildNew(entries, kind.order), rest: body ? `\n${body}\n` : '' });
  fs.writeFileSync(path.join(colDir(c), slug + '.md'), text, 'utf8');
  res.status(201).json({ slug, normalized });
}));

app.put('/api/c/:coll/:slug', wrap(async (req, res) => {
  needRepo();
  const c = colOr404(req);
  const doc = readDoc(c, req.params.slug);
  if (!doc) throw httpErr(404, 'Not found.');
  if (req.body.mtime != null && !req.body.force && Math.abs(doc.mtime - Number(req.body.mtime)) > 1) {
    throw httpErr(409, 'This file changed on disk since you opened it.', { conflict: true });
  }
  const kind = c.kinds[doc.kind];
  const dflt = configDefaults(c);
  const { errs, clean } = validateFields(kind, req.body.values || {}, { create: false, orig: doc.data });
  if (errs.length) throw httpErr(400, errs.join(' '));
  const normalized = normalizeTagFields(kind, clean, doc.data);

  // Only keys whose value actually changed are touched.
  const edits = [];
  for (const fd of kind.fields) {
    if (fd.hidden || !(fd.key in clean)) continue;
    const dv = fd.key === 'public' ? (dflt.public != null ? dflt.public : true) : fd.default;
    const before = FM.norm(doc.data[fd.key], fd, dv);
    const after = clean[fd.key];
    if (!FM.same(before, after)) edits.push({ key: fd.key, value: after, field: fd });
  }
  const newBody = String(req.body.body != null ? req.body.body : doc.body).replace(/\r\n/g, '\n').trim();
  const bodyChanged = newBody !== doc.body;

  if (!edits.length && !bodyChanged) return res.json({ slug: req.params.slug, unchanged: true, mtime: doc.mtime, normalized });

  const blocks = FM.applyEdits(doc.blocks, edits, kind.order);
  const next = { ...doc.split, fm: FM.blocksToText(blocks), rest: bodyChanged ? (newBody ? `\n${newBody}\n` : '') : doc.split.rest };
  fs.writeFileSync(doc.file, FM.joinFile(next), 'utf8');
  res.json({ slug: req.params.slug, changed: edits.map(e => e.key).concat(bodyChanged ? ['body'] : []), normalized, mtime: fs.statSync(doc.file).mtimeMs });
}));

// "Delete" moves to .studio-trash so a misclick is recoverable.
function toTrash(file, dir) {
  fs.mkdirSync(TRASH_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  fs.renameSync(file, path.join(TRASH_DIR, `${stamp}__${dir.replace(/^_/, '').replace(/\//g, '-')}__${path.basename(file)}`));
}
app.delete('/api/c/:coll/:slug', wrap(async (req, res) => {
  const c = colOr404(req);
  const file = findFile(c, req.params.slug);
  if (!file) throw httpErr(404, 'Not found.');
  toTrash(file, c.dir);
  res.json({ ok: true });
}));

// ---------- daily log ----------
const Daily = require('./lib/daily').make(REPO);
const dayOr400 = req => { if (!Daily.dateOk(req.params.date)) throw httpErr(400, 'That is not a date.'); return req.params.date; };
app.get('/api/daily', wrap(async (req, res) => { needRepo(); res.json({ days: Daily.list(), skills: gardenSkills() }); }));
app.get('/api/daily/:date', wrap(async (req, res) => { needRepo(); res.json(Daily.read(dayOr400(req))); }));
app.put('/api/daily/:date', wrap(async (req, res) => {
  needRepo();
  const date = dayOr400(req), b = req.body || {}, now = Daily.read(date);
  if (!b.force && Math.abs((now.mtime || 0) - (Number(b.mtime) || 0)) > 1) throw httpErr(409, 'This day changed since you opened it.', { conflict: true });
  res.json(Daily.write(date, b.skills));
}));

// ---------- travel journal: private, kept with the Studio's settings and never in the site folder ----------
const { make: makeJournal, KINDS } = require('./lib/journal');
const Journal = makeJournal(path.join(path.dirname(CONFIG_FILE), 'journal.json'));
app.get('/api/journal', wrap(async (req, res) => res.json({ ...Journal.all(), kinds: KINDS })));
app.post('/api/journal/trips', wrap(async (req, res) => res.json(Journal.addTrip(req.body || {}))));
app.put('/api/journal/trips/:id', wrap(async (req, res) => res.json(Journal.editTrip(req.params.id, req.body || {}))));
app.delete('/api/journal/trips/:id', wrap(async (req, res) => res.json(Journal.removeTrip(req.params.id))));
app.post('/api/journal/notes', wrap(async (req, res) => res.json(Journal.addNote(req.body || {}))));
app.put('/api/journal/notes/:id', wrap(async (req, res) => res.json(Journal.editNote(req.params.id, req.body || {}))));
app.delete('/api/journal/notes/:id', wrap(async (req, res) => res.json(Journal.removeNote(req.params.id))));
app.post('/api/journal/find-place', wrap(async (req, res) => res.json(await require('./lib/places').find(req.body || {}, req.get('accept-language'))))); // POST keeps searches out of the request log
app.post('/api/journal/pins', wrap(async (req, res) => res.json(Journal.addPin(req.body || {}))));
app.put('/api/journal/pins/:id', wrap(async (req, res) => res.json(Journal.editPin(req.params.id, req.body || {}))));
app.delete('/api/journal/pins/:id', wrap(async (req, res) => res.json(Journal.removePin(req.params.id))));

// ---------- site-wide values (title, URLs, chat worker) ----------
app.get('/api/site-config', wrap(async (req, res) => { needRepo(); res.json(SiteConfig.read(REPO)); }));
app.put('/api/site-config', wrap(async (req, res) => {
  needRepo();
  const b = req.body || {};
  const changed = SiteConfig.write(REPO, { title: b.title, email: b.email, description: b.description, url: b.url, github_username: b.github_username, workerUrl: b.workerUrl });
  res.json({ changed, config: SiteConfig.read(REPO) });
}));
// Your own kitchen conversions, used by every recipe. They live in the website's _data folder.
const CONVERSIONS = '_data/conversions.json';
const conversions = () => { try { const c = JSON.parse(fs.readFileSync(path.join(REPO, CONVERSIONS), 'utf8')); return { weights: c.weights || {}, units: c.units || {} }; } catch (e) { if (e.code === 'ENOENT') return { weights: {}, units: {} }; throw httpErr(500, `${CONVERSIONS} can’t be read: ${e.message}`); } };
app.get('/api/conversions', wrap(async (req, res) => { needRepo(); res.json(conversions()); }));
app.put('/api/conversions', wrap(async (req, res) => {
  needRepo();
  const pick = o => { const rows = Object.entries(o && typeof o === 'object' && !Array.isArray(o) ? o : {}).map(([k, v]) => [k.trim(), String(v).replace(/\s+/g, ' ').trim()]); if (rows.length > 300) throw httpErr(400, 'That is more than 300 conversions.'); return Object.fromEntries(rows.sort((a, b) => a[0].localeCompare(b[0]))); };
  const next = { weights: pick((req.body || {}).weights), units: pick((req.body || {}).units) }, wrong = Amounts.problems(next);
  if (wrong.length) throw httpErr(400, wrong[0]);
  const file = path.join(REPO, CONVERSIONS), text = JSON.stringify(next, null, 2) + '\n', empty = !Object.keys(next.weights).length && !Object.keys(next.units).length;
  if (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') !== text : !empty) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); }
  res.json(next);
}));

// What does a cup of this weigh? The USDA's foods first; Claude and the web only when asked.
app.get('/api/weights', wrap(async (req, res) => { res.json({ results: require('./lib/weights').find(String(req.query.q || '').slice(0, 100)) }); }));
app.post('/api/weights/ask', wrap(async (req, res) => { res.json({ result: await require('./lib/weights').ask((req.body || {}).name, { apiKey: apiKey(), model: searchModel() }) }); }));

// Is the chat worker reachable? A bare request: any HTTP answer (even 404/405) means the address resolves.
app.post('/api/site-config/test-worker', wrap(async (req, res) => {
  const v = SiteConfig.validate({ workerUrl: (req.body || {}).workerUrl });
  let r;
  try { r = await fetch(v.workerUrl, { method: 'OPTIONS', signal: AbortSignal.timeout(10000) }); }
  catch (e) { throw httpErr(502, `Could not reach ${v.workerUrl}: ${e.cause && e.cause.code ? e.cause.code : e.message}`); }
  res.json({ status: r.status, ok: r.status < 500 });
}));

// ---------- markdown templates ----------
app.get('/api/templates', (req, res) => res.json(Templates.list(String(req.query.coll || ''))));
app.post('/api/templates', wrap(async (req, res) => {
  const b = req.body || {};
  res.json({ template: Templates.add({ name: b.name, coll: b.coll, body: b.body }, COLLECTIONS.map(c => c.id)) });
}));
app.delete('/api/templates/:id', wrap(async (req, res) => {
  if (!/^u-[a-z0-9]+$/.test(req.params.id) || !Templates.remove(req.params.id)) throw httpErr(404, 'Template not found.');
  res.json({ ok: true });
}));

// ---------- tags ----------
app.get('/api/tags', wrap(async (req, res) => {
  res.json({ fields: inventory(), fieldNames: Tags.TAG_FIELDS, claude: !!apiKey() });
}));

app.post('/api/tags/suggest', wrap(async (req, res) => {
  const b = req.body || {};
  const v = b.values || {};
  const entry = {
    title: v.title, summary: v.summary, topic: v.topic, body: String(b.body || ''),
    current: b.field === 'skills' ? v.skills : v.tags,
    lists: { tech_stack: v.tech_stack, tools: v.tools, genre: v.genre }
  };
  const inv = inventory();
  if (b.mode === 'claude') {
    res.json({ mode: 'claude', suggestions: await Tags.suggestClaude(entry, inv, { apiKey: apiKey(), model: tagModel() }) });
  } else {
    res.json({ mode: 'local', suggestions: Tags.suggestLocal(entry, inv, 8, b.field === 'skills' ? 'skills' : 'tags') });
  }
}));

// ---------- auto-fill empty fields ----------
app.post('/api/autofill', wrap(async (req, res) => {
  const b = req.body || {};
  const c = byId(b.coll);
  if (!c) throw Object.assign(new Error('Unknown collection.'), { status: 404 });
  const kind = c.kinds[b.kind] || Object.values(c.kinds)[0];
  const fields = kind.fields.filter(f => !f.hidden && !f.custom && ['text', 'combo', 'longtext', 'number', 'list'].includes(f.type));
  const docs = listDocs(c).filter(i => !i.error).map(i => ({ ...readDoc(c, i.slug).data, __slug: i.slug }));
  const AF = require('./lib/autofill');
  const input = { collLabel: c.label, fields, values: b.values || {}, body: String(b.body || ''), docs, inventory: inventory(), titleSlug: b.slug || '' };
  const v = input.values;
  const book = c.id === 'library' && !v.pages && (v.isbn || v.title) && onlineCovers()
    ? require('./lib/isbn').findPages({ isbn: v.isbn, title: v.title, author: v.author }).catch(() => null) : null;
  const withPages = async list => { const f = await book; return f ? [...list, { key: 'pages', value: f.pages, reason: f.reason }] : list; };
  if (b.mode === 'claude') {
    res.json({ mode: 'claude', proposals: await withPages(await AF.claudeAutofill(input, { apiKey: apiKey(), model: tagModel() })), needsClaude: [] });
  } else {
    const r = AF.localAutofill(input);
    res.json({ mode: 'local', ...r, proposals: await withPages(r.proposals) });
  }
}));

// ---------- credential lookup (Claude + web search) ----------
app.post('/api/credential/find', wrap(async (req, res) => {
  const b = req.body || {};
  const inv = inventory();
  const topics = Array.isArray(b.topics) ? b.topics.map(String).slice(0, 100) : [];
  res.json({ result: await require('./lib/credential').findCredential(
    { title: b.title, issuer: b.issuer, topics, skills: inv.skills.tags.map(t => t.tag) },
    { apiKey: apiKey(), model: searchModel() }) });
}));

// ---------- ISBN lookup (Open Library) ----------
app.get('/api/isbn', wrap(async (req, res) => {
  res.json({ results: await require('./lib/isbn').lookupIsbn({ title: req.query.title, author: req.query.author, genres: String(req.query.genres || '').split('|').filter(Boolean), topics: String(req.query.topics || '').split('|').filter(Boolean) }) });
}));

app.get('/api/pages', wrap(async (req, res) => {
  res.json((await require('./lib/isbn').findPages({ isbn: req.query.isbn, title: req.query.title, author: req.query.author })) || { pages: null });
}));

// ---------- book covers ----------
const Covers = require('./lib/covers').make(Hosted ? path.join(hostedCfg.stateDir, 'covers') : path.join(require('os').tmpdir(), 'wonderland-studio-covers'));
app.get('/api/cover/:isbn', wrap(async (req, res) => {
  const file = onlineCovers() ? await Covers.find({ isbn: req.params.isbn, title: req.query.title, author: req.query.author }) : null;
  if (!file) throw httpErr(404, 'No cover found.');
  res.set('Cache-Control', 'private, max-age=86400').type('jpg').send(await fs.promises.readFile(file));
}));

// ---------- the real website, built from what is saved here ----------
const Preview = require('./lib/preview').make({ repo: REPO, dir: path.join(require('os').tmpdir(), `wonderland-studio-preview-${process.pid}`) });
/** An entry's own page; for entries without one (emblems), the page that shows them all. */
function pageUrl(c, slug) {
  const groups = require('./lib/links').listLinkables(REPO, [c], () => [{ slug, title: slug }]);
  const own = groups.find(x => x.id === c.id);
  if (own) return own.items[0].url;
  const pages = groups.find(x => x.id === 'pages');
  const all = pages && pages.items.find(p => p.title.toLowerCase().includes(c.label.toLowerCase()) || p.url === `/${c.id}/` || p.url === `/${c.config}/`);
  return all ? all.url : '/';
}
/** Previews show your drafts on the website as it is now, so look for newer files first: at most once a minute, and never a reason to fail. */
let lookedAt = 0;
async function lookAtGitHub() {
  if (!Hosted || Date.now() - lookedAt < 60e3) return;
  lookedAt = Date.now(); await git(['fetch', '--prune', 'origin']).catch(e => console.error('Fetch for a preview failed: ' + e.message));
}
const newerFiles = () => Publish.newer().catch(() => ({ live: '', update: [], remove: [] })); // not connected to GitHub: use what is here
app.post('/api/preview', wrap(async (req, res) => {
  needRepo();
  const c = byId(req.body.coll), slug = String(req.body.slug || '');
  const lib = byId('library');
  const books = onlineCovers() ? listDocs(lib).filter(b => b.isbn) : [];
  const covers = (await Promise.all(books.map(async b => [b.isbn, await Covers.find({ isbn: b.isbn, title: b.title, author: b.sub }).catch(() => null)]))).filter(x => x[1]);
  await lookAtGitHub();
  const fresh = await newerFiles();
  await Preview.build(covers, async dir => {
    for (const p of fresh.remove) await fs.promises.rm(path.join(dir, p), { force: true });
    if (!fresh.update.length) return;
    const tar = dir + '.newer.tar';
    try { await git(['archive', '--format=tar', '-o', tar, fresh.live, '--', ...fresh.update]); await require('util').promisify(require('child_process').execFile)('tar', ['-xf', tar, '-C', dir]); }
    finally { await fs.promises.rm(tar, { force: true }); }
  });
  const page = c && findFile(c, slug) ? pageUrl(c, slug) : '/';
  res.json({ page: Preview.BASE + page, home: Preview.BASE + '/' });
}));
app.use(Preview.BASE, (req, res, next) => { res.set({ 'X-Frame-Options': 'SAMEORIGIN', 'Cache-Control': 'no-cache' }); next(); },
  express.static(Preview.out, { cacheControl: false }),
  (req, res) => res.status(404).type('html').send('<p style="font-family:sans-serif;margin:3rem">This page is not in the preview. Go back to the Studio and press <b>Preview</b> to build it again.</p>'));
// Pages also use addresses from the top of the site, such as /assets/… or a link to /tutorials/…: send those to the preview.
app.get(/^\/(?!api\/|media\/)./, (req, res, next) => (Preview.has(req.path) ? res.redirect(302, Preview.BASE + req.path.replace(/\/{2,}/g, '/')) : next()));

// ---------- pages a link can point to ----------
app.get('/api/linkables', wrap(async (req, res) => {
  needRepo();
  res.json({ groups: require('./lib/links').listLinkables(REPO, COLLECTIONS, c => listDocs(c)) });
}));

// ---------- markdown preview ----------
app.post('/api/render', (req, res) => {
  const md = String(req.body.markdown || '').slice(0, 500000);
  res.json({ html: marked.parse(md, { gfm: true, breaks: false }) });
});

// The website's own recipe drawing, so the quick preview matches the page
app.get('/api/recipe-parts', wrap(async (req, res) => {
  await lookAtGitHub();
  const fresh = await newerFiles(), files = {};
  for (const f of ['js/amounts.js', 'js/recipe.js', 'css/wonderland.css', 'css/recipe.css']) {
    const p = 'assets/' + f;
    if (fresh.update.includes(p)) files[f] = await git(['show', `${fresh.live}:${p}`]);
    else try { files[f] = fs.readFileSync(path.join(REPO, p), 'utf8'); } catch { files[f] = ''; }
  }
  const read = f => files[f];
  res.json({ js: read('js/recipe.js') && `${read('js/amounts.js')}\nif (Amounts.custom) Amounts.custom(${JSON.stringify(conversions())});\n${read('js/recipe.js')}`, css: read('css/wonderland.css') + read('css/recipe.css') });
}));

// ---------- badge upload ----------
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => { try { fs.mkdirSync(BADGE_DIR, { recursive: true }); cb(null, BADGE_DIR); } catch (e) { cb(e); } },
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      const base = slugify(path.basename(file.originalname, ext), 'badge');
      let name = base + ext, n = 2;
      while (fs.existsSync(path.join(BADGE_DIR, name))) name = `${base}-${n++}${ext}`;
      cb(null, name);
    }
  }),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ok = /^image\/(png|jpeg|webp|svg\+xml|gif)$/.test(file.mimetype) && /\.(png|jpe?g|webp|svg|gif)$/i.test(file.originalname);
    cb(ok ? null : new Error('Badge must be a PNG, JPG, WebP, GIF or SVG image.'), ok);
  }
});

app.post('/api/badges', (req, res) => {
  if (!repoExists()) return res.status(400).json({ error: `Jekyll repo not found at ${REPO}` });
  upload.single('badge')(req, res, err => {
    if (err) return res.status(400).json({ error: err.message });
    if (!req.file) return res.status(400).json({ error: 'No file received.' });
    res.status(201).json({ filename: req.file.filename });
  });
});

// ---------- git (branches, commits, and pushing feature branches; never main, never forced) ----------
app.get('/api/git', wrap(async (req, res) => { needRepo(); res.json(await gitState()); }));

app.post('/api/git/branch', wrap(async (req, res) => {
  needRepo();
  const name = String(req.body.name || '').trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._\/-]{0,80}$/.test(name) || name.includes('..') || name.endsWith('/') || name.endsWith('.lock')) {
    throw httpErr(400, 'Branch names may use letters, numbers, / . _ - only.');
  }
  await git(req.body.create ? ['switch', '-c', name] : ['switch', name]);
  res.json(await gitState());
}));

app.post('/api/git/commit', wrap(async (req, res) => {
  needRepo();
  const st = await gitState();
  if (!st.isRepo) throw httpErr(400, 'The site folder is not a git repository.');
  if (st.protected) throw httpErr(400, `You're on ${st.branch || 'a detached HEAD'}. Create a feature branch before committing.`);
  const message = String(req.body.message || '').trim();
  if (!message || /[\r\n]/.test(message) || message.length > 100) throw httpErr(400, 'Commit message must be one line, up to 100 characters.');
  const paths = Array.isArray(req.body.paths) ? req.body.paths : [];
  const allowed = new Set(st.changes.map(ch => ch.path));
  if (!paths.length || !paths.every(p => allowed.has(p))) throw httpErr(400, 'Pick one or more changed files to commit.');
  const staged = (await git(['diff', '--cached', '--name-only', '-z'])).split('\0').filter(Boolean);
  if (staged.some(p => !paths.includes(p))) throw httpErr(400, 'Other files are already staged in git. Commit or unstage them first.');
  await git(['add', '-A', '--', ...paths]);
  await git(['commit', '-m', message, '--', ...paths]);
  const sha = (await git(['rev-parse', '--short', 'HEAD'])).trim();
  res.json({ sha, state: await gitState() });
}));

// Sharing: fetch, push the feature branch, fast-forward pull, find the pull request.
const authHint = m => /Authentication|could not read Username|Permission denied|denied|403/i.test(m)
  ? m + (Hosted ? ' (The GitHub token is missing, expired or lacks access. Replace it under Settings → GitHub.)' : ' (Sign in once in your terminal with “gh auth login”, then try again.)') : m;

app.post('/api/git/fetch', wrap(async (req, res) => {
  needRepo();
  try { await git(['fetch', '--prune', 'origin']); } catch (e) { throw httpErr(400, authHint(e.message)); }
  res.json(await gitState());
}));

// After a pull request is merged on GitHub: go back to main and bring the merged work into this computer.
app.post('/api/git/sync-main', wrap(async (req, res) => {
  needRepo();
  const st = await gitState();
  if (st.changes.length) throw httpErr(400, 'Commit or discard your changes first, so nothing is lost when switching to main.');
  try { await git(['fetch', '--prune', 'origin']); } catch (e) { throw httpErr(400, authHint(e.message)); }
  let main = '';
  try { main = (await git(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'])).trim().replace(/^origin\//, ''); } catch { /* not set */ }
  if (!main) for (const cand of ['main', 'master']) { try { await git(['rev-parse', '--verify', `refs/remotes/origin/${cand}`]); main = cand; break; } catch { /* try next */ } }
  if (!main) throw httpErr(400, 'Could not tell which branch is the main one.');
  await git(['switch', main]);
  try { await git(['pull', '--ff-only', 'origin', main]); } catch (e) { throw httpErr(400, authHint(e.message)); }
  res.json({ state: await gitState(), main });
}));

app.post('/api/git/push', wrap(async (req, res) => {
  needRepo();
  const st = await gitState();
  if (st.protected) throw httpErr(400, `You're on ${st.branch || 'a detached HEAD'}. Only feature branches are pushed from the Studio.`);
  if (st.changes.length) throw httpErr(400, `${st.changes.length} file${st.changes.length === 1 ? ' is' : 's are'} not committed yet. Commit them first so the push includes them.`);
  try { await git(['push', '-u', 'origin', st.branch]); } catch (e) { throw httpErr(400, authHint(e.message)); }
  res.json({ state: await gitState() });
}));

app.post('/api/git/pull', wrap(async (req, res) => {
  needRepo();
  const st = await gitState();
  if (!st.remote.upstream) throw httpErr(400, 'This branch has no remote copy to pull from yet.');
  if (st.changes.length) throw httpErr(400, 'Commit or discard your changes before pulling.');
  try { await git(['pull', '--ff-only']); } catch (e) { throw httpErr(400, authHint(e.message)); }
  res.json({ state: await gitState() });
}));

// ---------- pull requests (open and look up; merging stays on GitHub) ----------
const GitHub = require('./lib/github');

/** The branch's pull request, and whether a new one can be opened from what is on GitHub now. */
async function prState() {
  const st = await gitState();
  const out = { pr: null, canCreate: false, title: '', st };
  if (!st.isRepo || st.protected || !st.remote.web || !st.remote.onRemote || !st.remote.base) return out;
  const tok = await GitHub.token();
  if (!tok) return out; // no sign-in here: the page falls back to a link to GitHub
  out.tok = tok;
  out.pr = await GitHub.find(tok, st.remote.web, st.branch);
  const head = `refs/remotes/origin/${st.branch}`;
  const subjects = (await git(['log', '--reverse', '--format=%s', `refs/remotes/origin/${st.remote.base}..${head}`])).split('\n').filter(Boolean);
  const finished = out.pr && out.pr.sha === (await git(['rev-parse', head])).trim(); // nothing new since that one was merged or closed
  out.canCreate = !!subjects.length && !(out.pr && out.pr.state === 'OPEN') && !finished;
  out.title = subjects[subjects.length - 1] || '';
  return out;
}

app.get('/api/git/pr', wrap(async (req, res) => {
  needRepo();
  const { pr, canCreate, title } = await prState();
  res.json({ pr, canCreate, title });
}));

app.post('/api/git/pr', wrap(async (req, res) => {
  needRepo();
  const title = String(req.body.title || '').trim(), body = String(req.body.body || '').trim();
  if (!title || /[\r\n]/.test(title) || title.length > 200) throw httpErr(400, 'Give the pull request a one-line title, up to 200 characters.');
  if (body.length > 20000) throw httpErr(400, 'The description is too long.');
  const { pr, canCreate, st, tok } = await prState();
  if (pr && pr.state === 'OPEN') throw httpErr(409, `Pull request #${pr.number} is already open for this branch. New commits you push are added to it.`);
  if (st.changes.length || st.remote.ahead) throw httpErr(400, 'Commit and push everything first, so the pull request includes it.');
  if (!canCreate) throw httpErr(400, tok ? 'This branch has nothing new to propose.' : 'Push a feature branch first, and sign in to GitHub.');
  res.status(201).json({ pr: await GitHub.create(tok, st.remote.web, { branch: st.branch, base: st.remote.base, title, body }) });
}));

// ---------- publishing: drafts → ready → live ----------
const entryAt = p => {
  const c = COLLECTIONS.find(x => p.startsWith(x.dir + '/')), m = c && p.slice(c.dir.length + 1).match(/^([^/]+)\.(md|markdown)$/);
  return m ? { c, slug: m[1] } : null;
};
const Amounts = require('./public/amounts');
const Publish = require('./lib/publish').make({
  repo: REPO, git, github: GitHub, web: () => siteWeb(), prefix: branchPrefix,
  ignore: p => p.startsWith(TRASH + '/'),
  stash: p => toTrash(path.join(REPO, p), path.dirname(p)),
  describe: p => {
    const e = entryAt(p), day = Daily.dateOf(p);
    if (day) return { title: `Daily log, ${new Date(day + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })}`, where: 'Daily log' };
    if (!e) return { title: p === '_config.yml' ? 'Website settings' : p === CONVERSIONS ? 'Kitchen conversions' : p === 'assets/js/chat.js' ? 'AI chat address' : p, where: 'Site files' };
    let title = e.slug;
    try { title = String(readDoc(e.c, e.slug).data.title || e.slug); } catch { /* removed or unreadable */ }
    return { title, where: e.c.label, coll: e.c.id, slug: e.slug };
  },
  needs: p => {
    const e = entryAt(p);
    try { const img = e && e.c.id === 'emblems' && readDoc(e.c, e.slug).data.badge_image; return img ? ['assets/images/badges/' + path.basename(String(img))] : []; } catch { return []; }
  }
});
const publishing = fn => wrap(async (req, res) => { needRepo(); try { res.json(await fn(req.body || {})); } catch (e) { throw e.status === 400 ? httpErr(400, authHint(e.message)) : e; } });
const strings = v => (Array.isArray(v) ? v.map(String).slice(0, 500) : []);
app.get('/api/publish', publishing(() => Publish.view()));
app.post('/api/publish', publishing(b => {
  const title = String(b.title || '').trim();
  if (!title || /[\r\n]/.test(title) || title.length > 100) throw httpErr(400, 'Say in one line, up to 100 characters, what you are publishing.');
  return (b.live ? Publish.publishLive : Publish.publish)(strings(b.paths), title);
}));
app.post('/api/publish/ready', publishing(b => Publish.mark(strings(b.paths), !!b.ready)));
app.get('/api/newer', publishing(() => Publish.look()));
app.post('/api/publish/choose', publishing(b => Publish.choose(String(b.path || ''), b.keep === 'mine')));
app.post('/api/publish/refresh', publishing(() => Publish.refresh()));
app.post('/api/publish/live', publishing(b => Publish.goLive(String(b.branch || ''))));
app.post('/api/publish/take-back', publishing(b => Publish.takeBack(String(b.branch || ''))));

// ---------- settings ----------
const sourceOf = (envName, fileKey) => (process.env[envName] ? 'environment' : fileCfg[fileKey] ? 'config' : 'default');

function settingsView() {
  const key = apiKey();
  return {
    apiKey: { set: !!key, tail: key ? key.slice(-4) : '', source: process.env.ANTHROPIC_API_KEY ? 'environment' : fileCfg.anthropicApiKey ? 'config' : 'none' },
    tagModel: { value: tagModel(), source: sourceOf('STUDIO_TAG_MODEL', 'tagModel'), default: DEFAULT_MODEL },
    searchModel: { value: searchModel(), source: process.env.STUDIO_SEARCH_MODEL ? 'environment' : fileCfg.searchModel ? 'config' : 'default', default: 'same as the tag model' },
    previewPort: previewPort(),
    onlineCovers: onlineCovers(),
    branchPrefix: branchPrefix(),
    info: {
      version: require('./package.json').version, node: process.version, repo: REPO, repoExists: repoExists(),
      port: PORT, host: HOST, configFile: CONFIG_FILE, siteRemote: fileCfg.siteRemote || process.env.SITE_REMOTE || 'https://github.com/Nermeta/nermeta.github.io'
    }
  };
}

function saveConfig(patch) {
  let cur = {};
  try { cur = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')); } catch { /* new file */ }
  for (const [k, v] of Object.entries(patch)) { if (v === undefined) continue; if (v === null) delete cur[k]; else cur[k] = v; }
  const tmp = CONFIG_FILE + '.tmp';
  try {
    fs.writeFileSync(tmp, JSON.stringify(cur, null, 2) + '\n', { mode: 0o600 });
    fs.renameSync(tmp, CONFIG_FILE);
  } catch (e) { throw httpErr(500, `Could not write config.json: ${e.message}`); }
  fileCfg = cur;
}

app.get('/api/settings', (req, res) => {
  const v = settingsView();
  if (Hosted) v.info.hosted = { user: req.studioUser };
  res.json(v);
});

app.put('/api/settings', wrap(async (req, res) => {
  const b = req.body || {}, patch = {};
  if (b.anthropicApiKey !== undefined) {
    const k = String(b.anthropicApiKey).trim();
    if (k && !/^[\w-]{20,300}$/.test(k)) throw httpErr(400, 'That does not look like an API key (letters, numbers, - and _ only).');
    patch.anthropicApiKey = k || null;
  }
  for (const name of ['tagModel', 'searchModel']) {
    if (b[name] === undefined) continue;
    const v = String(b[name]).trim();
    if (v && !/^[\w.:-]{3,80}$/.test(v)) throw httpErr(400, `${name === 'tagModel' ? 'Model' : 'Search model'} names use letters, numbers and - . : _ only.`);
    patch[name] = v || null;
  }
  if (b.previewPort !== undefined) {
    const n = Number(b.previewPort);
    if (!Number.isInteger(n) || n < 1024 || n > 65535 || n === PORT) throw httpErr(400, `Preview port must be a whole number from 1024 to 65535, and not ${PORT} (the Studio's own).`);
    patch.previewPort = n;
  }
  if (b.onlineCovers !== undefined) patch.onlineCovers = !!b.onlineCovers;
  if (b.branchPrefix !== undefined) {
    const v = String(b.branchPrefix).trim();
    if (v && !/^[A-Za-z0-9][A-Za-z0-9._-]*\/$/.test(v) && !/^[A-Za-z0-9][A-Za-z0-9._-]*-$/.test(v)) throw httpErr(400, 'Branch prefix looks like “studio/” or “edit-”.');
    patch.branchPrefix = v;
  }
  saveConfig(patch);
  res.json(settingsView());
}));

// Checks a key against the API's (free) model list. The key is never sent back to the browser.
app.post('/api/settings/test-key', wrap(async (req, res) => {
  const typed = String((req.body || {}).anthropicApiKey || '').trim();
  const key = typed || apiKey();
  if (!key) throw httpErr(400, 'No API key to test yet.');
  let r;
  try { r = await fetch('https://api.anthropic.com/v1/models?limit=100', { headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' }, signal: AbortSignal.timeout(15000) }); }
  catch (e) { throw httpErr(502, `Could not reach the Claude API: ${e.message}`); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw httpErr(400, `The API rejected this key${j.error && j.error.message ? ': ' + j.error.message : ` (${r.status})`}.`);
  res.json({ ok: true, models: (j.data || []).map(m => m.id) });
}));

// ---------- the online Studio's GitHub token (write-only, like the API key) ----------
const siteWeb = async () => (await remoteInfo(null)).web;
app.get('/api/settings/github-token', wrap(async (req, res) => {
  if (!Hosted) throw httpErr(404, 'Only the online Studio keeps a GitHub token.');
  const web = await siteWeb();
  res.json({ ...(await GitHub.status(process.env.GITHUB_TOKEN, web)), link: GitHub.newTokenLink(web), repo: web.split('/').pop() });
}));
app.put('/api/settings/github-token', wrap(async (req, res) => {
  if (!Hosted) throw httpErr(404, 'Only the online Studio keeps a GitHub token.');
  const tok = String((req.body || {}).token || '').trim();
  if (!/^github_pat_\w{20,300}$/.test(tok)) throw httpErr(400, 'That is not a fine-grained GitHub token. They start with github_pat_.');
  const web = await siteWeb();
  await GitHub.check(tok, web);
  await GitHub.keep(tok, hostedCfg.tokenSecret);
  res.json(await GitHub.status(tok, web).catch(() => ({ ok: true, expires: null })));
}));

// ---------- update the online Studio ----------
const Update = require('./lib/update').make();
const onlineOnly = () => { if (!Hosted) throw httpErr(404, 'On your own computer, update with “git pull”.'); };
app.get('/api/update', wrap(async (req, res) => { onlineOnly(); res.json(await Update.check()); }));
app.post('/api/update', wrap(async (req, res) => { onlineOnly(); res.json(await Update.start()); }));

// ---------- quit (so the desktop shortcut's window can be closed from the browser) ----------
app.post('/api/quit', (req, res) => {
  if (Hosted) return res.status(400).json({ error: 'The online Studio goes to sleep by itself.' });
  res.json({ ok: true });
  setTimeout(() => process.exit(0), 250);
});

// ---------- local site preview (Jekyll) ----------
const Site = require('./lib/site');
app.get('/api/site', (req, res) => res.json(Site.status()));
app.post('/api/site/start', wrap(async (req, res) => {
  if (Hosted) throw httpErr(400, 'Site preview needs the Studio on your own computer.');
  needRepo(); res.json(Site.start(REPO, { port: previewPort() }));
}));
app.post('/api/site/stop', (req, res) => res.json(Site.stop()));

app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  if (!err.status) console.error(err);
  res.status(err.status || 500).json({ error: err.message || 'Server error.', ...(err.extra || {}) });
});

if (require.main === module && Hosted) {
  hostedStore.restore().then(async how => { // the saved copy is as old as your last change, so bring it up to the live site
    const note = await Publish.sync().catch(e => e.message); if (note) console.log('Not caught up: ' + note);
    return how;
  }).then(how => app.listen(PORT, HOST, () => console.log(`Wonderland Studio is online (site ${how}).`)))
    .catch(e => { console.error('Could not start: ' + e.message); process.exit(1); });
} else if (require.main === module) {
  app.listen(PORT, HOST, () => {
    console.log(`\n  ♠ Wonderland Studio is open at http://localhost:${PORT}`);
    console.log(`  ♦ Jekyll repo: ${REPO}${repoExists() ? '' : '  (NOT FOUND — set JEKYLL_REPO or config.json)'}\n`);
  });
}
module.exports = app;
