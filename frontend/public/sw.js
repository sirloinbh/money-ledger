// Managed file. Edit it in sirloinbh/project-standards templates/app/frontend/public/
// Service worker: makes the app installable, and shows an offline notice. Rules in docs/pwa.md (central repository).
// - Pages: always from the network; when offline, offline.html. Pages are not cached, so data is never stale.
// - Everything else, /assets/ included: not touched. The browser's own cache keeps the hashed files (nginx sends them as immutable)
//   and drops old ones; a copy here would grow with every deploy (#1802).
// - Web Push: `push` shows a notification from the JSON payload { title, body, url, tag } (a repeated tag replaces
//   the earlier notification); `notificationclick` focuses a window already on the
//   url or opens it (same origin only, else '/'). Nothing happens unless an app subscribes to push.
// A new version installs on the next visit, takes over at once, and deletes the caches of older versions.
/* global self, caches */ // Service worker globals for ESLint.
const VERSION = 'v2';
const CACHE = `static-${VERSION}`;
const OFFLINE = '/offline.html';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.add(OFFLINE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

async function networkOrOffline(request) {
  try {
    return await fetch(request);
  } catch {
    return (await caches.match(OFFLINE)) ?? Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (request.mode === 'navigate') event.respondWith(networkOrOffline(request));
});

// Web Push. The payload is JSON { title, body, url, tag }; a missing or broken payload still shows a plain notification.
function readPayload(event) {
  try {
    const data = event.data ? event.data.json() : {};
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

// Only a URL on this app's origin is opened; anything else (or an invalid URL) goes to the start page.
function sameOriginUrl(value) {
  try {
    const url = new URL(typeof value === 'string' ? value : '/', self.location.origin);
    return url.origin === self.location.origin ? url.href : new URL('/', self.location.origin).href;
  } catch {
    return new URL('/', self.location.origin).href;
  }
}

self.addEventListener('push', (event) => {
  const payload = readPayload(event);
  const title = typeof payload.title === 'string' && payload.title ? payload.title : 'Notification';
  const options = { data: { url: sameOriginUrl(payload.url) }, icon: '/icons/icon-192.png' };
  if (typeof payload.body === 'string') options.body = payload.body;
  if (typeof payload.tag === 'string') options.tag = payload.tag;
  event.waitUntil(self.registration.showNotification(title, options));
});

// A window already on the url is focused; others are left alone (they may hold unsaved input), and the url opens in a new window.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = sameOriginUrl(event.notification.data && event.notification.data.url);
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows.find((client) => client.url === target);
      return open ? open.focus() : self.clients.openWindow(target);
    }),
  );
});

// Share target (features.shareTarget, #1318). The manifest sends a shared text, link and images as a POST to /share; this part of the
// worker keeps them in IndexedDB (database `share-target`, store `shares`) and redirects to /share?id=<id>, where the app's /share
// route reads them once with readShare() from lib/share-target.ts. Only text and raster images are kept: at most 3 files of 5 MB,
// of the types in SHARE_TYPES (never SVG); the rest is dropped and counted in `skipped`. Entries older than an hour are deleted.
/* global indexedDB */ // Service worker globals for ESLint.
const SHARE_DB = 'share-target';
const SHARE_STORE = 'shares';
const SHARE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'image/gif'];
const SHARE_MAX_FILES = 3;
const SHARE_MAX_BYTES = 5 * 1024 * 1024;
const SHARE_MAX_REQUEST_BYTES = SHARE_MAX_FILES * SHARE_MAX_BYTES + 256 * 1024;
const SHARE_MAX_TEXT = 2000;
const SHARE_TTL_MS = 60 * 60 * 1000;

function shareText(value, limit = SHARE_MAX_TEXT) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, limit) : '';
}

function openShareDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(SHARE_DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(SHARE_STORE, { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function saveShare(record) {
  const db = await openShareDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SHARE_STORE, 'readwrite');
    const store = tx.objectStore(SHARE_STORE);
    const all = store.getAll();
    all.onsuccess = () => {
      for (const old of all.result) if (old.createdAt < record.createdAt - SHARE_TTL_MS) store.delete(old.id);
      store.put(record);
    };
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = tx.onabort = () => {
      db.close();
      reject(tx.error);
    };
  });
}

function shareRedirect(query) {
  return Response.redirect(new URL(`/share?${query}`, self.location.origin).href, 303);
}

async function handleShare(request) {
  try {
    if (Number(request.headers.get('content-length')) > SHARE_MAX_REQUEST_BYTES) return shareRedirect('failed=1');
    const form = await request.formData();
    const sent = form.getAll('files').filter((file) => file && typeof file === 'object' && typeof file.size === 'number');
    const kept = sent.filter((file) => SHARE_TYPES.includes(file.type) && file.size > 0 && file.size <= SHARE_MAX_BYTES).slice(0, SHARE_MAX_FILES);
    const id = self.crypto.randomUUID();
    await saveShare({
      id,
      createdAt: Date.now(),
      title: shareText(form.get('title')),
      text: shareText(form.get('text')),
      url: shareText(form.get('url')),
      files: kept.map((file) => ({ name: shareText(file.name, 100), type: file.type, blob: file })),
      skipped: sent.length - kept.length,
    });
    return shareRedirect(`id=${id}`);
  } catch {
    return shareRedirect('failed=1');
  }
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method === 'POST' && url.origin === self.location.origin && url.pathname === '/share') event.respondWith(handleShare(event.request));
});
