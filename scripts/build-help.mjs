import {gameTutorials} from '../src/game-tutorials.js';
import {studioGuide, troubleshootingGuide} from '../src/studio-guides.js';

const guides = {
  studio: {
    title: 'How to use Studio',
    intro: 'Start with a place on your computer. Add a part and a script, try them in a playtest, then publish a version you can open in Player.',
    contents: 'In this guide',
    sections: studioGuide
  },
  tutorials: {
    title: 'Game tutorials',
    intro: 'Choose a project below. Build it in a fresh place so you can test each step without changing another game.',
    contents: 'Choose a game to build',
    sections: gameTutorials
  },
  troubleshooting: {
    title: 'Troubleshooting',
    intro: 'Choose the symptom that matches what you see. If a place is still open, save a local copy before changing it.',
    contents: 'Find your symptom',
    sections: troubleshootingGuide
  }
};

const escapeText = value => value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');

export function renderHelpGuide(template, key) {
  const guide = guides[key];
  if (!Object.hasOwn(guides, key)) throw Error('Unknown help guide: '+key);
  const links = [], sections = [], ids = new Set();
  for (const {id, title, summary, html} of guide.sections) {
    if (!/^[a-z][a-z0-9-]*$/.test(id) || ids.has(id)) throw Error('Invalid help section ID: '+id);
    ids.add(id);
    const label = escapeText(title);
    links.push(`<li><a href="#${id}">${label}</a></li>`);
    sections.push(`<section id="${id}" aria-labelledby="${id}-heading"><h2 id="${id}-heading">${label}</h2><p>${escapeText(summary)}</p>${html}<p class="help-back"><a href="#topics">Back to topics</a></p></section>`);
  }
  const heading = `<header class="help-intro"><nav aria-label="Breadcrumb"><a href="/help">Help</a></nav><h1>${guide.title}</h1><p>${guide.intro}</p></header>`;
  const contents = `<nav class="help-contents" id="topics" aria-labelledby="topics-heading"><h2 id="topics-heading">${guide.contents}</h2><ul>${links.join('')}</ul></nav>`;
  const intro = /<header class="help-intro">[\s\S]*?<\/header>/;
  if (!intro.test(template)) throw Error('Help template is missing its introduction.');
  return template.replace('<title>Help |', '<title>'+guide.title+' |')
    .replace(intro, () => [heading, contents, ...sections].join('\n'));
}
