// Perfil de desnivel: altura, cuesta, firme y tiempo a lo largo de la ruta. Sin mapa ni red, para poder probarlo aparte.
const Perfil = (Ruta => {
  // Cuesta en tanto por uno. "Llano" incluye todo lo que baja: en el dibujo ya se ve.
  const CUESTAS = [
    { nombre: 'Llano, bajada o subida suave', corto: 'suave', desde: -Infinity, color: '#8893a0' },
    { nombre: 'Subida del 5 al 10 %', corto: 'subida', desde: 0.05, color: '#f0a35e' },
    { nombre: 'Subida del 10 al 15 %', corto: 'subida fuerte', desde: 0.10, color: '#d2601a' },
    { nombre: 'Más del 15 %', corto: 'subida muy fuerte', desde: 0.15, color: '#7d2b00' }
  ];
  const FIRMES = {
    duro: { nombre: 'Asfalto o cemento', color: '#4a5562' },
    compacto: { nombre: 'Grava o tierra compacta', color: '#c29a4b' },
    suelto: { nombre: 'Tierra, hierba o piedra', color: '#5f7d2e' },
    sin: { nombre: 'Sin datos del firme', color: '#d5dbe0' }
  };
  const nivelCuesta = p => p >= 0.15 ? 3 : p >= 0.10 ? 2 : p >= 0.05 ? 1 : 0;

  const DURO = /^(asphalt|paved|concrete|paving_stones|sett|cobblestone|unhewn_cobblestone|metal|wood|chipseal|bricks?)/, COMPACTO = /^(compacted|fine_gravel|gravel)$/;
  // Qué se pisa, según OpenStreetMap. En calles y carreteras sin el dato se supone asfalto; en caminos, no se supone nada.
  function firme(t) {
    const s = t.surface || '', g = t.tracktype || '', h = t.highway || '';
    if (s) return DURO.test(s) ? 'duro' : COMPACTO.test(s) ? 'compacto' : 'suelto';
    if (/^grade[45]$/.test(g)) return 'suelto';
    if (/^grade[123]$/.test(g)) return g === 'grade1' ? 'duro' : 'compacto';
    if (/^(trunk|primary|secondary|tertiary|unclassified|residential|living_street|pedestrian)(_link)?$/.test(h)) return 'duro';
    return 'sin';
  }

  // Subida acumulada sin contar vaivenes de menos de 10 m.
  function subidaEntre(z, a, b, signo = 1) {
    let base = z[a] * signo, total = 0;
    for (let i = a; i <= b; i++) {
      const h = z[i] * signo;
      if (h > base + 10) { total += h - base; base = h; } else if (h < base) base = h;
    }
    return total;
  }

  // Parte el perfil donde cambia de verdad la pendiente (Douglas-Peucker, midiendo solo en vertical).
  function quiebros(z, tolerancia) {
    const quedan = new Set([0, z.length - 1]), cola = [[0, z.length - 1]];
    while (cola.length) {
      const [a, b] = cola.pop();
      let peor = 0, k = -1;
      for (let i = a + 1; i < b; i++) { const e = Math.abs(z[i] - (z[a] + (z[b] - z[a]) * (i - a) / (b - a))); if (e > peor) { peor = e; k = i; } }
      if (peor > tolerancia) { quedan.add(k); cola.push([a, k], [k, b]); }
    }
    return [...quedan].sort((a, b) => a - b);
  }

  // ruta: { coords, alturas, distancia, segundos, trechos? }. Las rutas guardadas antes de existir el perfil no traen
  // trechos: entonces no hay firme. Devuelve null si faltan alturas.
  function calcular(ruta, modo = 'pie') {
    const { coords, trechos } = ruta;
    if (coords.length < 2 || !ruta.alturas || !ruta.alturas.some(h => h != null)) return null;
    const crudo = [0];
    for (let i = 1; i < coords.length; i++) crudo.push(crudo[i - 1] + Ruta.metrosEntre(coords[i - 1], coords[i]));
    const total = ruta.distancia, escala = total / (crudo[crudo.length - 1] || 1), km = crudo.map(x => x * escala);
    if (!(total > 0) || !isFinite(escala)) return null;

    // Alturas que faltan, y puentes y túneles: el modelo del terreno da el fondo del valle o lo alto del monte,
    // no la vía. Se unen los extremos en línea recta.
    const alturas = ruta.alturas.slice(), tachar = alturas.map(h => h == null);
    if (trechos) {
      let i = 0;
      for (const t of trechos) { const fin = i + t.puntos.length - 1; if (t.salva) for (let k = i + 1; k < fin; k++) tachar[k] = true; i = fin; }
    }
    const buenos = alturas.map((_, i) => i).filter(i => !tachar[i]);
    let b = 0;
    alturas.forEach((_, i) => {
      if (!tachar[i]) return;
      while (b < buenos.length && buenos[b] < i) b++;
      const p = buenos[b - 1], q = buenos[b];
      alturas[i] = p === undefined ? alturas[q] : q === undefined ? alturas[p] : alturas[p] + (alturas[q] - alturas[p]) * (km[i] - km[p]) / ((km[q] - km[p]) || 1);
    });

    // Muestras a la misma distancia unas de otras, suavizadas: las alturas de origen saltan de cuadro en cuadro.
    const n = Math.max(2, Math.min(600, Math.ceil(total / 25))), paso = total / n;
    const alturaEn = lector(km, alturas), base = Array.from({ length: n + 1 }, (_, i) => alturaEn(i * paso));
    const r = Math.max(1, Math.round(60 / paso)), z = base.map((_, i) => {
      const w = Math.min(r, i, n - i); let s = 0;
      for (let k = i - w; k <= i + w; k++) s += base[k];
      return s / (2 * w + 1);
    });
    const v = Math.max(1, Math.round(75 / paso)); // cuesta medida en unos 150 m
    const cuesta = z.map((_, i) => { const p = Math.max(0, i - v), q = Math.min(n, i + v); return (z[q] - z[p]) / ((q - p) * paso); });

    // Firme y tiempo de cada muestra, a partir de los trechos.
    const firmes = trechos ? [] : null, t = [0];
    let k = 0;
    for (let i = 0; i < n; i++) {
      const centro = (i + 0.5) * paso;
      while (trechos && k < trechos.length - 1 && trechos[k].inicio + trechos[k].metros < centro) k++;
      const x = trechos && trechos[k];
      if (x) firmes.push(x.etiquetas ? firme(x.etiquetas) : 'sin');
      const dz = z[i + 1] - z[i];
      let s;
      if (modo === 'bici' && x && x.seg > 0 && x.metros > 0) s = x.seg * paso / x.metros;
      else {
        const llano = paso / 1000 / (modo === 'bici' ? 15 : x ? x.ritmo : 4.5), des = dz > 0 ? dz / (modo === 'bici' ? 600 : 400) : modo === 'bici' ? 0 : -dz / 600;
        s = Math.max(llano, des) + Math.min(llano, des) / 2;
      }
      t.push(t[i] + s);
    }
    const f = ruta.segundos / t[n];
    const tiempo = t.map(s => s * f);

    const min = Math.min(...z), max = Math.max(...z);
    const p = { modo, distancia: total, paso, n, z: z.map(h => Math.round(h * 10) / 10), cuesta: cuesta.map(c => Math.round(c * 1000) / 1000), tiempo: tiempo.map(Math.round), firmes, min, max };
    p.tramos = partir(p);
    return p;
  }

  // Lee un valor intermedio en listas ordenadas por distancia.
  function lector(km, valores) {
    let i = 1;
    return d => {
      if (d < km[i - 1]) i = 1;
      while (i < km.length - 1 && km[i] < d) i++;
      const l = km[i] - km[i - 1], u = l ? Math.max(0, Math.min(1, (d - km[i - 1]) / l)) : 1;
      return valores[i - 1] + (valores[i] - valores[i - 1]) * u;
    };
  }
  function en(p, d) {
    const x = Math.max(0, Math.min(p.n, d / p.paso)), i = Math.min(p.n - 1, Math.floor(x)), u = x - i, m = l => l[i] + (l[i + 1] - l[i]) * u;
    return { d: x * p.paso, altura: m(p.z), cuesta: m(p.cuesta), tiempo: m(p.tiempo), firme: p.firmes ? p.firmes[i] : null };
  }

  // Subidas, bajadas y trozos sin cuesta clara, en orden.
  function partir(p) {
    const { z, paso } = p, clase = (a, b) => {
      // Un 3 %, o la mitad si el desnivel es grande: 170 m de bajada tendida no son un llano.
      const h = z[b] - z[a], c = h / ((b - a) * paso);
      return Math.abs(c) < (Math.abs(h) >= 60 ? 0.015 : 0.03) ? 'llano' : c > 0 ? 'sube' : 'baja';
    };
    const corte = quiebros(z, Math.max(12, (p.max - p.min) * 0.07));
    let lista = [];
    for (let i = 1; i < corte.length; i++) lista.push({ a: corte[i - 1], b: corte[i], clase: clase(corte[i - 1], corte[i]) });
    const juntar = () => { lista = lista.reduce((l, x) => { const u = l[l.length - 1]; if (u && u.clase === x.clase) u.b = x.b; else l.push({ ...x }); return l; }, []); };
    juntar();
    // Un trozo muy corto o con muy poco desnivel no merece una línea propia: se une al vecino más parecido.
    const poco = x => (x.b - x.a) * paso < Math.max(200, p.distancia * 0.02) && Math.abs(z[x.b] - z[x.a]) < 25;
    for (let i; lista.length > 1 && (i = lista.findIndex(poco)) >= 0;) {
      const x = lista[i], antes = lista[i - 1], desp = lista[i + 1];
      const c = q => q ? Math.abs((z[q.b] - z[q.a]) / (q.b - q.a) - (z[x.b] - z[x.a]) / (x.b - x.a)) : Infinity;
      if (c(antes) <= c(desp)) antes.b = x.b; else desp.a = x.a;
      lista.splice(i, 1);
      lista.forEach(q => { q.clase = clase(q.a, q.b); });
      juntar();
    }
    return lista.map(({ a, b, clase }) => {
      const suma = {};
      if (p.firmes) for (let i = a; i < b; i++) suma[p.firmes[i]] = (suma[p.firmes[i]] || 0) + paso;
      const cu = p.cuesta.slice(a, b).map((c, i) => (c + p.cuesta[a + i + 1]) / 2), metros = (b - a) * paso;
      return { clase, inicio: a * paso, fin: b * paso, metros, desnivel: Math.round(z[b] - z[a]), media: (z[b] - z[a]) / metros,
        maxima: clase === 'baja' ? Math.min(...cu) : Math.max(...cu), segundos: p.tiempo[b] - p.tiempo[a],
        sube: Math.round(subidaEntre(z, a, b)), baja: Math.round(subidaEntre(z, a, b, -1)),
        firmes: Object.entries(suma).sort((x, y) => y[1] - x[1]) };
    });
  }

  // Trozos seguidos con el mismo valor: [{ desde, hasta, valor }] en metros.
  function rachas(p, valor) {
    const out = [];
    for (let i = 0; i < p.n; i++) {
      const v = valor(i), u = out[out.length - 1];
      if (u && u.valor === v) u.hasta = (i + 1) * p.paso; else out.push({ desde: i * p.paso, hasta: (i + 1) * p.paso, valor: v });
    }
    return out;
  }
  const porCuesta = p => rachas(p, i => nivelCuesta((p.cuesta[i] + p.cuesta[i + 1]) / 2));
  const porFirme = p => p.firmes ? rachas(p, i => p.firmes[i]) : [];

  // Convierte metros de ruta en puntos del mapa.
  function situar(coords, distancia) {
    const km = [0];
    for (let i = 1; i < coords.length; i++) km.push(km[i - 1] + Ruta.metrosEntre(coords[i - 1], coords[i]));
    const e = distancia / (km[km.length - 1] || 1);
    km.forEach((_, i) => { km[i] *= e; });
    const lat = lector(km, coords.map(c => c[0])), lon = lector(km, coords.map(c => c[1]));
    const punto = d => [lat(d), lon(d)];
    return { punto, trozo: (a, b) => [punto(a), ...coords.filter((_, i) => km[i] > a && km[i] < b), punto(b)] };
  }

  return { CUESTAS, FIRMES, nivelCuesta, firme, calcular, en, porCuesta, porFirme, situar };
})(typeof module !== 'undefined' ? require('./ruta.js') : Ruta);
if (typeof module !== 'undefined') module.exports = Perfil;
