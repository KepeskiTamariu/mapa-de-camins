// Por qué rutas señalizadas pasa un recorrido. Sin mapa ni red, para poder probarlo aparte. Los datos los hace senderos/generar.py.
const Senderos = (Seguir => {
  const PASO = 20, CERCA = 10; // metros entre comprobaciones, y separación máxima con el trazado de la ruta señalizada
  const HUECO = 150, MINIMO = 150; // un hueco más corto se salta, y coincidir menos que eso suele ser un cruce

  // Zonas de 0,1 grados por las que pasa el recorrido.
  const zonas = coords => [...new Set(coords.map(([a, b]) => Math.floor(a * 10 + 1e-9) + '_' + Math.floor(b * 10 + 1e-9)))];

  // Cómo se llama en pantalla: las siglas de GR, PR y SL se entienden solas; las demás (un "5") no dicen nada sin el nombre.
  function describir([tipo, , siglas, nombre]) {
    const m = /^(GR|PR|SL)[ -]*(.*)$/i.exec(siglas), clase = m ? m[1].toUpperCase() : '';
    const corto = m ? `${clase}${/^\d/.test(m[2]) ? ' ' : '-'}${m[2].replace(/^([A-Z]+)[ -]*(?=\d)/i, '$1 ')}` : nombre.replace(/["«»“”]/g, '') || siglas;
    return { corto, tipo, rango: { GR: 0, PR: 1, SL: 3 }[clase] ?? (tipo === 'verde' ? 2 : 4) };
  }

  // Puntos del recorrido cada PASO metros, con su dirección y si van por carretera.
  function muestras(ruta) {
    const out = [];
    let km = 0;
    for (const t of ruta.trechos) {
      const largo = Seguir.preparar(t.puntos), escala = largo.total ? t.metros / largo.total : 1, carretera = t.tipo === 'tranquila' || t.tipo === 'trafico';
      for (let i = 1; i < t.puntos.length; i++) {
        const a = t.puntos[i - 1], b = t.puntos[i], m = largo.km[i] - largo.km[i - 1], n = Math.max(1, Math.ceil(m / PASO));
        if (!m) continue;
        for (let k = 0; k < n; k++) {
          const f = (k + 0.5) / n;
          out.push({ p: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], dir: [b[0] - a[0], b[1] - a[1]], inicio: km + m * escala * k / n, metros: m * escala / n, carretera });
        }
        km += m * escala;
      }
    }
    return out;
  }

  // datos: archivos de las zonas. Devuelve { tramos, otras }.
  // tramos: [{ inicio, metros, nombre, tipo, tambien: [nombres] }], en orden y sin pisarse.
  // otras: en bici, rutas a pie con las que coincide un buen trozo.
  function enRuta(datos, ruta, modo = 'pie') {
    const ms = muestras(ruta);
    if (!ms.length) return { tramos: [], otras: [] };
    const kx = Math.cos(ms[0].p[0] * Math.PI / 180) * 111195, ky = 111195, CELDA = 50;
    const xy = p => [p[1] * kx, p[0] * ky], celda = (x, y) => Math.floor(x / CELDA) + ',' + Math.floor(y / CELDA);
    const quiero = new Set();
    for (const m of ms) { const [x, y] = xy(m.p); for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) quiero.add(celda(x + i * CELDA, y + j * CELDA)); }
    const cajon = new Map(), fichas = new Map(), vistas = new Set();
    for (const d of datos) for (const [cuales, plano] of d.lineas) {
      // Una línea que toca dos zonas viene en las dos.
      const clave = plano.join();
      if (vistas.has(clave)) continue;
      vistas.add(clave);
      let la = plano[0], lo = plano[1], a = xy([la / 1e5, lo / 1e5]), nombres = null;
      for (let i = 2; i < plano.length; i += 2) {
        const b = xy([(la += plano[i]) / 1e5, (lo += plano[i + 1]) / 1e5]), n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 25)), puestas = new Set();
        for (let k = 0; k <= n; k++) {
          const c = celda(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n);
          if (!quiero.has(c) || puestas.has(c)) continue;
          puestas.add(c);
          nombres ??= cuales.map(q => { const f = describir(d.rutas[q]), ya = fichas.get(f.corto); if (!ya) fichas.set(f.corto, f); else if (f.rango < ya.rango) Object.assign(ya, f); return f; });
          if (!cajon.has(c)) cajon.set(c, []);
          cajon.get(c).push({ a, b, nombres });
        }
        a = b;
      }
    }
    // Qué rutas hay en cada punto: cerca y en la misma dirección, para no contar las que solo se cruzan.
    const donde = new Map();
    ms.forEach((m, n) => {
      const [x, y] = xy(m.p), dx = m.dir[1] * kx, dy = m.dir[0] * ky, l = Math.hypot(dx, dy), aqui = new Set();
      for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) for (const s of cajon.get(celda(x + i * CELDA, y + j * CELDA)) || []) {
        const ex = s.b[0] - s.a[0], ey = s.b[1] - s.a[1], l2 = ex * ex + ey * ey;
        if (!l2 || Math.abs(ex * dx + ey * dy) < 0.7 * l * Math.sqrt(l2)) continue;
        const t = Math.max(0, Math.min(1, ((x - s.a[0]) * ex + (y - s.a[1]) * ey) / l2));
        if (Math.hypot(x - s.a[0] - t * ex, y - s.a[1] - t * ey) > CERCA) continue;
        // A pie, una ruta de bici por carretera no interesa.
        for (const f of s.nombres) if (!(modo === 'pie' && f.tipo === 'bici' && m.carretera)) aqui.add(f.corto);
      }
      for (const c of aqui) { if (!donde.has(c)) donde.set(c, []); donde.get(c).push(n); }
    });
    // De puntos sueltos a trozos seguidos.
    const fin = m => m.inicio + m.metros, trozos = [], otras = [];
    for (const [corto, ns] of donde) {
      const mios = [];
      for (const n of ns) {
        const u = mios[mios.length - 1];
        if (u && ms[n].inicio - u.fin <= HUECO) u.fin = fin(ms[n]); else mios.push({ ...fichas.get(corto), inicio: ms[n].inicio, fin: fin(ms[n]) });
      }
      const buenos = mios.filter(t => t.fin - t.inicio >= MINIMO), total = buenos.reduce((a, t) => a + t.fin - t.inicio, 0);
      if (modo === 'bici' && fichas.get(corto).tipo === 'pie') { if (total >= 500) otras.push({ corto, total, rango: fichas.get(corto).rango }); }
      else trozos.push(...buenos.map(t => ({ ...t, total })));
    }
    // En cada punto manda la más conocida (GR, PR, vía verde...) y, a igualdad, la que más acompaña. Las demás se nombran al lado.
    const mejor = (a, b) => a.rango - b.rango || b.total - a.total || (a.corto < b.corto ? -1 : 1);
    const cortes = [...new Set(trozos.flatMap(t => [t.inicio, t.fin]))].sort((a, b) => a - b), tramos = [];
    for (let i = 1; i < cortes.length; i++) {
      const [d, h] = [cortes[i - 1], cortes[i]], hay = trozos.filter(t => t.inicio <= d && t.fin >= h).sort(mejor);
      if (!hay.length) continue;
      const u = tramos[tramos.length - 1], sigue = u && u.nombre === hay[0].corto && d - u.fin < 1;
      if (sigue) u.fin = h; else tramos.push({ inicio: d, fin: h, nombre: hay[0].corto, tipo: hay[0].tipo });
    }
    return {
      tramos: tramos.filter(t => t.fin - t.inicio >= 100).map(({ inicio, fin, nombre, tipo }) => ({
        inicio, metros: fin - inicio, nombre, tipo,
        tambien: trozos.filter(t => t.corto !== nombre && Math.min(t.fin, fin) - Math.max(t.inicio, inicio) > (fin - inicio) / 2).sort(mejor).map(t => t.corto).filter((c, i, l) => l.indexOf(c) === i)
      })),
      otras: otras.sort((a, b) => a.rango - b.rango || b.total - a.total).map(o => o.corto)
    };
  }

  // Las rutas que más metros acompañan, sin repetir: [{ nombre, metros }].
  function resumen(s) {
    const m = new Map();
    for (const t of s.tramos) m.set(t.nombre, (m.get(t.nombre) || 0) + t.metros);
    return [...m].map(([nombre, metros]) => ({ nombre, metros })).sort((a, b) => b.metros - a.metros);
  }

  // El tramo en el que se está a esos metros de la salida, y el siguiente.
  const en = (s, d) => s.tramos.find(t => t.inicio <= d && t.inicio + t.metros > d) || null;
  const proximo = (s, d) => s.tramos.find(t => t.inicio > d) || null;

  return { zonas, describir, enRuta, resumen, en, proximo };
})(typeof module !== 'undefined' ? require('./seguir.js') : Seguir);
if (typeof module !== 'undefined') module.exports = Senderos;
