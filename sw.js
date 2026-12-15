// Laf Olur service worker: yalnızca bildirimler. Önbellek tutmaz (her sürüm doğrudan sunucudan gelir).
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  event.waitUntil((async () => {
    const list = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const visible = list.find((client) => client.visibilityState === "visible");
    if (visible) {
      // Uygulama ekrandaysa bildirim yerine uygulama içinde gösterilir.
      visible.postMessage({ type: "lafolur-push", data });
      return;
    }
    await self.registration.showNotification(data.title || "Laf Olur", {
      body: data.body || "",
      tag: data.tag || "lafolur",
      renotify: true,
      icon: "assets/logo/lafolur-icon-192.png",
      lang: "tr",
      data: { url: data.url || "./" },
    });
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "./", self.registration.scope).href;
  event.waitUntil((async () => {
    const list = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of list) {
      if (client.url.startsWith(self.registration.scope)) {
        await client.focus();
        client.postMessage({ type: "lafolur-open", url });
        return;
      }
    }
    await self.clients.openWindow(url);
  })());
});
