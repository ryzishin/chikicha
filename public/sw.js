/**
 * CHIKICHA — offline service worker.
 *
 * The whole point: once a player has loaded the app once, the PWA keeps
 * working with zero internet (WLAN hotspot multiplayer, vs AI, everything).
 *
 * Strategy:
 *   - Navigations (HTML): network-first, fall back to the cached shell.
 *   - Assets: network-first with cache fallback — fresh whenever online,
 *     fully cached when offline. (Cache-first would pin dev-mode chunks and
 *     serve stale builds; network-first keeps the cache permanently warm.)
 */

const CACHE = 'chikicha-v3'
const PRECACHE = [
  '/',
  '/manifest.json',
  '/chikicha-icon.svg',
  '/logo.svg',
]

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      Promise.allSettled(PRECACHE.map((url) => cache.add(new Request(url, { cache: 'reload' })))),
    ).then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return

  // Never intercept the dev/HMR websocket or socket.io traffic.
  if (url.pathname.startsWith('/socket.io')) return

  // Page navigations: network-first so updates land when online; offline
  // falls back to the cached shell.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).then((res) => {
        if (res.ok) {
          const copy = res.clone()
          caches.open(CACHE).then((c) => c.put('/', copy))
        }
        return res
      }).catch(() => caches.match('/').then((hit) => hit || new Response('Offline — open Chikicha once while online.', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      }))),
    )
    return
  }

  // Everything else same-origin: network-first with cache fallback, and
  // refresh the cache on every successful fetch (stale-while-revalidate).
  event.respondWith(
    fetch(req).then((res) => {
      if (res.ok) {
        const copy = res.clone()
        caches.open(CACHE).then((c) => c.put(req, copy))
      }
      return res
    }).catch(() =>
      caches.match(req).then((hit) => hit || caches.match('/')),
    ),
  )
})
