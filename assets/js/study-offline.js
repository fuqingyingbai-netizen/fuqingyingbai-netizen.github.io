(() => {
  'use strict';
  const worker = document.currentScript.dataset.worker;
  const banner = document.querySelector('[data-app-update]');
  const update = banner.querySelector('button');
  const status = document.querySelector('[data-cache-status]');
  const network = document.querySelector('[data-offline-status]');
  let ready = false;
  const install = document.querySelector('[data-install-desk]');
  const installMessage = document.querySelector('[data-install-message]');
  let pendingInstall;
  window.addEventListener('beforeinstallprompt', event => {
    if (window.matchMedia('(display-mode: standalone)').matches) return;
    event.preventDefault();
    pendingInstall = event;
    install.hidden = false;
  });
  install.addEventListener('click', async () => {
    const request = pendingInstall;
    if (!request) return;
    pendingInstall = null;
    install.hidden = true;
    try {
      await request.prompt();
    } catch {
      installMessage.textContent = '未能打开安装提示，可从浏览器菜单安装。';
    }
  });
  window.addEventListener('appinstalled', () => {
    pendingInstall = null;
    install.hidden = true;
    installMessage.textContent = '手帐已安装。';
  });

  function describe() {
    network.hidden = navigator.onLine;
    network.textContent = ready
      ? '当前离线，可照常记录。查询 DOI 需要联网。'
      : '当前离线，页面可能无法重新打开，请先保存记录。';
    status.textContent = ready
      ? '已准备好离线使用。记录只保存在当前浏览器。'
      : '记录只保存在当前浏览器。离线页面尚未准备好。';
  }
  window.addEventListener('online', describe);
  window.addEventListener('offline', describe);
  describe();

  async function register() {
    if (!('serviceWorker' in navigator)) return;
    // Reuse the site's worker. Its versioned cache is also used by the installed window.
    const registration = await navigator.serviceWorker.register(worker);
    if (!registration) return;
    function checkUpdate() {
      banner.hidden = !registration.waiting || !navigator.serviceWorker.controller;
    }
    function watchInstall() {
      registration.installing?.addEventListener('statechange', checkUpdate);
    }
    registration.addEventListener('updatefound', watchInstall);
    watchInstall();
    checkUpdate();

    update.addEventListener('click', () => {
      if (!registration.waiting) {
        location.reload();
        return;
      }
      update.disabled = true;
      navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
      registration.waiting.postMessage('SKIP_WAITING');
    });

    await navigator.serviceWorker.ready;
    const pages = ['./', './literature/', './journal/'];
    const shells = await Promise.all(pages.map(path => caches.match(new URL(path, location.href))));
    ready = shells.every(response => response?.ok);
    describe();
  }
  register().catch(describe);
})();
