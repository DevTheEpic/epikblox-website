import {palette} from '/avatars.js';

const grid = document.getElementById('catalog');

for (const [name,color] of Object.entries(palette)) {
  const item = document.createElement('article');
  item.className = 'catalog-item';

  const link = document.createElement('a');
  link.href = '/character';
  link.setAttribute(
    'aria-label',
    'Customize your character with '+name.toLowerCase()
  );

  const swatch = document.createElement('span');
  swatch.className = 'swatch';
  swatch.style.backgroundColor = color;

  const title = document.createElement('h2');
  title.textContent = name;

  const description = document.createElement('span');
  description.className = 'muted';
  description.textContent = 'Free body color';

  link.append(swatch,title);
  item.append(link,description);
  grid.append(item);
}
