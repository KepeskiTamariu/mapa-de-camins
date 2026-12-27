// Busca en el mapa del ICGC los cruces con rieras y carreteras rápidas. Sin red: recibe las teselas ya descargadas.
const Riesgos = (() => {
  const Z = 14;

  // Lector mínimo de teselas vectoriales (formato Mapbox Vector Tile). Solo líneas de las capas pedidas.
  function leerTesela(bytes, x, y, capas) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), utf = new TextDecoder();
    const campos = (ini, fin, fn) => {
      let i = ini;
      const varint = () => { let r = 0, k = 1, b; do { b = bytes[i++]; r += (b & 127) * k; k *= 128; } while (b > 127); return r; };
      while (i < fin) {
        const c = varint(), n = Math.floor(c / 8), t = c & 7;
        if (t === 0) fn(n, varint());
        else if (t === 2) { const l = varint(); fn(n, null, i, i + l); i += l; }
        else if (t === 5) { fn(n, dv.getFloat32(i, true)); i += 4; }
        else if (t === 1) { fn(n, dv.getFloat64(i, true)); i += 8; }
        else throw new Error('tesela');
      }
    };
    const enteros = (ini, fin) => {
      const out = [];
      let i = ini;
      while (i < fin) { let r = 0, k = 1, b; do { b = bytes[i++]; r += (b & 127) * k; k *= 128; } while (b > 127); out.push(r); }
      return out;
    };
    const salida = [];
    campos(0, bytes.length, (n, _, a, b) => {
      if (n !== 3) return;
      let nombre = '', extent = 4096;
      const rasgos = [], claves = [], valores = [];
      campos(a, b, (m, v, c, d) => {
        if (m === 1) nombre = utf.decode(bytes.subarray(c, d));
        else if (m === 2) rasgos.push([c, d]);
        else if (m === 3) claves.push(utf.decode(bytes.subarray(c, d)));
        else if (m === 4) { let val = null; campos(c, d, (q, w, e, f) => { val = q === 1 ? utf.decode(bytes.subarray(e, f)) : w; }); valores.push(val); }
        else if (m === 5) extent = v;
      });
      if (!capas.includes(nombre)) return;
      const mundo = 2 ** Z;
      const punto = (px, py) => {
        const lon = (x + px / extent) / mundo * 360 - 180;
        const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + py / extent) / mundo))) * 180 / Math.PI;
        return [lat, lon];
      };
      for (const [c, d] of rasgos) {
        let tipo = 0, geo = [];
        const p = {};
        campos(c, d, (q, w, e, f) => {
          if (q === 2) { const t = enteros(e, f); for (let i = 0; i < t.length; i += 2) p[claves[t[i]]] = valores[t[i + 1]]; }
          else if (q === 3) tipo = w;
          else if (q === 4) geo = enteros(e, f);
        });
        if (tipo !== 2) continue;
        let px = 0, py = 0, linea = null;
        const zz = v => v % 2 ? -(v + 1) / 2 : v / 2;
        for (let i = 0; i < geo.length;) {
          const orden = geo[i] & 7, veces = geo[i++] >> 3;
          for (let k = 0; k < veces && orden < 7; k++) {
            px += zz(geo[i++]); py += zz(geo[i++]);
            if (orden === 1) salida.push({ capa: nombre, p, puntos: linea = [punto(px, py)] });
            else linea.push(punto(px, py));
          }
        }
      }
    });
    return salida;
  }

  const teselaDe = ([lat, lon]) => {
    const n = 2 ** Z, r = lat * Math.PI / 180;
    return [Math.floor((lon + 180) / 360 * n), Math.floor((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2 * n)];
  };
  function teselas(coords) {
    const s = new Set();
    for (let i = 0; i < coords.length; i++) {
      s.add(teselaDe(coords[i]).join('/'));
      if (i) { // tramos largos que saltan una tesela
        const [a, b] = [coords[i - 1], coords[i]], n = Math.ceil(metros(a, b) / 400);
        for (let k = 1; k < n; k++) s.add(teselaDe([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]).join('/'));
      }
    }
    return [...s];
  }

  const metros = (a, b) => Math.hypot((b[0] - a[0]) * 111200, (b[1] - a[1]) * 111200 * Math.cos(a[0] * Math.PI / 180));

  // Punto donde se cortan dos segmentos, o null. t = posición dentro del primero.
  function corte(a, b, c, d) {
    const rx = b[1] - a[1], ry = b[0] - a[0], sx = d[1] - c[1], sy = d[0] - c[0], den = rx * sy - ry * sx;
    if (!den) return null;
    const t = ((c[1] - a[1]) * sy - (c[0] - a[0]) * sx) / den, u = ((c[1] - a[1]) * ry - (c[0] - a[0]) * rx) / den;
    return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { t, p: [a[0] + ry * t, a[1] + rx * t] } : null;
  }

  // Ángulo entre dos segmentos (0-90). Si es pequeño, la ruta va por la carretera, no la cruza.
  function angulo(a, b, c, d) {
    const k = Math.cos(a[0] * Math.PI / 180), g = (p, q) => Math.atan2(q[0] - p[0], (q[1] - p[1]) * k) * 180 / Math.PI;
    const x = Math.abs(g(a, b) - g(c, d)) % 180;
    return Math.min(x, 180 - x);
  }

  const RAPIDA = /^(motorway|trunk|primary|secondary)$/;
  const nombreLimpio = s => (s || '').trim();

  // Rejilla para no comparar cada tramo con todas las líneas.
  function rejilla(lineas) {
    const g = new Map(), T = 0.002;
    const celdas = (a, b, fn) => {
      for (let i = Math.floor(Math.min(a[0], b[0]) / T); i <= Math.floor(Math.max(a[0], b[0]) / T); i++)
        for (let j = Math.floor(Math.min(a[1], b[1]) / T); j <= Math.floor(Math.max(a[1], b[1]) / T); j++) fn(i + ',' + j);
    };
    for (const l of lineas) for (let i = 1; i < l.puntos.length; i++) {
      const s = { a: l.puntos[i - 1], b: l.puntos[i], l };
      celdas(s.a, s.b, k => g.has(k) ? g.get(k).push(s) : g.set(k, [s]));
    }
    return (a, b) => { const r = new Set(); celdas(a, b, k => (g.get(k) || []).forEach(s => r.add(s))); return r; };
  }

  function cruces(ruta, lineas) {
    const cerca = rejilla(lineas.filter(l => l.capa === 'waterway' ? /^(river|stream)$/.test(l.p.class) : !l.p.brunnel && RAPIDA.test(l.p.class)));
    // Un puente del mapa del ICGC junto al cruce también cuenta como puente.
    const puentes = rejilla(lineas.filter(l => l.capa === 'transportation' && l.p.brunnel === 'bridge'));
    const agua = [], bajo = [], rapidas = []; // bajo: rieras que el mapa da por canalizadas bajo el camino
    const mete = (lista, x, sep) => {
      const igual = lista.find(y => (y.km - x.km < sep && x.km - y.km < sep) || metros(y.p, x.p) < sep);
      if (!igual) lista.push(x);
      else { if (x.vado) igual.vado = x.vado; if (!igual.nombre) igual.nombre = x.nombre; }
    };
    ruta.trechos.forEach((t, n) => {
      const porRapida = [t, ruta.trechos[n - 1], ruta.trechos[n + 1]].some(v => v && RAPIDA.test(v.via.replace('_link', '')));
      let km = t.inicio;
      for (let i = 1; i < t.puntos.length; i++) {
        const a = t.puntos[i - 1], b = t.puntos[i], largo = metros(a, b);
        if (!t.salva) for (const s of cerca(a, b)) {
          const c = corte(a, b, s.a, s.b);
          if (!c) continue;
          const x = { p: c.p, km: km + largo * c.t, nombre: nombreLimpio(s.l.p.name) };
          if (s.l.capa === 'waterway') {
            const d = 0.00025, junto = [...puentes([c.p[0] - d, c.p[1] - d], [c.p[0] + d, c.p[1] + d])];
            if (junto.some(q => corte(a, b, q.a, q.b) || Math.min(metros(q.a, c.p), metros(q.b, c.p)) < 20)) continue;
            mete(s.l.p.brunnel === 'tunnel' ? bajo : agua, { ...x, rio: s.l.p.class === 'river' }, 40);
          } else if (!porRapida && angulo(a, b, s.a, s.b) > 35) mete(rapidas, { ...x, clase: s.l.p.class, nombre: nombreLimpio(s.l.p.ref || s.l.p.codi_via) || x.nombre }, 60);
        }
        km += largo;
      }
      const fin = t.puntos[t.puntos.length - 1];
      if (t.vado) mete(agua, { p: t.puntos[0], km: t.inicio, nombre: '', vado: t.vado }, 40);
      if (t.vadoFin) mete(agua, { p: fin, km: t.inicio + t.metros, nombre: '', vado: t.vadoFin }, 40);
    });
    const orden = (x, y) => x.km - y.km;
    return { agua: agua.sort(orden), bajo: bajo.sort(orden), rapidas: rapidas.sort(orden) };
  }

  // Partes de la ruta en zona inundable. nivel(punto) da 10, 100, 500 o 0. Los puentes no cuentan.
  function zonas(ruta, nivel) {
    const out = [];
    let z = null, vacio = 0;
    for (const t of ruta.trechos) {
      let km = t.inicio;
      for (let i = 1; i < t.puntos.length; i++) {
        const a = t.puntos[i - 1], b = t.puntos[i], largo = metros(a, b), n = Math.max(1, Math.round(largo / 10));
        for (let k = 0; k < n; k++) {
          const p = [a[0] + (b[0] - a[0]) * (k + 0.5) / n, a[1] + (b[1] - a[1]) * (k + 0.5) / n], q = t.salva ? 0 : nivel(p);
          if (q && z && z.q === q && vacio < 50) { z.metros += largo / n; z.puntos.push(p); vacio = 0; }
          else if (q) { out.push(z = { q, inicio: km + largo * k / n, metros: largo / n, puntos: [p] }); vacio = 0; }
          else vacio += largo / n;
        }
        km += largo;
      }
    }
    return out.filter(x => x.metros >= 20);
  }

  // Cuánta agua hay en una ruta: un cruce sin puente pesa como 200 m de zona inundable frecuente.
  const riesgo = r => (r.cruces ? r.cruces.agua.length : 0) + (r.zonas || []).reduce((s, z) => s + z.metros / (z.q === 10 ? 200 : z.q === 100 ? 500 : Infinity), 0);

  // Círculos que BRouter debe esquivar si puede, lejos de los puntos que ha puesto el usuario.
  function nogos(ruta, sitios) {
    const lista = (ruta.cruces ? ruta.cruces.agua : []).map(x => ({ p: x.p, radio: 25, peso: 400 }));
    for (const z of ruta.zonas || []) if (z.q <= 100) for (let i = 0; i < z.puntos.length; i += 6) lista.push({ p: z.puntos[i], radio: 30, peso: 5 });
    return lista.filter(x => sitios.every(s => metros(s, x.p) > 60));
  }

  return { zonas, riesgo, nogos, Z, leerTesela, teselas, cruces, metros };
})();
if (typeof module !== 'undefined') module.exports = Riesgos;
