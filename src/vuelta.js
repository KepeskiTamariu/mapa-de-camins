// Rutas circulares: decide qué pedir a BRouter y qué vueltas enseñar. Sin mapa ni red, para poder probarlo aparte.
const Vuelta = (Ruta => {
  const MAX_PETICIONES = 16, SUFICIENTES = 10;
  const NOMBRES = ['Fácil', 'Media', 'Difícil'];

  // objetivo: { tipo: 'tiempo' (horas) | 'km', valor }.
  const medida = (r, o) => o.tipo === 'tiempo' ? r.segundos / 3600 : r.distancia / 1000;
  // Con tiempo se apunta algo por debajo: quien tiene 3 h prefiere que le sobre a que le falte.
  const meta = o => o.valor * (o.tipo === 'tiempo' ? 0.93 : 1);
  const MARGEN = { tiempo: [0.75, 1.07], km: [0.85, 1.15] };
  const MARGEN_AMPLIO = { tiempo: [0.55, 1.3], km: [0.6, 1.4] };
  const cabe = (r, o, margen = MARGEN) => { const x = medida(r, o) / o.valor; return x >= margen[o.tipo][0] && x <= margen[o.tipo][1]; };
  const error = (r, o) => Math.abs(Math.log(medida(r, o) / meta(o)));

  // Subida acumulada sin contar vaivenes de menos de 10 m, que suelen ser ruido.
  function subidaDe(coords) {
    let base = coords[0][2] || 0, total = 0;
    for (const c of coords) {
      const h = c[2] || 0;
      if (h > base + 10) { total += h - base; base = h; } else if (h < base) base = h;
    }
    return total;
  }

  // BRouter pasa por unos puntos de guía y a veces entra a uno y sale por el mismo camino.
  // Esos ramales de ida y vuelta no aportan nada: se quitan de la respuesta antes de interpretarla.
  function recortar(geojson) {
    const f = geojson.features[0], p = f.properties, coords = f.geometry.coordinates, [cab, ...filas] = p.messages;
    const [cLon, cLat, cDist, cNodo, cHora] = ['Longitude', 'Latitude', 'Distance', 'NodeTags', 'Time'].map(n => cab.indexOf(n));
    const micro = c => [Math.round(c[0] * 1e6), Math.round(c[1] * 1e6)], igual = (a, b) => a[0] === b[0] && a[1] === b[1];
    const metros = (a, b) => Ruta.metrosEntre([a[1], a[0]], [b[1], b[0]]);
    // De qué fila es cada paso entre dos puntos seguidos.
    const fila = [];
    let i = 0;
    filas.forEach((x, n) => {
      const fin = [+x[cLon], +x[cLat]];
      if (i >= coords.length - 1 || (+x[cDist] < 2 && igual(micro(coords[i]), fin) && n < filas.length - 1)) return;
      do { i++; fila[i] = n; } while (i < coords.length - 1 && (n === filas.length - 1 || !igual(micro(coords[i]), fin)));
    });
    if (i !== coords.length - 1) return geojson; // no se entiende: se deja como está
    const quedan = [0];
    for (let k = 1; k < coords.length; k++) {
      const u = quedan.length - 1;
      if (igual(coords[k], coords[quedan[u]])) continue;
      if (u && igual(coords[k], coords[quedan[u - 1]])) quedan.pop(); else quedan.push(k);
    }
    if (quedan.length === coords.length || quedan.length < 4) return geojson;
    const nuevas = [], largo = filas.map(() => 0);
    for (let k = 1; k < coords.length; k++) largo[fila[k]] += metros(coords[k - 1], coords[k]);
    let total = 0;
    for (let q = 1; q < quedan.length; q++) {
      const k = quedan[q], n = fila[k], x = filas[n], m = metros(coords[k - 1], coords[k]) * (largo[n] ? +x[cDist] / largo[n] : 1);
      let u = nuevas[nuevas.length - 1];
      if (!u || u.n !== n || quedan[q - 1] !== k - 1) nuevas.push(u = { n, m: 0 });
      u.m += m; u.k = k; total += m;
    }
    const recta = quedan.map(k => coords[k]), antes = subidaDe(coords), parte = total / Math.max(1, +p['track-length']);
    let reloj = 0;
    const messages = [cab, ...nuevas.map(({ n, m, k }) => {
      const x = filas[n].slice();
      [x[cLon], x[cLat]] = micro(coords[k]).map(String);
      x[cDist] = String(m);
      // La hora va acumulada: se rehace con la parte de cada fila que queda.
      if (cHora >= 0) { reloj += (+filas[n][cHora] - (n ? +filas[n - 1][cHora] : 0)) * Math.min(1, m / (+filas[n][cDist] || 1)); x[cHora] = String(reloj); }
      if (fila[k + 1] === n) x[cNodo] = ''; // la puerta o el vado estaban más allá, en el trozo quitado
      return x;
    })];
    return { ...geojson, features: [{ ...f, geometry: { ...f.geometry, coordinates: recta }, properties: { ...p, messages,
      'track-length': String(Math.round(total)), 'filtered ascend': String(Math.round(+p['filtered ascend'] * (antes ? subidaDe(recta) / antes : 1))),
      'total-time': String(Math.round(+p['total-time'] * parte)) } }] };
  }

  // Metros que se andan por segunda vez, en cualquier sentido.
  function repetido(ruta) {
    const vistos = new Set(), k = c => c[0] + ',' + c[1];
    let metros = 0;
    for (let i = 1; i < ruta.coords.length; i++) {
      const a = k(ruta.coords[i - 1]), b = k(ruta.coords[i]), lado = a < b ? a + '|' + b : b + '|' + a;
      if (a === b) continue;
      if (vistos.has(lado)) metros += Ruta.metrosEntre(ruta.coords[i - 1], ruta.coords[i]);
      vistos.add(lado);
    }
    return metros;
  }

  // Dificultad por la cuesta y el terreno, no por lo larga que es: eso ya lo elige la persona.
  function dificultad(ruta, modo = 'pie') {
    const cuesta = ruta.subida / Math.max(1, ruta.distancia / 1000);
    const [c1, c2, s1, s2] = modo === 'bici' ? [12, 25, 600, 1200] : [20, 55, 400, 900];
    const suma = f => ruta.trechos.reduce((a, t) => a + (f(t) ? t.metros : 0), 0);
    let nivel = cuesta >= c2 || ruta.subida >= s2 ? 2 : cuesta >= c1 || ruta.subida >= s1 ? 1 : 0;
    const motivos = [nivel === 2 ? 'mucha subida' : nivel === 1 ? 'algo de subida' : 'poca subida'];
    // De A a B se puede bajar mucho más de lo que se sube, y a pie eso también cansa: cuenta tres cuartos.
    const baja = modo === 'pie' && ruta.alturas ? 0.75 * Ruta.bajada(ruta) : 0, cb = baja / Math.max(1, ruta.distancia / 1000);
    const nb = cb >= c2 || baja >= s2 ? 2 : cb >= c1 || baja >= s1 ? 1 : 0;
    if (nb > nivel) { nivel = nb; motivos.push(nb === 2 ? 'mucha bajada' : 'bastante bajada'); }
    const duro = modo === 'bici' ? suma(t => t.mtb && !/^0/.test(t.mtb) || /^grade[45]$/.test(t.pista)) : suma(t => t.sac === 'mountain_hiking');
    if (duro >= 300) {
      nivel = Math.max(nivel, 1);
      motivos.push(`${Ruta.distanciaTexto(duro)} de ${modo === 'bici' ? 'firme irregular' : 'sendero de montaña'}`);
    }
    return { nivel, nombre: NOMBRES[nivel], motivos, cuesta };
  }

  // Hacia dónde queda el punto más lejano de la vuelta.
  function direccion(ruta) {
    const s = ruta.coords[0];
    let lejos = s, max = 0;
    for (const c of ruta.coords) { const m = Ruta.metrosEntre(s, c); if (m > max) { max = m; lejos = c; } }
    const g = Math.atan2((lejos[1] - s[1]) * Math.cos(s[0] * Math.PI / 180), lejos[0] - s[0]) * 180 / Math.PI;
    return ['norte', 'noreste', 'este', 'sureste', 'sur', 'suroeste', 'oeste', 'noroeste'][Math.round((g + 360) / 45) % 8];
  }

  const util = r => r && !r.prohibida && repetido(r) <= r.distancia * 0.25;
  const distinta = (r, lista) => lista.every(x => Math.min(Ruta.compartido(r, x), Ruta.compartido(x, r)) < 0.6);
  // Menos es mejor: poco que repetir, poca carretera, pocos caminos dudosos y cerca de lo pedido.
  // Lo señalizado solo desempata: pesa veinte veces menos que la carretera.
  const nota = (r, o, modo) => error(r, o) + 1.5 * repetido(r) / r.distancia + (Ruta.peso(r) - 0.05 * Ruta.senalizados(r, modo)) / r.distancia;

  // hechas: [{ rumbo, radio, ruta }] (ruta null si falló). Devuelve hasta 3, de más suave a más dura.
  function elegir(hechas, objetivo, modo = 'pie') {
    const buenas = hechas.map(h => h.ruta).filter(util);
    let lista = buenas.filter(r => cabe(r, objetivo)), exactas = true;
    if (!lista.length) { exactas = false; lista = buenas.filter(r => cabe(r, objetivo, MARGEN_AMPLIO)); }
    lista.sort((a, b) => nota(a, objetivo, modo) - nota(b, objetivo, modo));
    const sel = [], nivel = r => dificultad(r, modo).nivel;
    for (const n of [0, 1, 2]) { const r = lista.find(x => nivel(x) === n && distinta(x, sel)); if (r) sel.push(r); }
    for (const r of lista) if (sel.length < 3 && !sel.includes(r) && distinta(r, sel)) sel.push(r);
    sel.sort((a, b) => nivel(a) - nivel(b) || a.subida / a.distancia - b.subida / b.distancia);
    return { rutas: sel, exactas };
  }

  // Siguiente petición, o null si ya basta. tanda: 0, 1, 2… gira los rumbos para dar vueltas nuevas.
  function siguiente(hechas, objetivo, modo = 'pie', tanda = 0) {
    if (hechas.length >= MAX_PETICIONES) return null;
    const giro = [0, 45, 22, 67][tanda % 4];
    const kmAprox = objetivo.tipo === 'km' ? objetivo.valor : meta(objetivo) * (modo === 'bici' ? 13 : 3.6);
    const inicial = kmAprox * 1000 / (modo === 'bici' ? 5.3 : 5.5);
    const limpio = (rumbo, radio) => ({ rumbo, radio: Math.round(Math.max(200, Math.min(radio, kmAprox * 1000 / 2.5))) });
    const conRuta = hechas.filter(h => h.ruta);
    for (const r of [0, 180, 90, 270]) {
      const rumbo = r + giro;
      if (hechas.some(h => h.rumbo === rumbo)) continue;
      // Lo que ha salido en los otros rumbos dice si aquí los caminos dan más o menos vuelta.
      const razones = conRuta.map(h => h.radio * meta(objetivo) / medida(h.ruta, objetivo)).sort((a, b) => a - b);
      const media = razones.length ? razones[razones.length >> 1] : inicial;
      return limpio(rumbo, Math.max(inicial * 0.35, Math.min(inicial * 1.3, media)));
    }
    const { rutas, exactas } = elegir(hechas, objetivo, modo);
    // Se sigue más allá de lo normal solo donde cuesta encontrar algo que encaje.
    if (hechas.length >= SUFICIENTES && exactas && rutas.length > 1) return null;
    const niveles = exactas ? rutas.map(r => dificultad(r, modo).nivel) : [];
    // Con tres vueltas buenas basta, pero si son de la misma dificultad se busca un poco más.
    if (exactas && rutas.length === 3 && (new Set(niveles).size > 1 || hechas.length >= 7)) return null;
    const pendientes = [];
    for (const rumbo of new Set(hechas.map(h => h.rumbo))) {
      const suyas = hechas.filter(h => h.rumbo === rumbo), ultima = suyas[suyas.length - 1];
      // Si ya dio la medida pedida pero repite camino, cambiar el tamaño no lo arregla: se gira más abajo.
      if (suyas.length >= (exactas ? 3 : 4) || suyas.some(h => h.ruta && cabe(h.ruta, objetivo))) continue;
      const con = suyas.filter(h => h.ruta).sort((a, b) => error(a.ruta, objetivo) - error(b.ruta, objetivo))[0];
      if (!con) { pendientes.push({ rumbo, radio: ultima.radio * 0.7, orden: 3 }); continue; }
      // En sitios con riscos, un poco más de radio puede doblar la vuelta: si ya hay una corta y una larga, se prueba en medio.
      const lado = f => suyas.filter(h => h.ruta && f(medida(h.ruta, objetivo) - meta(objetivo))).sort((a, b) => error(a.ruta, objetivo) - error(b.ruta, objetivo))[0];
      const corta = lado(d => d < 0), larga = lado(d => d >= 0);
      const base = corta && larga ? Math.sqrt(corta.radio * larga.radio)
        : con.radio * Math.max(0.35, Math.min(2.5, meta(objetivo) / medida(con.ruta, objetivo)));
      const probado = suyas.some(h => Math.abs(h.radio / base - 1) < 0.04);
      pendientes.push({ rumbo, radio: probado ? base * (suyas.length % 2 ? 0.85 : 1.15) : base,
        orden: error(con.ruta, objetivo) + (niveles.includes(dificultad(con.ruta, modo).nivel) ? 1 : 0) + suyas.length * 0.3 });
    }
    // Antes de repetir un rumbo se prueban los intermedios: cambiar de rumbo suele rendir más que insistir.
    const nuevo = [45, 225, 135, 315].map(d => (d + giro) % 360).find(d => !hechas.some(h => h.rumbo === d));
    const cerca = conRuta.slice().sort((a, b) => error(a.ruta, objetivo) - error(b.ruta, objetivo))[0];
    if (nuevo !== undefined && cerca)
      pendientes.push({ rumbo: nuevo, radio: cerca.radio * Math.max(0.5, Math.min(2, meta(objetivo) / medida(cerca.ruta, objetivo))), orden: -1 });
    if (!pendientes.length) return null;
    const p = pendientes.sort((a, b) => a.orden - b.orden)[0];
    return limpio(p.rumbo, p.radio);
  }

  return { MAX_PETICIONES, NOMBRES, medida, recortar, repetido, dificultad, direccion, elegir, siguiente };
})(typeof module !== 'undefined' ? require('./ruta.js') : Ruta);
if (typeof module !== 'undefined') module.exports = Vuelta;
