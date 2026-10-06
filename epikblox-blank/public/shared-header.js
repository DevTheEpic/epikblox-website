(async () => {
  const placeholder = document.getElementById('shared-header');
  if (!placeholder) return;

  try {
    const response = await fetch('/navbar.html',{
      cache:'no-store',
      signal:AbortSignal.timeout(15000)
    });

    if (!response.ok) throw new Error('Navigation unavailable.');

    const page = new DOMParser().parseFromString(
      await response.text(),
      'text/html'
    );

    const header = page.getElementById('site-header');
    if (!header) throw new Error('Navigation unavailable.');

    placeholder.replaceWith(header);

    const path = location.pathname.replace(/\/+$/,'') || '/home';

    header.querySelectorAll('.site-nav a').forEach(link => {
      if (link.getAttribute('href') === path) {
        link.setAttribute('aria-current','page');
      }
    });

    const {getSession,setNames} = await import('/site.js');
    const user = await getSession();

    header.querySelector('[data-guest]').hidden = Boolean(user.loggedIn);
    header.querySelector('[data-member]').hidden = !user.loggedIn;

    if (user.loggedIn) setNames(user);
    if(user.canBuild){const link=document.createElement('a');link.href='/build';link.textContent='Build';if(path==='/build')link.setAttribute('aria-current','page');header.querySelector('.site-nav')?.append(link);}
    if(user.canCreate){const link=document.createElement('a');link.href='/create';link.className='site-create';link.textContent='Create';if(path.startsWith('/create'))link.setAttribute('aria-current','page');header.querySelector('.site-nav')?.append(link);}
    if(user.admin){const link=document.createElement('a');link.href='/admin';link.textContent='Admin';if(path==='/admin')link.setAttribute('aria-current','page');header.querySelector('.site-nav')?.append(link);}
  } catch {
    if (placeholder.isConnected) {
      const link = document.createElement('a');
      link.href = '/home';
      link.textContent = 'EpikBlox Home';
      placeholder.replaceChildren(link);
    }
  }
})();
