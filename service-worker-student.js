const CACHE_NAME = 'papertrack-student-v1';
const urlsToCache = [
  './index.html',
  './student.js',
  './utils.js',
  './config.js',
  './logo.png'
];

// Install event: Open a cache and add the core files to it
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => {
        console.log('Opened student cache');
        return cache.addAll(urlsToCache);
      })
  );
});

// Fetch event: Serve cached content when offline
self.addEventListener('fetch', event => {
  event.respondWith(
    caches.match(event.request)
      .then(response => {
        return response || fetch(event.request);
      })
  );
});