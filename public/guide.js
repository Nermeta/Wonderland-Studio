/* The Guide tab: what to put where. Each kind's own advice comes from lib/schemas.js. */
const Guide = ({ el, esc, start }) => {
  const button = (text, cls, fn) => { const b = el('button', cls, esc(text)); b.type = 'button'; b.addEventListener('click', fn); return b; };
  const DAILY = {
    label: 'Daily log', where: 'Daily log',
    guide: {
      when: 'I practiced or studied today', put: 'What you did, for how long, and one short note. One form covers every subject, and it takes about a minute.',
      not: [['A thought worth a paragraph', 'Leaf']], example: 'Stances and forms, 40 minutes'
    }
  };
  const JOURNAL = {
    label: 'Journal', where: 'Journal',
    guide: {
      when: 'I’m away, and I want to jot something down', put: 'Private notes on a trip: what you’re looking for, what you found, what surprised you. They’re never published. When you’re home, turn them into a journey. Its map holds private pins for memories and favorite places.',
      not: [['What you practiced', 'Daily log'], ['The finished story of the trip', 'Journey']], example: 'The teacher corrected my footwork, not my hands'
    }
  };
  // in the order things usually happen: practice, start, think, explain, show, finish
  const ORDER = ['chronicles/skill', 'chronicles/session', 'discoveries/default', 'explorations/default', 'explorations/recipe', 'field-notes/default', 'library/default', 'emblems/badge', 'journeys/default', 'emblems/education'];
  const kinds = schema => {
    const all = schema.collections.flatMap(c => Object.entries(c.kinds).filter(([, k]) => k.guide).map(([kind, k]) => ({ id: `${c.id}/${kind}`, coll: c.id, kind, label: k.label, where: c.label, glyph: c.glyph, guide: k.guide })));
    const at = k => (ORDER.includes(k.id) ? ORDER.indexOf(k.id) : 99);
    all.sort((a, b) => at(a) - at(b));
    all.splice(all.findIndex(k => k.coll === 'journeys'), 0, { ...JOURNAL, glyph: '✎', journal: true });
    return [{ ...DAILY, glyph: '✓', daily: true }, ...all];
  };
  const notList = g => (g.not || []).map(([what, where]) => `<li>${esc(what)} → <b>${esc(where)}</b></li>`).join('');

  /** The short version, on a new entry. */
  function tip(guide) {
    const d = el('details', 'what-goes');
    d.innerHTML = `<summary>What goes here?</summary><p>${esc(guide.put)}</p>${guide.example ? `<p class="muted">For example: ${esc(guide.example)}</p>` : ''}${guide.not && guide.not.length ? `<p class="muted">Put these somewhere else:</p><ul>${notList(guide)}</ul>` : ''}`;
    return d;
  }

  const SUBJECT_FIELDS = [
    ['Title', 'The subject’s plain name. It’s on the flower’s label.', 'Shaolin Kung Fu'],
    ['Filename', 'Leave what it suggests, or shorten it now. Other pages link to the subject by this name, so it’s best not to change later.', 'shaolin-kung-fu'],
    ['Topic', 'The small label above the title.', 'Shaolin'],
    ['Subtitle', 'The line under the title.', 'Kung Fu'],
    ['Domain', 'The broad area. Subjects in the same domain share a flower color and a filter button.', 'Martial Arts'],
    ['Status', 'In-progress puts it in your Daily log. Completed makes it bloom.', 'in-progress'],
    ['Flower', 'Pick one, or leave it blank.', 'lotus'],
    ['Requires', 'Subjects to learn first. Usually blank.', ''],
    ['Daily rhythm', 'What you do on a normal day. These become your Daily log checkboxes.', 'stances, forms, kicks'],
    ['Tags', 'Two to five words people might look for. Every leaf gets them too.', 'shaolin, kung fu'],
    ['Audience', 'Tech, general or both. It helps the site’s chat suggest the page.', 'general'],
    ['Summary', 'One sentence under the title.', 'Learning Shaolin kung fu from the first stance up.'],
    ['Body', 'Why you’re learning it, your plan and what’s next. Templates → New subject sets up the headings.', '']
  ];

  function render(root, schema) {
    const all = kinds(schema); root.innerHTML = '';
    const section = (title, note) => { const s = el('section', 'gu-sec', `<h3>${esc(title)}</h3>${note ? `<p class="muted">${esc(note)}</p>` : ''}`); root.appendChild(s); return s; };

    const pick = section('What do you have?', 'Pick the line that sounds like you, and it opens the right form.');
    const ul = el('ul', 'gu-pick');
    for (const k of all.filter(x => x.guide.when)) {
      const li = el('li'), b = button('', 'gu-choice', () => start(k)); b.innerHTML = `<span>${esc(k.guide.when)}</span><b>${esc(k.label)}</b>`;
      li.appendChild(b); ul.appendChild(li);
    }
    pick.append(ul, el('p', 'gu-tip', '<b>Not sure? Write a leaf.</b> It’s allowed to be messy. If it grows into something that would help a stranger, write that up as a deep dive or a tutorial.'));

    const fit = section('How it fits together', 'A subject’s page in the Garden is its home. Everything else gathers there:');
    fit.appendChild(el('ol', 'gu-page', [
      ['The subject', 'why you’re learning it, and your plan'], ['Leaves', 'what you’re working out; each one is a leaf on its flower'], ['Guides and deep dives', 'finished pieces from Discoveries, Explorations and Field Notes'],
      ['Books', 'reviews from the Library'], ['Emblems', 'what you’ve earned'], ['Journeys', 'trips that fed it'], ['Recent practice', 'your daily logs; days off aren’t shown']
    ].map(([t, d]) => `<li><b>${t}</b> <span>${d}</span></li>`).join('')));
    fit.appendChild(el('p', null, 'To add a piece to a subject’s page, choose it in the piece’s <b>Subject</b> field. The piece stays in its own section too, and links back. Leave the field blank if it doesn’t belong to one.'));

    const each = section('What goes in each one');
    const grid = el('div', 'gu-grid');
    for (const k of all) {
      const c = el('article', 'gu-card', `<h4><span class="g">${esc(k.glyph || '')}</span>${esc(k.label)}${k.where !== k.label ? ` <small>in ${esc(k.where)}</small>` : ''}</h4><p>${esc(k.guide.put)}</p>${k.guide.example ? `<p class="muted">Example: ${esc(k.guide.example)}</p>` : ''}${notList(k.guide) ? `<p class="gu-not">Not here:</p><ul>${notList(k.guide)}</ul>` : ''}`);
      c.appendChild(button(k.daily ? 'Open today' : k.journal ? 'Open journal' : `New ${k.label.toLowerCase()}`, 'btn-mini', () => start(k))); grid.appendChild(c);
    }
    each.appendChild(grid);

    const fields = section('Filling in a new subject', 'Only the title is required. You can save with the rest blank and come back.');
    fields.appendChild(el('div', 'gu-scroll', `<table class="gu-table"><thead><tr><th>Field</th><th>What to put</th><th>Example</th></tr></thead><tbody>${SUBJECT_FIELDS.map(r => `<tr><th>${esc(r[0])}</th><td>${esc(r[1])}</td><td>${esc(r[2])}</td></tr>`).join('')}</tbody></table>`));

    const day = section('A normal day');
    day.appendChild(el('ol', 'gu-steps', ['Open <b>Daily log</b>, check off what you did and add a note if you like.', 'If something clicked or got you stuck, write a <b>Leaf</b> about it.', 'Press <b>Save as ready</b> on anything finished, then <b>Publish</b> when you want it on your website. You can save up several days and publish them together.'].map(x => `<li>${x}</li>`).join('')));
  }
  return { render, tip };
};
