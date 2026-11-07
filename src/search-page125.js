export function searchPageHTML125(html) {
  html = html.replace(/src=["']\/search115\.js(?:\?[^"']*)?["']/g, 'src="/new/search125.js"');
  html = html.replace(/<form\b[^>]*\bid=["']navbar-universal-search["'][^>]*>/gi, tag => tag.replace(/\baction=["'][^"']*["']/i, 'action="/new/search/"'));
  if (!html.includes('href="/new/search125.css"')) html = html.replace('</head>', '<link rel="stylesheet" href="/new/search125.css"></head>');
  return html;
}
