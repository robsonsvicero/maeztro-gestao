self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = {};
  }

  const title = payload.title === 'Maeztro' ? payload.title : 'Maeztro';
  const body = typeof payload.body === 'string' && payload.body.length <= 120
    ? payload.body
    : 'Você tem um novo aviso';

  event.waitUntil(self.registration.showNotification(title, {
    body,
    icon: '/logo_maeztro.webp',
    badge: '/favicon.ico',
    data: { path: '/Automations' },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const destination = '/login?next=%2FAutomations';
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if ('focus' in client) {
        await client.navigate(destination);
        return client.focus();
      }
    }
    return self.clients.openWindow(destination);
  })());
});
