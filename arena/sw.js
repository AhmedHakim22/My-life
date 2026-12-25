// Shows the daily reminder. It keeps no pages and touches no requests.
self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('push', event => {
  let message = { title: 'مِرماح', body: '' };
  try {
    message = event.data.json();
  } catch {
    // Phones stop notifications that arrive and show nothing, so the name alone is shown.
  }
  event.waitUntil(self.registration.showNotification(message.title, { body: message.body, icon: '/arena/icon-192.png', tag: 'daily', dir: 'rtl', lang: 'ar' }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(([open]) => (open ? open.focus() : self.clients.openWindow('/')))
  );
});
