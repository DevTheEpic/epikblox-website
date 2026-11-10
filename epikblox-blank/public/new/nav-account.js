export function updatePageAccount(header, user, href = path => path) {
  if (!header) return;
  const extras = header.querySelector('[data-account-pages]');
  if (extras && header.ownerDocument.documentElement.dataset.epikApp === 'android' && !extras.querySelector('[data-page-updates]')) {
    const updates = header.ownerDocument.createElement('a');
    updates.textContent = 'App updates';
    updates.href = '/app/check-updates';
    updates.setAttribute('data-page-updates', '');
    extras.append(updates);
  }
  if (!user) return;
  const signed = user.loggedIn === true;
  const id = user.playerId;
  const identity = header.querySelector('[data-page-identity]');
  if (identity) {
    const name = signed && typeof user.username === 'string' ? user.username : '';
    identity.querySelector('[data-page-name]').textContent = name;
    identity.hidden = !name;
  }
  const profile = header.querySelector('[data-page-profile]');
  if (profile) profile.setAttribute('href', href(signed && Number.isSafeInteger(id) && id > 0 ? '/users/'+id : signed ? '/account' : '/login'));
  const create = header.querySelector('[data-page-create]');
  if (create) create.setAttribute('href', href(signed && user.canCreate ? '/create' : '/assets/upload'));
  const guest = header.querySelector('[data-guest]');
  const member = header.querySelector('[data-member]');
  if (guest && member) {
    guest.hidden = signed;
    member.hidden = !signed;
  }
  if (!extras) return;
  const admin = extras.querySelector('[data-page-admin]');
  if (signed && user.admin && !admin) {
    const a = header.ownerDocument.createElement('a');
    a.textContent = 'Admin';
    a.setAttribute('href', href('/admin'));
    a.setAttribute('data-page-admin', '');
    extras.append(a);
  } else if (!(signed && user.admin)) admin?.remove();
}

export function markPageLinks(header, pathname) {
  if (!header) return;
  const normalize = path => path.replace(/^\/new(?=\/|$)/,'').replace(/\/+$/,'') || '/home';
  const current = normalize(pathname);
  for (const a of header.querySelectorAll('nav a[href]')) {
    const target = normalize(a.pathname);
    const active = target === current && !(a.hasAttribute('data-page-profile') && target.endsWith('/login'));
    if (active) a.setAttribute('aria-current','page');
    else a.removeAttribute('aria-current');
  }
}
