// Notifications only. Never cache authenticated pages, media or API responses.
self.addEventListener("install", (event) =>
  event.waitUntil(self.skipWaiting()),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(self.clients.claim()),
);
self.addEventListener("push", (event) => {
  const message = event.data?.json() || {};
  event.waitUntil(
    self.registration.showNotification(message.title || "SoftMeet", {
      body: message.body,
      icon: "/icon-192.png",
      tag: message.tag,
      data: { room: message.room, start: message.start },
    }),
  );
});
self.addEventListener("notificationclick", (event) => {
  const { room, start, chat } = event.notification.data || {};
  event.notification.close();
  event.waitUntil(
    (async () => {
      const url = new URL("/", self.location.origin);
      if (typeof room === "string" && /^[a-z0-9]{7}$/.test(room))
        url.pathname = "/" + room;
      else if (Number.isSafeInteger(start))
        url.searchParams.set("calendar", String(start));
      const windows = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      const same = windows.find((client) => client.url === url.href);
      if (same && !url.search) {
        if (chat) same.postMessage("open-chat");
        return same.focus();
      }
      return self.clients.openWindow(url.href);
    })(),
  );
});
