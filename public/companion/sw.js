// Retired service worker. The Device Bridge PWA moved to /device-bridge-mobile/ and /companion is now the Companion AI
// chat. Phones and browsers that installed the old PWA still have a worker registered at scope /companion/ that would
// serve a cached Device Bridge shell for /companion. This replacement takes over, wipes its caches and unregisters
// itself, then reloads open clients so they reach the live pages.
self.addEventListener("install", () => self.skipWaiting())
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const k of await caches.keys()) await caches.delete(k)
      await self.registration.unregister()
      for (const c of await self.clients.matchAll({ type: "window" })) c.navigate(c.url)
    })(),
  )
})
