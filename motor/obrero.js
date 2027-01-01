// Calcula las rutas en el propio aparato (BRouter en WebAssembly), en segundo plano. Baja solo los caminos de la zona.
// "caminos/" es el archivo de BRouter para Cataluña cortado en cuadros de 1/8 de grado; "cab.bin" dice qué hay en cada sitio.
import { load } from './rt.js';
const D = 32, CAMINOS = 'caminos-v1', BASE = new URL('../caminos/', import.meta.url).href;
const dir = new Map(), hay = new Set(), bloques = new Map();
let motor, cab, bajado = 0, sinRed = false, nuevos = [], caja = null;

async function traer(k) {
  if (bloques.has(k) || !hay.has(k)) return;
  const url = BASE + k + '.bin';
  let r = caja && await caja.match(url).catch(() => null);
  if (!r) {
    r = await fetch(url);
    if (!r.ok) throw new Error('caminos');
    const copia = r.clone(), b = new Int8Array(await r.arrayBuffer());
    bajado += b.byteLength;
    bloques.set(k, b);
    if (caja) await caja.put(url, copia).catch(() => {});
    return;
  }
  bloques.set(k, new Int8Array(await r.arrayBuffer()));
}

// Un trozo que no se había previsto: el cálculo no puede esperar de otra forma.
function traerYa(k) {
  for (let i = 0; i < 3; i++) try {
    const x = new XMLHttpRequest();
    x.open('GET', BASE + k + '.bin', false);
    x.responseType = 'arraybuffer';
    x.send();
    if (x.status === 200) { bajado += x.response.byteLength; bloques.set(k, new Int8Array(x.response)); nuevos.push(k); return; }
  } catch { /* se insiste */ }
  // Nunca se sigue como si ahí no hubiera caminos: saldría una ruta falsa.
  sinRed = true;
  throw new Error('caminos');
}

function leer(pos, n) {
  if (sinRed) throw new Error('caminos');
  if (pos < 200) return cab.slice(pos, pos + n);
  const c = dir.get(pos);
  if (c.cab != null) return cab.slice(c.cab, c.cab + n);
  if (!bloques.has(c.k)) traerYa(c.k);
  return bloques.get(c.k).slice(c.o, c.o + n);
}

async function pedirArchivo(u) { const r = await fetch(u); if (!r.ok) throw new Error(u); return r; }

async function arrancar(reglas) {
  try { caja = await caches.open(CAMINOS); } catch { caja = null; }
  const u = BASE + 'cab.bin';
  let r = caja && await caja.match(u).catch(() => null);
  if (!r) { r = await pedirArchivo(u); if (caja) await caja.put(u, r.clone()).catch(() => {}); }
  cab = new Int8Array(await r.arrayBuffer());
  const v = new DataView(cab.buffer), fin = i => v.getUint16(i * 8 + 2) * 2 ** 32 + v.getUint32(i * 8 + 4), celdas = new Map();
  let p = 200;
  for (let t = 0; t < 25; t++) {
    const o = t ? fin(t - 1) : 200, lon = Math.floor(t / 5), lat = t % 5;
    if (o === fin(t)) continue;
    dir.set(o, { cab: p });
    for (let i = 0; i < D * D; i++) {
      const a = i ? v.getInt32(p + i * 4 - 4) : D * D * 4, b = v.getInt32(p + i * 4);
      if (b > a) celdas.set((lon * D + i % D) + ',' + (lat * D + (i >> 5)), [o + a, b - a]);
    }
    p += D * D * 4;
  }
  dir.set(fin(24), { cab: p });
  const largo = fin(24) + cab.length - p, usado = new Map();
  for (let y = 0; y < 5 * D; y++) for (let x = 0; x < 5 * D; x++) {
    const z = celdas.get(x + ',' + y);
    if (!z) continue;
    const k = (x >> 2) + '_' + (y >> 2), o = usado.get(k) || 0;
    dir.set(z[0], { k, o });
    usado.set(k, o + z[1]);
    hay.add(k);
  }
  motor = (await load(new Int8Array(await (await pedirArchivo(new URL('motor.wasm', import.meta.url))).arrayBuffer()))).exports;
  motor.preparar(leer, largo);
  motor.escribir('lookups.dat', await (await pedirArchivo(new URL('lookups.dat', import.meta.url))).text());
  for (const m in reglas) motor.escribir(m + '.brf', reglas[m]);
}

// Lo que queda alrededor de la línea entre los puntos (o de la salida, en una vuelta) se pide de golpe antes de empezar.
function previstos(consulta) {
  const q = new URLSearchParams(consulta), ks = new Set(), radio = Math.min(0.08, (+q.get('roundTripDistance') || 0) / 111000);
  const ps = q.get('lonlats').split('|').map(s => s.split(',').map(Number));
  ps.forEach((a, i) => {
    const b = ps[i + 1] || a, n = Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])) * 20) + 1, dx = 0.05 + radio * 1.3, dy = 0.04 + radio;
    for (let s = 0; s <= n; s++) for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1])
      ks.add(Math.floor((a[0] + (b[0] - a[0]) * s / n + i * dx) * 8) + '_' + Math.floor((a[1] + (b[1] - a[1]) * s / n + j * dy - 40) * 8));
  });
  return [...ks].filter(k => hay.has(k));
}

let listo;
onmessage = async ({ data }) => {
  if (data.reglas) {
    listo = arrancar(data.reglas);
    return listo.then(() => postMessage({ listo: true }), e => postMessage({ roto: String(e) }));
  }
  const { id, consulta } = data, t = performance.now(), antes = bajado;
  sinRed = false;
  let texto = '';
  try {
    await listo;
    await Promise.all(previstos(consulta).map(traer));
    texto = motor.ruta(consulta, 128);
  } catch (e) { if (!/caminos|fetch|network|load failed/i.test(String(e))) texto = 'ERROR ' + e; else sinRed = true; }
  postMessage({ id, texto, sinRed, ms: performance.now() - t, mb: (bajado - antes) / 1e6 });
  if (caja) for (const k of nuevos.splice(0)) await caja.put(BASE + k + '.bin', new Response(bloques.get(k))).catch(() => {});
};
