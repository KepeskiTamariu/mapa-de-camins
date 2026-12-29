// Hace que la web se abra sin cobertura y enseña los mapas guardados. No guarda nada por su cuenta salvo la propia web.
const WEB = 'web-v1', MAPAS = 'mapas-v1';
const PIEZAS = ['./', 'manifest.webmanifest', 'icono-180.png', 'icono-192.png', 'icono-512.png', 'icono-192-redondo.png', 'icono-512-redondo.png'];

self.addEventListener('install', e => e.waitUntil((async () => {
  await (await caches.open(WEB)).addAll(PIEZAS.map(p => new Request(p, { cache: 'reload' })));
  await self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

// Primero la versión publicada; si en tres segundos no llega (sin cobertura o con muy poca), la guardada.
async function web(e, clave) {
  const c = await caches.open(WEB);
  const red = fetch(clave, { cache: 'no-cache' }).then(async r => { if (r.ok) await c.put(clave, r.clone()); return r; });
  e.waitUntil(red.catch(() => {}));
  const guardada = await c.match(clave);
  if (!guardada) return red;
  return Promise.race([red.then(r => r.ok ? r : guardada, () => guardada), new Promise(r => setTimeout(r, 3000, guardada))]);
}

self.addEventListener('fetch', e => {
  const { request } = e;
  if (request.method !== 'GET') return;
  const u = new URL(request.url), base = new URL('./', self.location);
  if (u.hostname === 'geoserveis.icgc.cat' && u.pathname.includes('/wmts/topografic/'))
    e.respondWith(caches.open(MAPAS).then(c => c.match(request.url)).then(r => r || fetch(request)));
  else if (u.origin === base.origin) {
    const pieza = u.pathname.replace(/index\.html$/, '');
    if (PIEZAS.some(p => new URL(p, base).pathname === pieza)) e.respondWith(web(e, new URL(pieza, base).href));
  }
});
