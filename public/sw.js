// Le message reçu est vide : on vient lire la dernière nouvelle avec la session de la personne.
self.addEventListener("push", (e) => e.waitUntil((async () => {
  const news = await fetch("/api/notifications").then((r) => (r.ok ? r.json() : []), () => []);
  const n = news.find((x) => !x.seen);
  await self.registration.showNotification("Firecamp", {
    body: n ? n.text : "Il y a du nouveau.", icon: "/icon-192.png", tag: n ? n.id : "firecamp",
    data: n ? `/#flamme=${n.flame_id}` : "/",
  });
})()));

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    if (!open) return self.clients.openWindow(e.notification.data);
    open.postMessage(e.notification.data);
    return open.focus();
  })());
});
