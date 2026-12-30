/**
 * Per-collection field schemas, derived from the site architecture doc and
 * checked against the real files in the repo.
 *
 * Field types: text, combo (text + suggestions), longtext, date, number,
 * select (strict options), list (chips), bool, ref (pick another doc's slug),
 * badge (custom badge-art control). `hidden` fields are never shown; they are
 * only written when a new file is created.
 */
const f = (key, label, type, extra = {}) => ({ key, label, type, ...extra });

const TITLE = f('title', 'Title', 'text', { required: true, quote: true, wide: true });
const DATE = f('date', 'Date', 'date');
const TOPIC = f('topic', 'Topic', 'combo');
const TAGS = f('tags', 'Tags', 'list', { wide: true, hint: 'Enter or comma to add' });
const AUDIENCE = f('audience', 'Audience', 'list', { options: ['tech', 'general'], hint: 'Who this is for. Sent to the site’s AI chat (context.json) so it can match visitors to entries. Not shown on the page.' });
const SUMMARY = f('summary', 'Summary', 'longtext', { wide: true, hint: 'The italic subtitle under the title' });
const PUBLIC = f('public', 'Visible to the AI chat', 'bool', {
  default: true,
  hint: 'Off = left out of context.json. The page still publishes.'
});
const LEVELS = ['novice', 'apprentice', 'journeyman', 'expert']; // the filter buttons in Explorations, easiest first
const TYPE = t => f('type', 'Type', 'text', { hidden: true, default: t });

