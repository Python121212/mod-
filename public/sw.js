/* MOD MEMO Service Worker
 * - アプリ本体はネット優先（更新をすぐ反映）
 * - 失敗したらキャッシュ（オフラインでもメモを開ける）
 * - メモは localStorage なので、シェルさえあれば完全にオフラインで動く
 * - API 呼び出し（/api/*）はキャッシュしない
 */
const VERSION = "v1";
const CACHE = `mod-memo-${VERSION}`;

/** 事前キャッシュする最低限のシェル */
const PRECACHE = ["/", "/manifest.webmanifest", "/sfx/minecraft_click.wav"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      // 失敗してもインストールは続行（オフライン用の保険なので）
      await Promise.allSettled(PRECACHE.map((u) => cache.add(new Request(u, { cache: "reload" }))));
      await self.skipWaiting();
    })()
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      // 古いバージョンのキャッシュを掃除
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
      await self.clients.claim();
    })()
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // 外部APIはそのまま
  if (url.pathname.startsWith("/api/")) return; // APIはキャッシュしない

  // ページ遷移: ネット優先 → だめならキャッシュしたシェル
  if (req.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          const fresh = await fetch(req);
          const cache = await caches.open(CACHE);
          cache.put("/", fresh.clone());
          return fresh;
        } catch {
          const cache = await caches.open(CACHE);
          return (await cache.match("/")) ?? Response.error();
        }
      })()
    );
    return;
  }

  // 静的ファイル（/_next/static, /tex, /sfx, アイコン等）: キャッシュ優先
  const isStatic =
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/tex/") ||
    url.pathname.startsWith("/sfx/") ||
    /\.(?:png|jpg|jpeg|svg|webp|ico|wav|mp3|woff2?)$/i.test(url.pathname);

  if (isStatic) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE);
        const hit = await cache.match(req);
        if (hit) return hit;
        try {
          const res = await fetch(req);
          if (res.ok) cache.put(req, res.clone());
          return res;
        } catch {
          return hit ?? Response.error();
        }
      })()
    );
  }
});
