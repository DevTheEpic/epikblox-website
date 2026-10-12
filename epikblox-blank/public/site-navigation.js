export function installNavigation(header, win = window) {
  if (!header || header.dataset.navigationReady) return;
  header.dataset.navigationReady = 'true';
  const doc = header.ownerDocument, panel = header.querySelector('#site-navigation');
  const toggle = header.querySelector('#site-menu-toggle'), close = header.querySelector('#site-menu-close');
  const backdrop = header.querySelector('.site-menu-backdrop'), more = header.querySelector('.site-more');
  if (!panel || !toggle || !close || !backdrop) return;
  const compact = win.matchMedia('(max-width: 1100px), (pointer: coarse)');
  let opened = false, previousFocus, oldOverflow, inerted = [];
  const focusable = () => [...panel.querySelectorAll('a[href],button,summary,[tabindex="0"]')].filter(el => !el.hidden && !el.disabled && el.getClientRects().length);
  function setOpen(value, restoreFocus = true) {
    value = !!value && compact.matches;
    if (value === opened) return;
    opened = value;
    header.classList.toggle('navigation-open', value);
    toggle.setAttribute('aria-expanded', String(value));
    toggle.setAttribute('aria-label', value ? 'Close navigation' : 'Open navigation');
    backdrop.hidden = !value;
    panel.inert = compact.matches && !value;
    if (value) {
      previousFocus = doc.activeElement; oldOverflow = doc.body.style.overflow;
      doc.body.style.overflow = 'hidden';
      panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true'); panel.setAttribute('aria-label', 'Navigation');
      for (let node = panel; node && node !== doc.body; node = node.parentElement) {
        for (const sibling of node.parentElement.children) {
          if (sibling !== node && sibling !== backdrop && !sibling.inert) { sibling.inert = true; inerted.push(sibling); }
        }
      }
      close.focus();
    } else {
      for (const node of inerted) node.inert = false;
      inerted = []; doc.body.style.overflow = oldOverflow || '';
      panel.removeAttribute('role'); panel.removeAttribute('aria-modal'); panel.removeAttribute('aria-label');
      if (restoreFocus) (previousFocus?.isConnected ? previousFocus : toggle).focus();
    }
  }
  function resize() { setOpen(false, false); panel.inert = compact.matches; more.open = compact.matches; }
  toggle.addEventListener('click', () => setOpen(!opened));
  close.addEventListener('click', () => setOpen(false));
  backdrop.addEventListener('click', () => setOpen(false));
  panel.addEventListener('click', event => { if (event.target.closest('a[href]')) { setOpen(false, false); if (!compact.matches) more.open = false; } });
  doc.addEventListener('keydown', event => {
    if (event.key === 'Escape') { if (opened) { event.preventDefault(); setOpen(false); } else if (!compact.matches) more.open = false; }
    if (opened && event.key === 'Tab') {
      const items = focusable(), first = items[0], last = items.at(-1);
      if (event.shiftKey && (doc.activeElement === first || !panel.contains(doc.activeElement))) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && (doc.activeElement === last || !panel.contains(doc.activeElement))) { event.preventDefault(); first?.focus(); }
    }
  });
  doc.addEventListener('click', event => { if (!compact.matches && !more.contains(event.target)) more.open = false; });
  compact.addEventListener('change', resize);
  if (doc.documentElement.dataset.epikApp) header.querySelectorAll('[data-browser-only]').forEach(el => el.remove());
  if(doc.documentElement.dataset.epikApp==='android'){
    const link=doc.createElement('a');link.href='/app/check-updates';link.textContent='App updates';link.dataset.icon='refresh';header.querySelector('.site-extra-links')?.append(link);
  }
  resize();
}