const COLLECTIONS = [
  {
    id: 'library', dir: '_book-reviews', config: 'book-reviews', label: 'Library', singular: 'review', glyph: '❦',
    about: 'Book reviews: what you read and what you thought of it.',
    kinds: {
      default: {
        label: 'Book review',
        fields: [
          TITLE, DATE, TYPE('book-review'), TOPIC,
          f('author', 'Author', 'text'),
          f('isbn', 'ISBN', 'text', { quote: true, pattern: '^[0-9Xx-]{10,17}$', hint: 'Used to fetch the cover' }),
          f('genre', 'Genre', 'list'),
          f('rating', 'Rating', 'number', { min: 1, max: 5, step: 1, integer: true }),
          f('finished_date', 'Finished', 'date'),
          f('pages', 'Pages', 'number', { min: 1, integer: true }),
          TAGS, AUDIENCE, SUMMARY, PUBLIC
        ]
      }
    }
  },
  {
    id: 'emblems', dir: '_certifications', config: 'certifications', label: 'Emblems', singular: 'emblem', glyph: '✦',
    about: 'Achievements: certifications you’ve earned or are working on, and your education.',
    detect: d => (d.category === 'education' ? 'education' : 'badge'),
    kinds: {
      badge: {
        label: 'Certification', about: 'A certificate or badge, shown in the display case.',
        fields: [
          TITLE, TOPIC,
          f('status', 'Status', 'select', { required: true, options: ['earned', 'in-progress'] }),
          DATE,
          f('shape', 'Shape', 'select', { required: true, options: ['round', 'shield', 'hex'], custom: true }),
          f('badge_image', 'Badge art', 'badge', { custom: true }),
          f('issuer', 'Issuer', 'text'),
          f('cert_url', 'Credential link', 'text', { hint: 'External URL' }),
          f('description', 'Description', 'longtext', { wide: true }),
          f('skills', 'Skills', 'list', { wide: true }),
          PUBLIC
        ]
      },
      education: {
        label: 'Education', about: 'A school or program, shown on your resume.',
        fixed: { category: 'education' },
        fields: [
          TITLE,
          f('category', 'Category', 'text', { hidden: true, default: 'education' }),
          f('institution', 'Institution', 'text'),
          f('location', 'Location', 'text'),
          f('date_start', 'Started', 'date'),
          f('date_end', 'Ended', 'date'),
          f('graduated', 'Graduated', 'bool', { default: false }),
          f('grad_label', 'Graduation label', 'text', { quote: true }),
          f('years', 'Years', 'text', { quote: true }),
          f('status', 'Status', 'select', { required: true, options: ['earned', 'in-progress'] }),
          f('note', 'Note', 'text', { wide: true }),
          PUBLIC
        ]
      }
    }
  },
  {
    id: 'discoveries', dir: '_deep-dives', config: 'deep-dives', label: 'Discoveries', singular: 'deep dive', glyph: '◈',
    about: 'Deep dives: longer write-ups on one topic you researched.',
    kinds: {
      default: {
        label: 'Deep dive',
        fields: [
          TITLE, DATE, TYPE('deep-dive'), TOPIC, TAGS,
          f('difficulty', 'Difficulty', 'combo', { options: ['beginner', 'intermediate', 'advanced'] }),
          f('tech_stack', 'Subjects', 'list', { hint: 'Shown as “Subjects” in the margin' }),
          f('estimated_read', 'Minutes to read', 'number', { min: 1, integer: true }),
          AUDIENCE, SUMMARY, PUBLIC
        ]
      }
    }
  },
  {
    id: 'chronicles', dir: '_learning-logs', config: 'learning-logs', label: 'Garden', singular: 'garden log', glyph: '☾',
    about: 'Skills you’re learning, shown as flowers, and notes from each study session, shown as leaves.',
    detect: d => (d.parent ? 'session' : 'skill'),
    kinds: {
      skill: {
        label: 'Skill', about: 'Something you’re learning. It gets its own flower in the garden, with a leaf for every session log.',
        fields: [
          TITLE, DATE, TYPE('learning-log'), TOPIC,
          f('subject', 'Subject', 'text'),
          f('domain', 'Domain', 'combo'),
          f('status', 'Status', 'select', { options: ['not-started', 'in-progress', 'completed'] }),
          // names match FLOWERS in the site's _layouts/garden.html
          f('flower', 'Flower', 'combo', { options: ['poppy', 'lotus', 'foxglove', 'sunflower', 'allium', 'tulip', 'thistle', 'rose', 'heartbell', 'daisy', 'lavender', 'moonflower'], hint: 'Leave blank and the garden picks one it hasn’t used yet' }),
          f('requires', 'Requires', 'list', { suggest: 'skills', wide: true, hint: 'Slugs of skills to learn first' }),
          TAGS, AUDIENCE, SUMMARY, PUBLIC
        ]
      },
      session: {
        label: 'Session log', about: 'Notes from one study session. It belongs to a skill you’ve already added.',
        fields: [
          TITLE, DATE, TYPE('learning-log'),
          f('parent', 'Skill', 'ref', { required: true, ref: 'skills' }),
          // domain, audience and the skill's tags are inherited by the site, so they are not asked for here
          { ...TAGS, label: 'Extra tags', hint: 'Only what’s special to this session. The skill’s own tags are added for you.' },
          SUMMARY,
          { ...PUBLIC, hint: 'Off = left out of the site’s AI chat. The page still publishes. A session is always left out if its skill is.' }
        ]
      }
    }
  },
  {
    id: 'explorations', dir: '_tutorials', config: 'tutorials', label: 'Explorations', singular: 'guide', glyph: '✧',
    about: 'Tutorials and recipes: step-by-step guides others can follow.', datePrefix: true,
    detect: d => (d.layout === 'recipe' ? 'recipe' : 'default'),
    kinds: {
      default: {
        label: 'Tutorial', about: 'A guide you write out, step by step.',
        fields: [
          TITLE, DATE, TYPE('tutorial'), TOPIC, TAGS,
          f('difficulty', 'Difficulty', 'combo', { options: LEVELS }),
          f('tech_stack', 'Tech stack', 'list', { hint: 'Rendered as teal tags' }),
          f('estimated_read', 'Minutes to read', 'number', { min: 1, integer: true }),
          AUDIENCE, SUMMARY, PUBLIC
        ]
      },
      recipe: {
        label: 'Recipe', about: 'Boxes to pick from and a merging table, both printable.', datePrefix: false,
        fields: [
          TITLE, DATE, TYPE('recipe'),
          f('layout', 'Layout', 'text', { hidden: true, default: 'recipe' }),
          f('topic', 'Topic', 'combo', { default: 'Cooking', hint: 'Its filter button in Explorations' }),
          f('difficulty', 'Difficulty', 'select', { options: LEVELS, wide: true, hint: 'Its filter button in Explorations' }),
          f('skill', 'Skill', 'ref', { hint: 'The Garden skill this belongs to. Each page links to the other.' }),
          f('tags', 'Extra tags', 'list', { wide: true, hint: 'On top of the skill’s own tags' }),
          SUMMARY, PUBLIC
        ]
      }
    }
  },
  {
    id: 'field-notes', dir: '_writeups', config: 'writeups', label: 'Field Notes', singular: 'writeup', glyph: '⚑',
    about: 'Hands-on writeups: CTFs and boxes from HackTheBox, TryHackMe and the like.', datePrefix: true,
    kinds: {
      default: {
        label: 'Writeup',
        fields: [
          TITLE, DATE, TYPE('writeup'), TOPIC,
          f('platform', 'Platform', 'combo', { options: ['HackTheBox', 'TryHackMe', 'CTF'], hint: 'Groups the index page' }),
          f('category', 'Category', 'combo'),
          f('difficulty', 'Difficulty', 'combo', { options: ['easy', 'medium', 'hard', 'insane'] }),
          f('tools', 'Tools', 'list', { wide: true }),
          f('outcome', 'Outcome', 'combo', { options: ['completed', 'partial'] }),
          TAGS, AUDIENCE, SUMMARY, PUBLIC
        ]
      }
    }
  }
];

for (const c of COLLECTIONS) {
  for (const [name, k] of Object.entries(c.kinds)) {
    k.name = name;
    k.order = k.fields.map(x => x.key);
  }
}

module.exports = { COLLECTIONS };
