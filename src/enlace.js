// Enlaces para enviar una ruta. Sin mapa ni red, para poder probarlo aparte.
// Dentro va lo que se pidió a BRouter y unos puntos de guía del recorrido, no la ruta entera: así el enlace es corto.
// Quien lo abre la vuelve a calcular; los puntos de guía dicen si ha salido la misma y, si no, sirven para rehacerla.
// Todo va detrás de "#": esa parte de la dirección no se envía a ningún servidor.
const Enlace = (Seguir => {
  const LETRAS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const MAX_TITULO = 80, MAX_PUNTOS = 10, MAX_GUIA = 60;
  const CATALUNYA = [40.4, 43, 0, 3.6];

  // Puntos repartidos por la ruta, siempre sobre vértices suyos, con el primero y el último.
  function guia(coords) {
    const { km, total } = Seguir.preparar(coords), n = Math.max(6, Math.min(36, Math.round(total / 800))), out = [coords[0]];
    let i = 0;
    for (let k = 1; k < n; k++) {
      const meta = total * k / n, antes = i;
      while (i < coords.length - 1 && km[i] < meta) i++;
      if (i > antes && i < coords.length - 1) out.push(coords[i]);
    }
    out.push(coords[coords.length - 1]);
    return out;
  }

  const suma = t => ([...t].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7) >>> 0).toString(36);
  const aTexto = t => btoa(String.fromCharCode(...new TextEncoder().encode(t))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
  const deTexto = t => new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)));

  // Diferencias entre un punto y el siguiente, de cinco en cinco bits.
  function apretar(puntos) {
    let out = '', a = 0, b = 0;
    const poner = v => { v = v < 0 ? -2 * v - 1 : 2 * v; do { const q = v % 32; v = Math.floor(v / 32); out += LETRAS[q + (v ? 32 : 0)]; } while (v); };
    for (const p of puntos) { const x = Math.round(p[0] * 1e5), y = Math.round(p[1] * 1e5); poner(x - a); poner(y - b); a = x; b = y; }
    return out;
  }
  function soltar(t) {
    const n = [];
    let v = 0, peso = 1;
    for (const c of t) { const q = LETRAS.indexOf(c); v += (q % 32) * peso; if (q >= 32) peso *= 32; else { n.push(v % 2 ? -(v + 1) / 2 : v / 2); v = 0; peso = 1; } }
    const out = [];
    let a = 0, b = 0;
    for (let i = 0; i + 1 < n.length; i += 2) out.push([(a += n[i]) / 1e5, (b += n[i + 1]) / 1e5]);
    return out;
  }

  // envio: { modo, titulo, nivel, forma, puntos: [{ p, texto }], guia, metros }.
  // forma: 'puntos' (de A a B), 'vuelta' (con radio y rumbo) o 'guia' (solo se puede rehacer con los puntos de guía).
  function crear(e) {
    const datos = [e.modo === 'bici' ? 1 : 0, e.titulo.slice(0, MAX_TITULO), e.nivel, e.forma === 'guia' ? 1 : e.forma === 'vuelta' ? [e.radio, e.rumbo] : 0, Math.round(e.metros),
      ...e.puntos.map(({ p, texto }) => [Math.round(p[0] * 1e6), Math.round(p[1] * 1e6), ...(texto ? [texto.slice(0, MAX_TITULO)] : [])])];
    const t = `1.${aTexto(JSON.stringify(datos))}.${apretar(e.guia)}`;
    return `r=${t}.${suma(t)}`; // acaba en letra o número: hay programas que se comen los signos del final
  }

  // Busca un enlace dentro de cualquier texto. Devuelve null si no hay, { error } si está mal o el envío.
  function leer(texto) {
    const m = /[#?&]r=(\d+)\.([\w.-]*)/.exec(texto || '');
    if (!m) return null;
    if (m[1] !== '1') return { error: 'Este enlace es de una versión más nueva de la web. Vuelve a cargarla y prueba otra vez.' };
    const mal = { error: 'El enlace está incompleto o dañado. Pide que te lo envíen otra vez.' };
    try {
      const [datos, traza, fin] = m[2].split('.');
      if (suma(`1.${datos}.${traza}`) !== fin) return mal;
      const [bici, titulo, nivel, pide, metros, ...sitios] = JSON.parse(deTexto(datos)), dibujo = soltar(traza);
      const dentro = ([a, b]) => a >= CATALUNYA[0] && a <= CATALUNYA[1] && b >= CATALUNYA[2] && b <= CATALUNYA[3];
      const puntos = sitios.map(([a, b, t]) => ({ p: [a / 1e6, b / 1e6], texto: typeof t === 'string' ? t.slice(0, MAX_TITULO) : '' }));
      const vuelta = Array.isArray(pide);
      const bien = [0, 1].includes(bici) && typeof titulo === 'string' && [0, 1, 2, 3].includes(nivel) && metros > 0 && metros < 1e6
        && puntos.length >= 1 && puntos.length <= MAX_PUNTOS && puntos.every(x => dentro(x.p)) && dibujo.length >= 2 && dibujo.length <= MAX_GUIA && dibujo.every(dentro)
        && (vuelta ? puntos.length === 1 && pide.length === 2 && pide[0] >= 100 && pide[0] <= 50000 && pide[1] >= 0 && pide[1] < 360 : pide === 1 || pide === 0 && puntos.length > 1);
      if (!bien) return mal;
      return { modo: bici ? 'bici' : 'pie', titulo: titulo.slice(0, MAX_TITULO), nivel, metros, puntos, guia: dibujo,
        ...(vuelta ? { forma: 'vuelta', radio: +pide[0], rumbo: +pide[1] } : { forma: pide ? 'guia' : 'puntos' }) };
    } catch { return mal; }
  }

  // ¿La ruta calculada ahora es la que se envió? Mira la longitud y que pase por todos los puntos de guía, en orden.
  function misma(ruta, envio) {
    if (Math.abs(ruta.distancia - envio.metros) > Math.max(60, envio.metros * 0.02)) return false;
    let i = 1;
    return envio.guia.every(p => {
      while (i < ruta.coords.length && separacion(p, ruta.coords[i - 1], ruta.coords[i]) > 30) i++;
      return i < ruta.coords.length;
    });
  }
  // Metros de un punto al trozo de camino entre otros dos.
  function separacion(p, a, b) {
    const ky = 111320, kx = ky * Math.cos(p[0] * Math.PI / 180), ax = (a[1] - p[1]) * kx, ay = (a[0] - p[0]) * ky, dx = (b[1] - a[1]) * kx, dy = (b[0] - a[0]) * ky, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
    return Math.hypot(ax + t * dx, ay + t * dy);
  }

  return { guia, crear, leer, misma };
})(typeof module !== 'undefined' ? require('./seguir.js') : Seguir);
if (typeof module !== 'undefined') module.exports = Enlace;
