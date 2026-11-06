export function header124HTML(html) {
  if (html.includes('src="/new/header124.js"')) return html;
  return html.replace('</head>', '<link rel="stylesheet" href="/new/header124.css"><script type="module" src="/new/header124.js"></script></head>');
}
