(async () => {
  const placeholder = document.getElementById('shared-header');
  let header = document.getElementById('site-header');
  if (!placeholder && !header) return;

  try {
    const session=import('/site.js').then(({getSession})=>getSession());
    session.catch(()=>{});
    if(!header){
    const response = await fetch('/navbar.html',{
      signal:AbortSignal.timeout(8000)
    });

    if (!response.ok) throw new Error('Navigation unavailable.');

    const page = new DOMParser().parseFromString(
      await response.text(),
      'text/html'
    );

    header = page.getElementById('site-header');
    if (!header) throw new Error('Navigation unavailable.');

    placeholder.replaceWith(header);
    }

    const {installNavigation} = await import('/site-navigation.js?v=2');
    installNavigation(header);
    const path = location.pathname.replace(/\/+$/,'') || '/home';

    header.querySelectorAll('.site-nav a').forEach(link => {
      if (link.getAttribute('href').replace(/\/+$/,'') === path) {
        link.setAttribute('aria-current','page');
      }
    });

    const {setNames} = await import('/site.js');
    const user = await session;

    header.querySelector('[data-guest]').hidden = Boolean(user.loggedIn);
    header.querySelector('[data-member]').hidden = !user.loggedIn;

    if (user.loggedIn) setNames(user);
    if(user.loggedIn){const link=document.createElement('a');link.href='/build';link.textContent='Build';if(path==='/build')link.setAttribute('aria-current','page');header.querySelector('.site-extra-links')?.append(link);}
    if(user.canCreate){const link=document.createElement('a');link.href='/create';link.className='site-create';link.textContent='Create';if(path.startsWith('/create'))link.setAttribute('aria-current','page');header.querySelector('.site-extra-links')?.append(link);}
    if(user.admin){const link=document.createElement('a');link.href='/admin';link.textContent='Admin';if(path==='/admin')link.setAttribute('aria-current','page');header.querySelector('.site-extra-links')?.append(link);}
  } catch {
    if (placeholder?.isConnected) {
      const link = document.createElement('a');
      link.href = '/home';
      link.textContent = 'EpikBlox Home';
      placeholder.replaceChildren(link);
    }
  }
})();
