export function installNavigation(header, win = window) {
  if (!header || header.dataset.navigationReady) return;
  const doc = header.ownerDocument, panel = header.querySelector('#site-navigation');
  const toggle = header.querySelector('#site-menu-toggle'), close = header.querySelector('#site-menu-close');
  const backdrop = header.querySelector('.site-menu-backdrop');
  if (!panel || !toggle || !close || !backdrop) return;
  header.dataset.navigationReady = 'true';
  const compact = win.matchMedia('(max-width: 991px)');
  let opened = false, desktopCollapsed = false, previousFocus, oldOverflow, inerted = [];
  const focusable = () => [...panel.querySelectorAll('a[href],button,[tabindex="0"]')].filter(el => !el.hidden && !el.disabled && el.getClientRects().length);

  function updateState() {
    const visible = compact.matches ? opened : !desktopCollapsed;
    header.classList.toggle('navigation-open', compact.matches && opened);
    header.classList.toggle('navigation-collapsed', !compact.matches && desktopCollapsed);
    doc.documentElement.classList.toggle('site-sidebar-collapsed', !compact.matches && desktopCollapsed);
    toggle.setAttribute('aria-expanded', String(visible));
    toggle.setAttribute('aria-label', visible ? 'Close navigation' : 'Open navigation');
    backdrop.hidden = !(compact.matches && opened);
    panel.inert = !visible;
  }

  function setOpen(value, restoreFocus = true) {
    value = !!value && compact.matches;
    if (value === opened) { updateState(); return; }
    opened = value;
    if (value) {
      previousFocus = doc.activeElement; oldOverflow = doc.body.style.overflow;
      doc.body.style.overflow = 'hidden';
      panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true'); panel.setAttribute('aria-label', 'Navigation');
      for (let node = panel; node && node !== doc.body; node = node.parentElement) {
        for (const sibling of node.parentElement.children) {
          if (sibling !== node && sibling !== backdrop && !sibling.inert) { sibling.inert = true; inerted.push(sibling); }
        }
      }
      updateState();
      close.focus();
    } else {
      for (const node of inerted) node.inert = false;
      inerted = []; doc.body.style.overflow = oldOverflow || '';
      panel.removeAttribute('role'); panel.removeAttribute('aria-modal'); panel.removeAttribute('aria-label');
      updateState();
      if (restoreFocus) (previousFocus?.isConnected ? previousFocus : toggle).focus();
    }
  }

  function resize() { setOpen(false, false); updateState(); }
  toggle.addEventListener('click', () => {
    if (compact.matches) setOpen(!opened);
    else { desktopCollapsed = !desktopCollapsed; updateState(); }
  });
  close.addEventListener('click', () => setOpen(false));
  backdrop.addEventListener('click', () => setOpen(false));
  panel.addEventListener('click', event => { if (event.target.closest('a[href]')) setOpen(false, false); });
  doc.addEventListener('keydown', event => {
    if (event.key === 'Escape' && opened) { event.preventDefault(); setOpen(false); }
    if (opened && event.key === 'Tab') {
      const items = focusable(), first = items[0], last = items.at(-1);
      if (event.shiftKey && (doc.activeElement === first || !panel.contains(doc.activeElement))) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && (doc.activeElement === last || !panel.contains(doc.activeElement))) { event.preventDefault(); first?.focus(); }
    }
  });
  compact.addEventListener('change', resize);
  if (doc.documentElement.dataset.epikApp) header.querySelectorAll('[data-browser-only]').forEach(el => el.remove());
  if (doc.documentElement.dataset.epikApp === 'android') {
    const link = doc.createElement('a'); link.href = '/app/check-updates';
    const icon = doc.createElement('span'); icon.className = 'icon-nav-settings'; icon.setAttribute('aria-hidden', 'true');
    const label = doc.createElement('span'); label.textContent = 'App updates'; link.append(icon, label);
    header.querySelector('.site-extra-links')?.append(link);
  }
  resize();
}
