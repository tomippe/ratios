// Service Worker for ratios PWA — app shell precache + network-first updates

const PRECACHE_URLS = [
    './',
    './index.html',
    './style.css',
    './script.js',
    './favicon.png',
    './apple-touch-icon.png',
    './apps-logo.svg',
];

let cacheNamePromise = null;

function getCacheName() {
    if (!cacheNamePromise) {
        cacheNamePromise = fetch('./manifest.json', { cache: 'no-store' })
            .then((response) => response.json())
            .then((manifest) => `ratios-v${manifest.version || '1'}`)
            .catch(() => 'ratios-v1');
    }
    return cacheNamePromise;
}

function isSameOrigin(url) {
    return url.origin === self.location.origin;
}

function isShellAsset(pathname) {
    const base = pathname.replace(/\/$/, '').split('/').pop() || 'index.html';
    return [
        'index.html',
        'style.css',
        'script.js',
        'favicon.png',
        'apple-touch-icon.png',
        'apps-logo.svg',
    ].includes(base) || pathname.endsWith('/run/') || pathname.endsWith('/run');
}

self.addEventListener('install', (event) => {
    event.waitUntil(
        getCacheName()
            .then((cacheName) => caches.open(cacheName))
            .then((cache) => cache.addAll(PRECACHE_URLS))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        getCacheName()
            .then((cacheName) =>
                caches.keys().then((names) =>
                    Promise.all(
                        names
                            .filter((name) => name.startsWith('ratios-') && name !== cacheName)
                            .map((name) => caches.delete(name))
                    )
                )
            )
            .then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (event) => {
    const { request } = event;
    if (request.method !== 'GET') {
        return;
    }

    const url = new URL(request.url);
    if (!isSameOrigin(url)) {
        return;
    }

    const path = url.pathname;
    if (path.endsWith('/sw.js') || path.endsWith('/manifest.json')) {
        event.respondWith(fetch(request, { cache: 'no-store' }));
        return;
    }

    if (request.mode === 'navigate') {
        event.respondWith(
            fetch(request, { cache: 'no-store' }).catch(async () => {
                const cached = await caches.match('./index.html', { ignoreSearch: true });
                if (cached) {
                    return cached;
                }
                return caches.match('./', { ignoreSearch: true });
            })
        );
        return;
    }

    if (!isShellAsset(path)) {
        event.respondWith(fetch(request, { cache: 'no-store' }));
        return;
    }

    event.respondWith(
        (async () => {
            const cacheName = await getCacheName();
            const cached = await caches.match(request, { ignoreSearch: true });
            const networkPromise = fetch(request, { cache: 'no-store' })
                .then((response) => {
                    if (response.ok) {
                        const copy = response.clone();
                        caches.open(cacheName).then((cache) => cache.put(request, copy));
                    }
                    return response;
                })
                .catch(() => null);
            const network = await networkPromise;
            return network || cached || new Response('', { status: 504 });
        })()
    );
});