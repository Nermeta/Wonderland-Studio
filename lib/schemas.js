/**
 * Per-collection field schemas, derived from the site architecture doc and
 * checked against the real files in the repo.
 *
 * Field types: text, combo (text + suggestions), longtext, date, number,
 * select (strict options), list (chips), bool, ref (pick another doc's slug),
 * badge (custom badge-art control). `hidden` fields are never shown; they are
 * only written when a new file is created.
 *
 * Each kind's `guide` is shown in the Guide tab and under "What goes here?" on a new entry:
 * when = you'd say this, put = what belongs, not = [what doesn't, where it goes instead], example.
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
// Every section can belong to a Garden subject, `skill` in the files. `inherits`: it takes the subject's tags, and a new one starts on the subject used last.
const SKILL = f('skill', 'Subject', 'ref', { hint: 'Optional. The Garden subject this belongs to. Each page links to the other.' });
// The trip it came from. Hidden until there is a journey to choose. A journey's page lists these without dates.
const JOURNEY = f('journey', 'Journey', 'ref', { from: 'journeys', hint: 'Optional. The journey this came from. This page still shows its own date, so publish it once you’re home.' });
const TYPE = t => f('type', 'Type', 'text', { hidden: true, default: t });

const COLLECTIONS = [
  {
    id: 'library', dir: '_book-reviews', config: 'book-reviews', label: 'Library', singular: 'review', glyph: '❦',
    about: 'Book reviews: what you read and what you thought of it.',
    kinds: {
      default: {
        label: 'Book review',
        guide: {
          when: 'I finished a book',
          put: 'What the book is about, what stayed with you and who should read it.',
          not: [['Working through one chapter or idea', 'Leaf']],
          example: 'A review of a book on Shaolin history'
        },
        fields: [
          TITLE, DATE, TYPE('book-review'), TOPIC, SKILL, JOURNEY,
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
        label: 'Certification',
        guide: {
          when: 'I earned something',
          put: 'Certificates, belts, ranks and badges, earned or in progress.',
          not: [['What you learned along the way', 'Leaf']],
          example: 'Your first belt'
        }, about: 'A certificate or badge, shown in the display case.',
        fields: [
          TITLE, TOPIC,
          f('status', 'Status', 'select', { required: true, options: ['earned', 'in-progress'] }),
          DATE, SKILL,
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
        label: 'Education',
        guide: {
          put: 'Schools and degrees.',
          not: [['A single course certificate', 'Certification']],
          example: 'A bachelor’s degree'
        }, about: 'A school or program, shown on your resume.',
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
        guide: {
          when: 'I can explain how something works',
          put: 'A finished explanation for a reader who has never studied it: how it works, where it came from, why it matters.',
          not: [['Still working it out', 'Leaf'], ['Steps to follow', 'Tutorial']],
          example: 'How Chan Buddhism shaped Shaolin'
        },
        fields: [
          TITLE, DATE, TYPE('deep-dive'), TOPIC, SKILL, JOURNEY, TAGS,
          f('difficulty', 'Difficulty', 'combo', { options: ['beginner', 'intermediate', 'advanced'] }),
          f('tech_stack', 'Covers', 'list', { hint: 'What it touches on. Shown as “Covers” in the margin.' }),
          f('estimated_read', 'Minutes to read', 'number', { min: 1, integer: true }),
          AUDIENCE, SUMMARY, PUBLIC
        ]
      }
    }
  },
  {
    id: 'chronicles', dir: '_learning-logs', config: 'learning-logs', label: 'Garden', singular: 'garden entry', glyph: '☾',
    about: 'Subjects you’re learning, shown as flowers, and what you learn along the way, shown as their leaves.',
    detect: d => (d.parent ? 'session' : 'skill'),
    kinds: {
      skill: {
        label: 'Subject', about: 'Something you’re learning. It gets its own flower in the garden, and its page gathers everything you write about it.',
        guide: {
          when: 'I’m starting to learn something new',
          put: 'Why you’re learning it, your plan and what comes next. You write this once, then update it as the plan changes.',
          not: [['What you did today', 'Daily log'], ['Ideas and discoveries along the way', 'Leaf']],
          example: 'Shaolin Kung Fu'
        },
        fields: [
          TITLE, DATE, TYPE('learning-log'),
          { ...TOPIC, hint: 'The small label above the title, like “Ancient Languages”' },
          f('subject', 'Subtitle', 'text', { hint: 'The line under the title, like “Biblical Hebrew”, and its name under “Currently Learning” on your resume. Hidden on its page if it matches the title.' }),
          f('domain', 'Domain', 'combo', { hint: 'The broad area, like “Languages”. Sets the flower’s color and the garden’s filter.' }),
          f('status', 'Status', 'select', { options: ['not-started', 'in-progress', 'completed'] }),
          // names match FLOWERS in the site's _layouts/garden.html
          f('flower', 'Flower', 'combo', { options: ['poppy', 'lotus', 'foxglove', 'sunflower', 'allium', 'tulip', 'thistle', 'rose', 'heartbell', 'daisy', 'lavender', 'moonflower'], hint: 'Leave blank and the garden picks one it hasn’t used yet' }),
          f('requires', 'Requires', 'list', { suggest: 'skills', wide: true, hint: 'Subjects to learn first. Leave blank if there are none.' }),
          f('rhythm', 'Daily rhythm', 'list', { wide: true, hint: 'What you do on a normal day, like stances, forms, kicks. These become the checkboxes in the Daily log. Not shown on the page.' }),
          TAGS, AUDIENCE, SUMMARY, PUBLIC
        ]
      },
      session: {
        label: 'Leaf', about: 'Something you learned or thought about. It belongs to a subject you’ve already added.',
        guide: {
          when: 'I’m working something out, or an idea clicked',
          put: 'Theory, ideas, questions and struggles, while you’re still learning. It can be messy or half right.',
          not: [['A list of what you practiced', 'Daily log'], ['A finished explanation for strangers', 'Deep dive']],
          example: 'Why my horse stance keeps collapsing'
        },
        fields: [
          TITLE, DATE, TYPE('learning-log'),
          f('parent', 'Subject', 'ref', { required: true, inherits: true }), JOURNEY,
          // domain, audience and the subject's tags are inherited by the site, so they are not asked for here
          { ...TAGS, label: 'Extra tags', hint: 'Only what’s special to this leaf. The subject’s own tags are added for you.' },
          SUMMARY,
          { ...PUBLIC, hint: 'Off = left out of the site’s AI chat. The page still publishes. A leaf is always left out if its subject is.' }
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
        guide: {
          when: 'I can show someone how to do it',
          put: 'Steps a reader can follow from start to finish.',
          not: [['Why or how it works', 'Deep dive'], ['Food', 'Recipe']],
          example: 'Horse stance, step by step'
        },
        fields: [
          TITLE, DATE, TYPE('tutorial'), TOPIC, SKILL, JOURNEY, TAGS,
          f('difficulty', 'Difficulty', 'combo', { options: LEVELS }),
          f('tech_stack', 'Tech stack', 'list', { hint: 'Rendered as teal tags' }),
          f('estimated_read', 'Minutes to read', 'number', { min: 1, integer: true }),
          AUDIENCE, SUMMARY, PUBLIC
        ]
      },
      recipe: {
        label: 'Recipe', about: 'Boxes to pick from and a merging table, both printable.',
        guide: {
          when: 'I have a recipe to share',
          put: 'Ingredients, combinations and steps.',
          not: [['A cooking technique', 'Tutorial'], ['What you cooked today', 'Daily log']],
          example: 'Ninja Creami ice cream'
        }, datePrefix: false,
        fields: [
          TITLE, DATE, TYPE('recipe'),
          f('layout', 'Layout', 'text', { hidden: true, default: 'recipe' }),
          f('topic', 'Topic', 'combo', { default: 'Cooking', hint: 'Its filter button in Explorations' }),
          f('difficulty', 'Difficulty', 'select', { options: LEVELS, wide: true, hint: 'Its filter button in Explorations' }),
          { ...SKILL, inherits: true }, JOURNEY,
          f('tags', 'Extra tags', 'list', { wide: true, hint: 'On top of the subject’s own tags' }),
          SUMMARY, PUBLIC
        ]
      }
    }
  },
  {
    id: 'field-notes', dir: '_writeups', config: 'writeups', label: 'Field Notes', singular: 'field note', glyph: '⚑',
    about: 'One specific thing you took on, in any subject, and how it went.', datePrefix: true,
    kinds: {
      default: {
        label: 'Field note',
        guide: {
          when: 'I took on one thing, and here’s how it went',
          put: 'The story of one attempt, start to finish: what you set out to do, what you tried, what happened and what you’d do differently. It doesn’t have to have worked.',
          not: [['An ordinary day’s practice', 'Daily log'], ['An idea you’re still working out', 'Leaf'], ['Steps for someone else to follow', 'Tutorial'], ['How a technique works in general', 'Deep dive']],
          example: 'Your first sparring match, a dish that took three tries, or a HackTheBox machine'
        },
        fields: [
          TITLE, DATE, TYPE('writeup'), TOPIC, SKILL, JOURNEY,
          // the site's _includes/notebook.html falls back to the subject's domain
          f('platform', 'Notebook', 'combo', { options: ['HackTheBox', 'TryHackMe', 'CTF'], hint: 'Field Notes are grouped into notebooks. Leave blank to use the subject’s domain.' }),
          f('category', 'Category', 'combo', { hint: 'Optional. The kind of thing it was, like “sparring” or “web”.' }),
          f('difficulty', 'Difficulty', 'combo', { options: ['easy', 'medium', 'hard', 'insane'], hint: 'How hard it was for you' }),
          f('tools', 'Tools', 'list', { wide: true, hint: 'Software, equipment or anything else you used' }),
          f('outcome', 'Outcome', 'combo', { options: ['completed', 'went well', 'partial', 'didn’t work'] }),
          TAGS, AUDIENCE, SUMMARY, PUBLIC
        ]
      }
    }
  },
  {
    id: 'journeys', dir: '_journeys', config: 'journeys', label: 'Journeys', singular: 'journey', glyph: '✵',
    about: 'Trips you took to learn something. The section stays hidden on your website until you publish one.',
    kinds: {
      default: {
        label: 'Journey',
        guide: {
          when: 'I’m home, and I want to write up a trip',
          put: 'What you went looking for, what you found, what surprised you and what you’re still wondering. Keep places general: a country or a region.',
          not: [['Notes while you’re still away', 'Journal'], ['One thing you tried there', 'Field note'], ['An idea it left you with', 'Leaf']],
          example: 'Looking for the roots of Shaolin'
        },
        fields: [
          TITLE, TYPE('journey'),
          f('region', 'Region', 'text', { required: true, hint: 'A country or broad area, like “Central China”. No towns or addresses.' }),
          f('season', 'Season', 'select', { required: true, options: ['spring', 'summer', 'autumn', 'winter'] }), // the website sorts by these
          f('year', 'Year', 'number', { required: true, min: 1900, max: 2200, integer: true, hint: 'The season and year are all the page shows. No exact dates.' }),
          f('subjects', 'Subjects it fed', 'list', { suggest: 'skills', wide: true, hint: 'The Garden subjects this trip helped you learn. Each page links to the other.' }),
          SUMMARY, TAGS, AUDIENCE, PUBLIC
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
