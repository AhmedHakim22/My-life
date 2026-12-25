// Opens مِرماح without a connection and shows the daily reminder. The build fills in the first three lines.
const VERSION = '__VERSION__';
const SCRIPT = '__SCRIPT__';
const FILES = ['__FILES__'];
/** A weak connection is treated like none after this long. */
const PATIENCE_MS = 3000;

const NAME = `mermah-${VERSION}`;

self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil(
    (async () => {
      const cache = await caches.open(NAME);
      const page = await fetch('/', { cache: 'reload' });
      // A page of another version would look for files that are not here.
      if (!page.ok || !(await page.clone().text()).includes(SCRIPT)) throw new Error('Not this version');
      await Promise.all(
        FILES.map(async file => {
          const answer = await fetch(file);
          // The site answers with its page for a file it does not have.
          if (!answer.ok || answer.headers.get('content-type')?.includes('text/html')) throw new Error(`Missing ${file}`);
          await cache.put(file, answer);
        })
      );
      await cache.put('/', page);
    })()
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(names => Promise.all(names.filter(name => name.startsWith('mermah-') && name !== NAME).map(name => caches.delete(name)))));
});

/** The newest page when it comes in time, or else the kept one. */
async function openPage(request) {
  const online = fetch(request);
  online.catch(() => {});
  const late = new Promise(done => setTimeout(done, PATIENCE_MS));
  const answer = await Promise.race([online, late]).catch(() => null);
  if (answer && answer.status < 500) return answer;
  return (await caches.match('/')) ?? online;
}

self.addEventListener('fetch', event => {
  const { request } = event;
  const { origin, pathname } = new URL(request.url);
  if (request.method !== 'GET' || origin !== self.location.origin) return;
  if (request.mode === 'navigate') event.respondWith(openPage(request));
  else if (FILES.includes(pathname)) event.respondWith(caches.match(pathname).then(kept => kept ?? fetch(request)));
});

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
