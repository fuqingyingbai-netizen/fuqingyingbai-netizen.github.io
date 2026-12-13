/* Adapt Chirpy controls without replacing its drawer or theme state. */
document.addEventListener('DOMContentLoaded', () => {
  const sidebarTrigger = document.getElementById('sidebar-trigger');
  const sidebar = document.getElementById('sidebar');
  const main = document.getElementById('main-wrapper');
  if (sidebarTrigger && sidebar && main) {
    const mobileMenu = window.matchMedia('(max-width: 849px)');
    let wasOpen = false;
    sidebarTrigger.setAttribute('aria-controls', 'sidebar');
    sidebar.setAttribute('aria-label', '网站导航');
    const parentPath = document.body.dataset.navParent;
    const currentLink = sidebar.querySelector('nav .nav-item.active a') ||
      [...sidebar.querySelectorAll('nav a')].find(link => new URL(link.href).pathname === parentPath);
    if (currentLink) {
      currentLink.closest('.nav-item')?.classList.add('active');
      currentLink.setAttribute('aria-current', new URL(currentLink.href).pathname === location.pathname ? 'page' : 'location');
    }
    function syncMenu() {
      const open = mobileMenu.matches && document.body.hasAttribute('sidebar-display');
      sidebarTrigger.setAttribute('aria-expanded', String(open));
      sidebarTrigger.setAttribute('aria-label', open ? '关闭导航菜单' : '打开导航菜单');
      sidebar.inert = mobileMenu.matches ? !open : document.documentElement.hasAttribute('data-sidebar-collapsed');
      main.inert = open;
      if (open && !wasOpen) {
        const group = currentLink?.closest('details');
        if (group) group.open = true;
        (currentLink || sidebar.querySelector('nav a'))?.focus({ preventScroll: true });
      }
      if (!open && wasOpen && mobileMenu.matches) sidebarTrigger.focus({ preventScroll: true });
      wasOpen = open;
    }
    new MutationObserver(syncMenu).observe(document.body, { attributes: true, attributeFilter: ['sidebar-display'] });
    new MutationObserver(syncMenu).observe(document.documentElement, { attributes: true, attributeFilter: ['data-sidebar-collapsed'] });
    mobileMenu.addEventListener('change', (event) => {
      // Keep the theme's internal flag and mask in sync when rotating.
      if (!event.matches && document.body.hasAttribute('sidebar-display')) {
        sidebarTrigger.click();
      }
      syncMenu();
    });
    document.addEventListener('keydown', (event) => {
      if (!mobileMenu.matches || !document.body.hasAttribute('sidebar-display')) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        sidebarTrigger.click();
      } else if (event.key === 'Tab') {
        const items = [...sidebar.querySelectorAll('a[href], button:not([disabled]), summary, [tabindex="0"]')]
          .filter(el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
        const first = items[0], last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault(); last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault(); first?.focus();
        }
      }
    });
    syncMenu();
  }
  document.getElementById('mode-toggle')?.setAttribute('aria-label', '切换显示主题');
  document.querySelectorAll('.toc-trigger').forEach(button => button.setAttribute('aria-label', '打开文章目录'));
  const backToTop = document.getElementById('back-to-top');
  if (backToTop) backToTop.setAttribute('aria-label', '返回顶部');
  document.querySelectorAll('a.anchor').forEach((anchor) => {
    const heading = anchor.parentElement;
    anchor.setAttribute('aria-label', `链接到：${heading.textContent.trim()}`);
  });

  const avatar = document.querySelector('#avatar[data-station-url]');
  if (!avatar) return;
  avatar.title = '单击返回首页 · 双击进入研究站';
  avatar.setAttribute('aria-label', '返回首页，双击或按 Shift+Enter 进入研究站');
  avatar.setAttribute('aria-keyshortcuts', 'Shift+Enter');
  let homeTimer;
  const cancelHome = () => {
    clearTimeout(homeTimer);
    homeTimer = null;
  };
  function enterStation() {
    cancelHome();
    location.assign(avatar.dataset.stationUrl);
  }
  avatar.addEventListener('click', event => {
    // Only defer plain pointer clicks. Keep keyboard and modified links native.
    if (event.defaultPrevented || event.detail === 0 || event.button !== 0 ||
        event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) {
      cancelHome();
      return;
    }
    event.preventDefault();
    if (homeTimer) enterStation();
    else homeTimer = setTimeout(() => {
      homeTimer = null;
      location.assign(avatar.href);
    }, 450);
  });
  avatar.addEventListener('keydown', event => {
    if (event.key === 'Enter' && event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      if (!event.repeat) enterStation();
    }
  });
  avatar.addEventListener('blur', cancelHome);
  window.addEventListener('pagehide', cancelHome);
});
