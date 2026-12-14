// Reid portal service worker: shows phone/computer notifications and opens the right task when tapped.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("push", (e) => {
  let m = {}; try { m = e.data ? e.data.json() : {}; } catch (_) { m = { title: "Reid", body: e.data?.text() }; }
  e.waitUntil(self.registration.showNotification(m.title || "Reid", {
    body: m.body || "", icon: "/app/icon-512.png", badge: "/app/icon-512.png", tag: m.tag || undefined, renotify: !!m.tag, data: { url: m.url || "/app/" } }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = e.notification.data?.url || "/app/";
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of all) if (c.url.includes("/app/")) { await c.focus(); c.postMessage({ open: url }); return; }
    await self.clients.openWindow(url);
  })());
});
