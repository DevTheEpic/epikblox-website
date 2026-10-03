import {readdir, readFile, writeFile} from 'node:fs/promises';
import {join, relative, sep} from 'node:path';

export function addSiteFooter(html, {game = false, year = new Date().getUTCFullYear()} = {}) {
  if (!/^\s*<!doctype html>/i.test(html)) return html;
  if (!/<\/head\s*>/i.test(html) || !/<\/body\s*>/i.test(html)) {
    throw new Error('Cannot add a footer to an incomplete HTML document.');
  }

  if(game) {
    return html.replace(/<footer\b[^>]*>[\s\S]*?<\/footer\s*>/gi,'')
      .replace(/<link\b[^>]*href=["']\/shared-footer\.css["'][^>]*>/gi,'');
  }

  const links = game ? [
    ['/terms', 'Terms of Service'],
    ['/privacy', 'Privacy Policy']
  ] : [
    ['/about', 'About EpikBlox'],
    ['/parents', 'Parents'],
    ['/BrickNews', 'BrickNews'],
    ['/terms', 'Terms of Service'],
    ['/privacy', 'Privacy Policy']
  ];
  const target = game ? ' target="_blank" rel="noopener noreferrer"' : '';
  const footer = `<footer class="site-footer${game ? ' site-footer-game' : ''}" id="site-footer">
    <nav aria-label="Footer">
      ${links.map(([href, label]) => `<a href="${href}"${target}>${label}</a>`).join('\n      ')}
    </nav>${game ? '' : `
    &copy; EpikBlox Corporation <span data-year>${year}</span>`}
  </footer>`;
  const existing = /<footer\b[^>]*\bclass\s*=\s*["'][^"']*\bsite-footer\b[^"']*["'][^>]*>[\s\S]*?<\/footer\s*>/i;

  if (existing.test(html)) {
    html = html.replace(existing, () => footer);
  } else {
    const position = html.toLowerCase().lastIndexOf('</body');
    html = html.slice(0, position) + '  ' + footer + '\n' + html.slice(position);
  }

  if (!/\bhref\s*=\s*["']\/shared-footer\.css["']/i.test(html)) {
    const position = html.toLowerCase().lastIndexOf('</head');
    html = html.slice(0, position) + '  <link rel="stylesheet" href="/shared-footer.css">\n' + html.slice(position);
  }

  if (game) {
    html = html.replace(/<body\b([^>]*)>/i, (tag, attributes) =>
      /\bdata-game-page\b/i.test(attributes) ? tag : `<body${attributes} data-game-page>`
    );
  }
  return html;
}

export async function installSiteFooters(directory) {
  async function visit(folder) {
    for (const entry of await readdir(folder, {withFileTypes: true})) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) {
        await visit(path);
      } else if (entry.isFile() && /\.html?$/i.test(entry.name)) {
        const route = relative(directory, path).split(sep).join('/');
        const original = await readFile(path, 'utf8');
        const updated = addSiteFooter(original, {game: route.startsWith('play/')});
        if (updated !== original) await writeFile(path, updated);
      }
    }
  }
  await visit(directory);
}
