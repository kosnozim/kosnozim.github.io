/* Загрузчик, иконка и шрифты лежат на устройстве: сайт открывается сразу и без связи. Данные через этот файл не проходят. */
const SHELL = 'life-shell-1', FONTS = 'life-fonts', FILES = ['./', 'load.js', 'icon-180.png'];
const root = new URL('./', location.href);
self.addEventListener('install', e => e.waitUntil((async () => {
  const box = await caches.open(SHELL);
  await Promise.all(FILES.map(async f => box.put(new URL(f, root).href, await fetch(f, { cache: 'reload' }))));
  await self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith('life-shell-') && name !== SHELL) await caches.delete(name);
  await self.clients.claim();
})()));
/** Сразу отдаём копию, а свежую берём следом: она пригодится в следующий раз. */
async function fromDevice(name, key, request, event) {
  const box = await caches.open(name), old = await box.match(key);
  const fresh = fetch(request).then(async r => { if (r.ok) await box.put(key, r.clone()); return r; });
  if (!old) return fresh;
  event.waitUntil(fresh.catch(() => {}));
  return old;
}
self.addEventListener('fetch', e => {
  const { request } = e, url = new URL(request.url);
  if (request.method !== 'GET') return;
  if (url.origin === root.origin) {
    const page = request.mode === 'navigate' && [root.pathname, root.pathname + 'index.html'].includes(url.pathname);
    const key = page ? root.href : root.origin + url.pathname;
    if (page || FILES.some(f => new URL(f, root).href === key)) e.respondWith(fromDevice(SHELL, key, page ? new Request(root.href, { cache: 'no-cache' }) : new Request(key, { cache: 'no-cache' }), e));
  } else if (/^fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) {
    e.respondWith((async () => { const box = await caches.open(FONTS), old = await box.match(url.href); if (old) return old; const r = await fetch(url.href, { mode: 'cors', credentials: 'omit' }); if (r.ok) await box.put(url.href, r.clone()); return r; })());
  }
});
