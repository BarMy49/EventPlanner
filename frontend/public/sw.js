// Shows notifications from the server, also when the app is not open.

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

const openApps = () => self.clients.matchAll({ type: 'window', includeUncontrolled: true });

self.addEventListener('push', (event) => {
  const { id, proposal_id: proposalId, title, body } = event.data.json();
  event.waitUntil(Promise.all([
    self.registration.showNotification(title, {
      body,
      icon: '/icon-192.png',
      // A newer notification about the same event replaces the older one.
      tag: proposalId ? `event-${proposalId}` : `notification-${id}`,
      renotify: true,
      data: { proposalId },
    }),
    openApps().then((apps) => apps.forEach((app) => app.postMessage({ type: 'notification' }))),
  ]));
});

self.addEventListener('notificationclick', (event) => {
  const { proposalId } = event.notification.data;
  event.notification.close();
  event.waitUntil(openApps().then(async ([app]) => {
    if (!app) {
      await self.clients.openWindow(proposalId ? `/?wydarzenie=${proposalId}` : '/');
      return;
    }
    await app.focus();
    app.postMessage({ type: 'open', proposalId });
  }));
});
