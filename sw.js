const CACHE_NAME = 'ratios-v1';

self.addEventListener('install', (event) => {
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((cacheNames) => {
            return Promise.all(
                cacheNames.map((cacheName) => caches.delete(cacheName))
            );
        }).then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (event) => {
    event.respondWith(
        fetch(event.request, {
            cache: 'no-store'
        }).catch(() => {
            return new Response('Network error', {
                status: 408,
                headers: { 'Content-Type': 'text/plain' }
            });
        })
    );
});
