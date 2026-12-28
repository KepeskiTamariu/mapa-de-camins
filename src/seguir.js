// Lo que hace falta para llevar una ruta al monte. Sin mapa ni red, para poder probarlo aparte.
const Seguir = (() => {
  // Qué trozos de mapa se guardan: metros a cada lado de la ruta en cada nivel de detalle.
  const MARGEN = { 10: 6000, 11: 6000, 12: 3000, 13: 2000, 14: 900, 15: 400, 16: 250 };
  const PESO = z => z >= 16 ? 85e3 : 330e3; // bytes de media por trozo, medidos en Osona
  const RAD = Math.PI / 180, TIERRA = 40075016.7;

  function baldosas(coords) {
    const lista = new Set();
    const anotar = ([lat, lon]) => {
      for (const z in MARGEN) {
        const n = 2 ** z, r = MARGEN[z] / (TIERRA * Math.cos(lat * RAD)) * n;
        const x = (lon + 180) / 360 * n, y = (1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2 * n;
        for (let i = Math.floor(x - r); i <= Math.floor(x + r); i++)
          for (let j = Math.floor(y - r); j <= Math.floor(y + r); j++) lista.add(`${z}/${i}/${j}`);
      }
    };
    coords.forEach((q, i) => {
      if (i) {
        const p = coords[i - 1], pasos = Math.ceil(distancia(p, q) / 100);
        for (let k = 1; k < pasos; k++) anotar([p[0] + (q[0] - p[0]) * k / pasos, p[1] + (q[1] - p[1]) * k / pasos]);
      }
      anotar(q);
    });
    return [...lista];
  }
  const bytes = lista => lista.reduce((s, k) => s + PESO(parseInt(k)), 0);

  function distancia(a, b) {
    const x = (b[1] - a[1]) * Math.cos((a[0] + b[0]) / 2 * RAD), y = b[0] - a[0];
    return Math.hypot(x, y) * TIERRA / 360;
  }

  // Metros recorridos al llegar a cada punto de la ruta.
  function preparar(coords) {
    const km = [0];
    for (let i = 1; i < coords.length; i++) km.push(km[i - 1] + distancia(coords[i - 1], coords[i]));
    return { coords, km, total: km[km.length - 1] };
  }

  // En qué punto de la ruta estás. En una vuelta, la salida y la llegada son el mismo sitio, y hay tramos que se
  // hacen dos veces: por eso no basta con el punto más cercano y se mira también por dónde ibas.
  // antes = { avance, hora } de la última posición; hora en milisegundos; ritmo en metros por segundo.
  function ubicar(linea, p, antes = null, hora = 0, ritmo = 1.5) {
    const kx = Math.cos(p[0] * RAD) * TIERRA / 360, ky = TIERRA / 360;
    const desde = antes ? antes.avance : 0, alcance = antes ? desde + Math.max(0, hora - antes.hora) / 1000 * ritmo : 0;
    let mejor = null;
    for (let i = 1; i < linea.coords.length; i++) {
      const a = linea.coords[i - 1], b = linea.coords[i];
      const ax = (a[1] - p[1]) * kx, ay = (a[0] - p[0]) * ky, dx = (b[1] - a[1]) * kx, dy = (b[0] - a[0]) * ky;
      const l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
      const metros = Math.hypot(ax + t * dx, ay + t * dy), avance = linea.km[i - 1] + t * (linea.km[i] - linea.km[i - 1]);
      // Volver atrás cuesta el doble que adelantarse más de lo que daría tiempo a andar.
      const salto = avance < desde ? (desde - avance) * 0.04 : Math.max(0, avance - alcance) * 0.02;
      const coste = metros + Math.min(60, salto) + Math.abs(avance - desde) * 1e-4;
      if (!mejor || coste < mejor.coste) mejor = { coste, metros, avance, p: [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])] };
    }
    return { metros: mejor.metros, avance: mejor.avance, p: mejor.p };
  }

  // 'imprecisa', 'lejos', 'fuera' o 'dentro'. El margen crece con el error que declara el propio móvil.
  function situacion(metros, precision) {
    if (precision > 150) return 'imprecisa';
    if (metros <= Math.max(40, precision + 20)) return 'dentro';
    return metros > 2000 ? 'lejos' : 'fuera';
  }

  // Flechas de sentido, repartidas por la ruta: [{ p, giro }], giro en grados desde el norte.
  function flechas(linea, cada) {
    const out = [];
    let meta = cada / 2;
    for (let i = 1; i < linea.coords.length; i++) while (linea.km[i] >= meta) {
      const a = linea.coords[i - 1], b = linea.coords[i], t = (meta - linea.km[i - 1]) / (linea.km[i] - linea.km[i - 1]);
      out.push({ p: [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])], giro: Math.atan2((b[1] - a[1]) * Math.cos(a[0] * RAD), b[0] - a[0]) / RAD });
      meta += cada;
    }
    return out;
  }

  // Identifica una ruta por su recorrido, para no guardarla dos veces.
  const clave = (coords, modo) => modo + '-' + (coords.reduce((h, c) => (h * 31 + Math.round(c[0] * 1e5) * 7 + Math.round(c[1] * 1e5)) | 0, 7) >>> 0).toString(36);

  return { baldosas, bytes, distancia, preparar, ubicar, situacion, flechas, clave };
})();
if (typeof module !== 'undefined') module.exports = Seguir;
