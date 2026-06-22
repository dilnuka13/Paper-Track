const CACHE_NAME = 'papertrack-admin-v1';
const urlsToCache = [
  './admin.html',
  './admin.js',
  './utils.js',
  './config.js',
  './logo.png'
];

// Install event: Open a cache and add the core files to it
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => {
        console.log('Opened cache');
        return cache.addAll(urlsToCache);
      })
  );
});

// Fetch event: Serve cached content when offline
self.addEventListener('fetch', event => {
  event.respondWith(
    caches.match(event.request)
      .then(response => {
        // Cache hit - return response
        return response || fetch(event.request);
      })
  );
});