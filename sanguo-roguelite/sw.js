// Service Worker（v0.7.0）：離線快取與版本更新。
//   - 安裝時讀 precache.json，把程式殼（html／css／js／json）與全部素材放進快取 → 之後可完全離線遊玩。
//   - 程式殼走「網路優先、失敗用快取」：線上時永遠拿最新版，不會卡舊碼。
//   - 素材（assets/、icons/）走「快取優先」：省流量、離線可用。
//   - 新版本：VERSION 由 tools/build_sw.py 依檔案雜湊寫入；內容一變 → 瀏覽器偵測到新 SW → 頁面顯示「新版本可用」，
//     玩家按「重新整理」才切換（postMessage('skipWaiting')），不會在戰鬥中途被換版。
const VERSION = '0.8.0-205b1237e6';
const CACHE = `sanguo-${VERSION}`;

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const res = await fetch('precache.json', { cache: 'no-cache' });
      const list = (await res.json()).files || [];
      // 分批加入，單一檔案失敗不影響其他（缺圖時遊戲本來就有佔位降級）
      const batch = 24;
      for (let i = 0; i < list.length; i += batch) {
        await Promise.all(list.slice(i, i + batch).map((u) => cache.add(new Request(u, { cache: 'no-cache' })).catch(() => {})));
      }
      // 第一次安裝（沒有舊版在控制頁面）直接啟用；更新版則等玩家確認
      if (!self.registration.active) await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const k of await caches.keys()) if (k.startsWith('sanguo-') && k !== CACHE) await caches.delete(k);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'skipWaiting') self.skipWaiting();
  else if (event.data === 'version') event.source?.postMessage({ type: 'version', version: VERSION });
});

const isAsset = (url) => /\/(assets|icons)\//.test(url.pathname);

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (isAsset(url)) {
    event.respondWith(
      (async () => {
        const hit = await caches.match(req, { ignoreSearch: true });
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) (await caches.open(CACHE)).put(req, res.clone());
        return res;
      })(),
    );
    return;
  }
  event.respondWith(
    (async () => {
      try {
        const res = await fetch(req);
        if (res.ok) (await caches.open(CACHE)).put(req, res.clone());
        return res;
      } catch (e) {
        const hit = await caches.match(req, { ignoreSearch: true });
        if (hit) return hit;
        if (req.mode === 'navigate') return (await caches.match('index.html')) || Response.error();
        return Response.error();
      }
    })(),
  );
});
