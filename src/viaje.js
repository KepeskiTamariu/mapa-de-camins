// Viajes de varios días: elige dónde dormir cada noche para que las etapas midan lo que se ha pedido. Sin mapa ni red, para poder probarlo aparte.
// Los sitios los hace dormir/generar.py: [lat, lon, nombre, poblacion, cuantos, alojamientos].
const Viaje = (Ruta => {
  const CLASES = ['Refugio guardado', 'Refugio libre', 'Albergue', 'Camping', 'Casa rural o pensión', 'Hotel'];
  const MAX_DIAS = 60;
  // Metros en línea recta que se avanzan por hora de camino, y por kilómetro andado. Solo para empezar: luego mandan las etapas ya calculadas.
  const AVANCE = { pie: { tiempo: 2900, km: 740 }, bici: { tiempo: 9500, km: 740 } };
  const m = Ruta.metrosEntre;

  // limite: { tipo: 'tiempo' (horas) | 'km', valor } por día. Se apunta algo por debajo, porque es lo que uno se ve capaz de hacer.
  const mide = (r, l) => l.tipo === 'tiempo' ? r.segundos / 3600 : r.distancia / 1000;
  const meta = l => l.valor * 0.88;
  const TOPE = 1.1, MINIMO = 0.5;
  const encaja = (r, l) => { const x = mide(r, l) / l.valor; return x <= TOPE && x >= MINIMO; };
  const desajuste = (r, l) => { const x = mide(r, l) / meta(l); return x > 1 ? (x - 1) * 1.6 : 1 - x; };

  // Lo que cuesta acabar el día en un sitio: sin alojamiento conocido, solo si no hay otra cosa.
  function pega(s, modo) {
    let p = s[4] ? 0 : 0.45;
    if (s[4] > 60) p += 0.15; // ciudades grandes: mucha calle para entrar y salir
    if (s[4] && s[5].every(a => a[0] === 1)) p += 0.2;
    if (modo === 'bici' && !s[3] && s[5].every(a => a[0] < 2)) p += 0.6;
    return p;
  }

  const plano = (p, o) => [(p[1] - o[1]) * 111195 * Math.cos(o[0] * Math.PI / 180), (p[0] - o[0]) * 111195];
  const mapa = (q, o) => [o[0] + q[1] / 111195, o[1] + q[0] / (111195 * Math.cos(o[0] * Math.PI / 180))];
  const lado = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const cruzan = (a, b, c, d) => lado(a, b, c) * lado(a, b, d) < 0 && lado(c, d, a) * lado(c, d, b) < 0;

  // Sitios junto a cada punto de la guía y, entre ellos, la cadena con las etapas más parejas.
  // guia: puntos en plano, sin los extremos. tramos: cuántas etapas quedan hasta el final.
  function encadenar(guia, ini, fin, d, sitios, usados, modo) {
    if (!guia.length) return { cadena: [], coste: 0 };
    const capas = [];
    for (const g of guia) {
      const c = [];
      for (const s of sitios) {
        const lejos = Math.hypot(s.q[0] - g[0], s.q[1] - g[1]) / d;
        if (lejos < 0.75 && !usados.has(s)) c.push({ s, propio: pega(s.s, modo) + lejos * 0.5 });
      }
      if (!c.length) return null;
      capas.push(c.sort((a, b) => a.propio - b.propio).slice(0, 40));
    }
    const etapa = (a, b) => { const x = Math.hypot(a[0] - b[0], a[1] - b[1]) / d; return x > 1 ? (x - 1) ** 2 * 14 : (1 - x) ** 2 * 5; };
    capas[0].forEach(x => { x.total = x.propio + etapa(ini, x.s.q); });
    for (let i = 1; i < capas.length; i++) for (const x of capas[i]) {
      x.total = Infinity;
      for (const y of capas[i - 1]) { const t = y.total + etapa(y.s.q, x.s.q) + (y.s === x.s ? 50 : 0); if (t < x.total) { x.total = t; x.de = y; } }
      x.total += x.propio;
    }
    let mejor = null, total = Infinity;
    for (const x of capas[capas.length - 1]) { const t = x.total + etapa(x.s.q, fin); if (t < total) { total = t; mejor = x; } }
    const cadena = [];
    for (let x = mejor; x; x = x.de) cadena.unshift(x.s);
    return new Set(cadena).size === cadena.length ? { cadena, coste: total / (cadena.length + 1) } : null;
  }

  // Una vuelta de n etapas: un óvalo que pasa por la salida, hacia ese rumbo.
  function ovalo(n, d, rumbo, chato) {
    const paso = 720, pts = [], g = rumbo * Math.PI / 180;
    for (let i = 0; i <= paso; i++) { const t = i / paso * 2 * Math.PI; pts.push([Math.sin(t) * chato, 1 - Math.cos(t)]); }
    let largo = 0;
    const ac = pts.map((p, i) => i ? largo += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0);
    // La cuerda entre noches es algo más corta que el arco: se agranda para compensar.
    const e = n * d / largo * (n < 12 ? (Math.PI / n) / Math.sin(Math.PI / n) : 1), out = [];
    for (let k = 1; k < n; k++) { const p = pts[ac.findIndex(x => x >= largo * k / n)]; out.push([(p[0] * Math.cos(g) + p[1] * Math.sin(g)) * e, (p[1] * Math.cos(g) - p[0] * Math.sin(g)) * e]); }
    return out;
  }

  const preparar = (sitios, o) => sitios.map(s => ({ s, q: plano(s, o) }));

  // Añade noches a una vuelta que se ha quedado corta, abriendo una etapa en dos hacia un sitio que quede libre.
  function alargar(cadena, n, d, sitios, modo) {
    const v = [{ q: [0, 0] }, ...cadena];
    while (v.length < n) {
      let mejor = null;
      const dentro = new Set(v);
      for (let i = 0; i < v.length; i++) {
        const a = v[i].q, b = v[(i + 1) % v.length].q;
        for (const s of sitios) {
          const x = Math.hypot(s.q[0] - a[0], s.q[1] - a[1]) / d, y = Math.hypot(s.q[0] - b[0], s.q[1] - b[1]) / d;
          if (x < 0.6 || y < 0.6 || x > 1.2 || y > 1.2 || dentro.has(s)) continue;
          const coste = pega(s.s, modo) + (x > 1 ? (x - 1) * 3 : 1 - x) + (y > 1 ? (y - 1) * 3 : 1 - y);
          if (mejor && coste >= mejor.coste) continue;
          if (v.some((w, k) => k !== i && k !== (i + 1) % v.length && Math.hypot(w.q[0] - s.q[0], w.q[1] - s.q[1]) < 0.55 * d)) continue;
          if (v.some((w, k) => { const z = v[(k + 1) % v.length]; return k !== i && (cruzan(a, s.q, w.q, z.q) || cruzan(s.q, b, w.q, z.q)); })) continue;
          mejor = { i, s, coste };
        }
      }
      if (!mejor) break;
      v.splice(mejor.i + 1, 0, mejor.s);
    }
    return v.slice(1);
  }

  // Dos días: ir por un lado y volver por otro. El sitio queda más cerca que una etapa en línea recta, porque se da un rodeo.
  function unaNoche(sitios, origen, d, modo) {
    const out = [];
    for (let rumbo = 0; rumbo < 360; rumbo += 45) {
      const g = mapa([Math.sin(rumbo * Math.PI / 180) * d * 0.75, Math.cos(rumbo * Math.PI / 180) * d * 0.75], origen);
      let mejor = null, coste = Infinity;
      for (const s of sitios) { const c = pega(s, modo) + m(s, g) / d * 1.5; if (c < coste && m(s, g) < 0.5 * d) { coste = c; mejor = s; } }
      if (mejor && !out.some(p => p.noches[0] === mejor)) out.push({ rumbo, coste, noches: [mejor] });
    }
    return out.sort((a, b) => a.coste - b.coste);
  }

  // Los mejores repartos posibles desde "origen", de mejor a peor y hacia lados distintos: [{ noches: [sitio], rumbo, coste }].
  // Si no caben tantos días sin repetir zona, devuelve menos noches.
  function repartir({ sitios, origen, dias, limite, modo, avance = AVANCE[modo][limite.tipo] }) {
    if (dias === 2) return unaNoche(sitios, origen, meta(limite) * avance, modo);
    const d = meta(limite) * avance, puestos = preparar(sitios, origen).filter(x => Math.hypot(...x.q) > 0.35 * d), nada = new Set(), planes = [];
    for (let rumbo = 0; rumbo < 360; rumbo += dias > 20 ? 60 : 30) {
      let mejor = null;
      // Con muchos días el óvalo entero no cabe en Cataluña: se empieza por el mayor que quepa y se alarga por dentro y por fuera.
      for (let n = dias; n >= Math.min(3, dias) && !mejor; n = n > 12 ? Math.floor(n * 0.85) : n - 1) for (const chato of [1, 0.6]) {
        const r = encadenar(ovalo(n, d, rumbo, chato), [0, 0], [0, 0], d, puestos, nada, modo);
        if (r && r.coste < 1.2 && (!mejor || r.coste < mejor.coste)) mejor = { ...r, rumbo };
      }
      if (!mejor) continue;
      if (mejor.cadena.length < dias - 1) mejor.cadena = alargar(mejor.cadena, dias, d, puestos, modo);
      planes.push({ rumbo, coste: mejor.coste + (dias - 1 - mejor.cadena.length) * 5, noches: mejor.cadena.map(x => x.s) });
    }
    planes.sort((a, b) => a.coste - b.coste);
    // Primero uno de cada lado; los parecidos, al final.
    const out = [], resto = [];
    for (const p of planes) (out.every(x => Math.abs((x.rumbo - p.rumbo + 540) % 360 - 180) >= 60) ? out : resto).push(p);
    return [...out, ...resto];
  }

  // Lo que falta del viaje, con el avance que se ha visto en las etapas ya hechas: estira o encoge el camino que queda.
  function rehacer({ sitios, desde, origen, faltan, limite, modo, avance, usados }) {
    const n = faltan.length + 1, d = meta(limite) * avance;
    if (!faltan.length) return [];
    const fin = plano(desde, origen), puestos = preparar(sitios, origen).filter(x => Math.hypot(...x.q) > 0.35 * d);
    const linea = [fin, ...faltan.map(s => plano(s, origen)), [0, 0]], c = [-fin[0], -fin[1]], l2 = c[0] ** 2 + c[1] ** 2 || 1;
    const con = k => linea.map(p => { const t = ((p[0] - fin[0]) * c[0] + (p[1] - fin[1]) * c[1]) / l2, b = [fin[0] + c[0] * t, fin[1] + c[1] * t]; return [b[0] + (p[0] - b[0]) * k, b[1] + (p[1] - b[1]) * k]; });
    const largo = l => l.reduce((a, p, i) => i ? a + Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) : 0, 0);
    let a = 0.4, b = 1.6;
    for (let i = 0; i < 20; i++) { const k = (a + b) / 2; if (largo(con(k)) > n * d) b = k; else a = k; }
    const l = con((a + b) / 2), total = largo(l), guia = [];
    for (let k = 1, i = 1, va = 0; k < n; k++) {
      const q = total * k / n;
      let t = Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]);
      while (va + t < q && i < l.length - 1) { va += t; i++; t = Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]); }
      const f = t ? (q - va) / t : 0;
      guia.push([l[i - 1][0] + (l[i][0] - l[i - 1][0]) * f, l[i - 1][1] + (l[i][1] - l[i - 1][1]) * f]);
    }
    const fuera = new Set(puestos.filter(x => usados.has(x.s))), r = encadenar(guia, fin, [0, 0], d, puestos, fuera, modo);
    return r ? r.cadena.map(x => x.s) : null;
  }

  // Otro final para una etapa que ha salido larga, corta o imposible. razon = metros en línea recta por hora (o km) que ha dado ese camino.
  // siguiente: por dónde seguía el viaje, para no desviarse.
  function otroFinal({ sitios, desde, quitados, siguiente, limite, modo, razon }) {
    const d = meta(limite) * razon;
    let mejor = null, coste = Infinity;
    for (const s of sitios) {
      if (quitados.has(s)) continue;
      const x = m(desde, s) / d;
      if (x > 1.25 || x < 0.5) continue;
      const c = pega(s, modo) + (x > 1 ? (x - 1) * 5 : (1 - x) * 1.6) + Math.max(0, m(s, siguiente) / d - 1) * 0.9;
      if (c < coste) { coste = c; mejor = s; }
    }
    return mejor;
  }

  // Por dónde pasar en un viaje de dos días, para no volver por el mismo camino: un pueblo a cada lado.
  function rodeo(desde, hasta, sitios, signo, limite, avance) {
    const d = meta(limite) * avance, q = plano(hasta, desde), l = Math.hypot(...q), alto = Math.sqrt(Math.max(0, (d / 2) ** 2 - (l / 2) ** 2)) || l * 0.2;
    const g = mapa([q[0] / 2 - q[1] / l * alto * signo, q[1] / 2 + q[0] / l * alto * signo], desde);
    let mejor = null, lejos = Infinity;
    for (const s of sitios) { if (!s[3] || s === hasta) continue; const x = m(s, g); if (x < lejos && m(s, desde) > 0.2 * d && m(s, hasta) > 0.2 * d) { lejos = x; mejor = s; } }
    return lejos < 0.4 * d ? mejor : null;
  }

  // Calcula las etapas de un reparto, de una en una. pedir(puntos) devuelve { ruta } o { fallo }.
  // Cada etapa que no mide lo pedido se intenta acabar en otro sitio, y lo que queda se ajusta a lo que se avanza de verdad en esa zona.
  // alCambiar(etapas, faltan) se llama con cada etapa buena. Devuelve { etapas, fallo } (fallo: el servicio ha dejado de responder o no hay paso).
  async function calcular({ sitios, origen, plan, hechas = [], faltan: quedan, limite, modo, pedir, alCambiar = () => {}, seguir = () => true }) {
    const etapas = hechas.slice(), usados = new Set(), dos = plan.noches.length === 1, casa = [origen[0], origen[1]];
    const base = AVANCE[modo][limite.tipo], vistos = [];
    let faltan = quedan ? quedan.slice() : plan.noches.slice(), desde = casa, fallo = null, escala = 1; // escala: en dos días, cuánto hay que encoger el rodeo
    // Media de lo previsto y de las últimas etapas; las recientes, que están al lado, pesan más.
    const avance = () => { const v = vistos.slice(-4); return Math.exp((Math.log(base) + v.reduce((a, x) => a + 2 * Math.log(x), 0)) / (1 + 2 * v.length)); };
    const una = async (a, b, signo) => {
      const via = dos ? rodeo(a, b, sitios, signo, limite, avance() * escala) : null;
      const r = await pedir([a, ...(via ? [via] : []), b]);
      return r.ruta && !r.ruta.prohibida ? { ruta: r.ruta, via } : { fallo: r.fallo || { tipo: 'sin-ruta' } };
    };
    const corte = f => f && !/^sin-/.test(f.tipo || '');
    const razonDe = (a, b, ruta) => m(a, b) / mide(ruta, limite);

    const usar = f => { for (const s of sitios) if (s === f || m(s, f) < 0.3 * meta(limite) * avance()) usados.add(s); };
    // Si se sigue un cálculo que se cortó, se parte de las etapas que ya estaban.
    for (const e of etapas) { if (!dos) vistos.push(razonDe(e.desde, e.fin, e.ruta)); usar(e.fin); desde = e.fin; }

    while (faltan.length) {
      let mejor = null, fin = faltan[0], razon = avance();
      const quitados = new Set(usados), rumbo = faltan[1] || casa;
      for (let intento = 0; intento < 4 && fin; intento++) {
        quitados.add(fin);
        const r = await una(desde, fin, 1);
        if (!seguir()) return { etapas, corte: true };
        if (corte(r.fallo)) return { etapas, fallo: r.fallo };
        if (r.ruta) {
          // Hay sitios sin otra salida que por donde se llega: si se vuelve mucho sobre los pasos de ayer, se prueba otro.
          const ayer = etapas[etapas.length - 1], repite = ayer ? Ruta.compartido(r.ruta, ayer.ruta) : 0;
          const x = { ...r, desde, fin, nota: desajuste(r.ruta, limite) + pega(fin, modo) + repite };
          if (!mejor || x.nota < mejor.nota) mejor = x;
          if (encaja(r.ruta, limite) && repite < 0.3) break;
          if (dos) razon = avance() * 0.75 * (escala *= meta(limite) / mide(r.ruta, limite));
          else razon = Math.sqrt(razon * razonDe(desde, fin, r.ruta));
        }
        fin = otroFinal({ sitios, desde, quitados, siguiente: rumbo, limite, modo, razon });
      }
      if (!mejor) { fallo = { tipo: 'sin-ruta' }; break; }
      etapas.push(mejor);
      if (!dos) vistos.push(razonDe(desde, mejor.fin, mejor.ruta));
      // Los sitios de al lado tampoco sirven ya: serían un día sin andar.
      usar(mejor.fin);
      desde = mejor.fin;
      faltan = faltan.slice(1);
      if (faltan.length) faltan = rehacer({ sitios, desde, origen, faltan, limite, modo, avance: avance(), usados }) || faltan;
      alCambiar(etapas, faltan);
    }
    if (fallo) return { etapas, fallo };

    // La última etapa acaba en la salida: si no encaja, se prueba a dormir la última noche en otro sitio.
    const ultima = await una(desde, casa, 1);
    if (!seguir()) return { etapas, corte: true };
    if (!ultima.ruta) return { etapas, fallo: ultima.fallo };
    let final = { ...ultima, desde, fin: null };
    const antes = etapas[etapas.length - 1], quitados = new Set(usados);
    let nota = Math.max(desajuste(antes.ruta, limite), desajuste(final.ruta, limite));
    for (let intento = 0; intento < 3 && !encaja(final.ruta, limite); intento++) {
      const rA = dos ? avance() * 0.75 * escala : razonDe(antes.desde, antes.fin, antes.ruta), rB = dos ? rA : razonDe(antes.fin, casa, final.ruta), mt = meta(limite);
      let s = null, coste = Infinity;
      for (const x of sitios) {
        if (quitados.has(x)) continue;
        const a = m(antes.desde, x) / rA / mt, b = m(x, casa) / rB / mt;
        if (Math.max(a, b) > 1.6 || Math.min(a, b) < 0.4) continue;
        const c = pega(x, modo) + 2 * Math.max(Math.abs(a - 1), Math.abs(b - 1));
        if (c < coste) { coste = c; s = x; }
      }
      if (!s) break;
      quitados.add(s);
      if (dos) escala *= Math.sqrt(meta(limite) / mide(final.ruta, limite));
      const a = await una(antes.desde, s, 1), b = a.ruta ? await una(s, casa, 1) : a;
      if (!seguir()) return { etapas, corte: true };
      if (corte(a.fallo) || corte(b.fallo)) break;
      if (!b.ruta) continue;
      const n = Math.max(desajuste(a.ruta, limite), desajuste(b.ruta, limite));
      if (n < nota) { nota = n; etapas[etapas.length - 1] = { ...a, desde: antes.desde, fin: s }; final = { ...b, desde: s, fin: null }; }
    }
    etapas.push(final);
    alCambiar(etapas, []);
    return { etapas };
  }

  // ---------- De A a B: en cuántos días y por qué zona parar ----------
  // Más de 8 horas de camino ya no es una excursión de un día. Las guías hablan de 20 a 25 km al día a pie, unas 6 o 7 horas, y de 5 a 8 en bici: ningún día pasa de 7 de media.
  // Para nombrar la zona se prefiere una villa a un pueblo, y un pueblo a un alojamiento suelto: se reconoce mejor.
  const LARGA = 8 * 3600, AL_DIA = 7 * 3600, CERCA = { pie: 4000, bici: 5000 };
  const diasPara = segundos => segundos > LARGA ? Math.max(2, Math.ceil(segundos / AL_DIA)) : 1;

  // tiempo(metros) y sitio(metros) dicen cuándo y dónde se está en cada punto de la ruta. Devuelve null si cabe en un día o
  // [{ dia, segundos, metros, sitio, lejos, desde, hasta, opciones }]; el último día no lleva sitio. desde y hasta: el trozo de ruta donde tiene sentido parar.
  function partir({ ruta, sitios, modo, tiempo }) {
    const dias = diasPara(ruta.segundos), T = ruta.segundos, D = ruta.distancia;
    if (dias < 2) return null;
    let s = 90, n = -90, o = 180, e = -180;
    for (const [a, b] of ruta.coords) { s = Math.min(s, a); n = Math.max(n, a); o = Math.min(o, b); e = Math.max(e, b); }
    // Un vértice cada 150 m basta para saber a qué altura de la ruta queda cada pueblo.
    const pts = [];
    let km = 0, ultimo = -Infinity, real = 0;
    for (let i = 1; i < ruta.coords.length; i++) real += m(ruta.coords[i - 1], ruta.coords[i]);
    ruta.coords.forEach((c, i) => { if (i) km += m(ruta.coords[i - 1], c); if (km - ultimo >= 150) { ultimo = km; pts.push([c[0], c[1], km * D / (real || 1)]); } });
    const junto = [];
    for (const x of sitios) {
      if (x[0] < s - 0.04 || x[0] > n + 0.04 || x[1] < o - 0.05 || x[1] > e + 0.05) continue;
      let lejos = Infinity, en = 0;
      for (const q of pts) { const y = m(x, q); if (y < lejos) { lejos = y; en = q[2]; } }
      if (lejos <= CERCA[modo]) junto.push({ sitio: x, lejos, metros: en, t: tiempo(en), propio: pega(x, modo) + (x[4] ? 0 : 0.35) + lejos / 12000 + [0.4, 0.22, 0][x[3]] });
    }
    // Donde no hay nada cerca, el corte queda en su sitio ideal y se dice.
    const ideal = [];
    for (let k = 1; k < dias; k++) { let a = 0, b = D; for (let i = 0; i < 30; i++) { const c = (a + b) / 2; if (tiempo(c) < T * k / dias) a = c; else b = c; } ideal.push({ sitio: null, lejos: 0, metros: a, t: tiempo(a), propio: 1.2 }); }
    const H = T / dias, coste = x => (x > H ? 11 : 5) * ((x - H) / H) ** 2;
    let capa = [{ t: 0, total: 0 }];
    for (let k = 1; k < dias; k++) {
      const nueva = [...junto.filter(x => Math.abs(x.t - H * k) < H * 0.45), ideal[k - 1]].map(x => ({ ...x, total: Infinity }));
      for (const x of nueva) for (const y of capa) { if (y.t >= x.t) continue; const c = y.total + coste(x.t - y.t) + x.propio; if (c < x.total) { x.total = c; x.de = y; } }
      capa = nueva.filter(x => x.total < Infinity);
      if (!capa.length) return null;
    }
    let x = capa.reduce((a, b) => b.total + coste(T - b.t) < a.total + coste(T - a.t) ? b : a);
    const cortes = [];
    for (; x.de; x = x.de) cortes.unshift(x);
    const en = t => { let a = 0, b = D; for (let i = 0; i < 30; i++) { const c = (a + b) / 2; if (tiempo(c) < t) a = c; else b = c; } return a; };
    return [...cortes, { metros: D, t: T }].map((c, i) => {
      const previo = i ? cortes[i - 1] : { t: 0, metros: 0 }, fin = i === cortes.length;
      const margen = Math.min(3600, H * 0.15);
      return { dia: i + 1, segundos: c.t - previo.t, metros: c.metros - previo.metros, km: c.metros, sitio: c.sitio || null, lejos: c.lejos || 0,
        ...(fin ? {} : { desde: en(c.t - margen), hasta: en(c.t + margen), opciones: junto.filter(y => y.sitio !== c.sitio && y.sitio[4] && Math.abs(y.t - c.t) <= margen).sort((a, b) => a.propio - b.propio).slice(0, 3).map(y => y.sitio) }) };
    });
  }

  // Alojamientos a menos de tantos metros de alguna de las rutas, de más cerca a más lejos: [{ cama, metros }].
  const JUNTO = { pie: 1000, bici: 2000 };
  function camasCerca(camas, coords, modo) {
    const radio = JUNTO[modo], ky = 111195, g = radio / ky, out = [];
    let s = 90, n = -90, o = 180, e = -180;
    for (const [a, b] of coords) { s = Math.min(s, a); n = Math.max(n, a); o = Math.min(o, b); e = Math.max(e, b); }
    for (const cama of camas) {
      const [, , a, b] = cama;
      if (a < s - g || a > n + g || b < o - g * 1.4 || b > e + g * 1.4) continue;
      const kx = ky * Math.cos(a * Math.PI / 180);
      let metros = Infinity;
      for (let i = 1; i < coords.length; i++) {
        const p = coords[i - 1], q = coords[i], ax = (p[1] - b) * kx, ay = (p[0] - a) * ky, dx = (q[1] - p[1]) * kx, dy = (q[0] - p[0]) * ky, l2 = dx * dx + dy * dy;
        const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
        metros = Math.min(metros, Math.hypot(ax + t * dx, ay + t * dy));
      }
      if (metros <= radio) out.push({ cama, metros });
    }
    return out.sort((x, y) => x.metros - y.metros);
  }

  // ---------- Fechas y textos ----------
  const dia = (fecha, n) => { const f = new Date(fecha + 'T12:00'); f.setDate(f.getDate() + n); return [f.getFullYear(), f.getMonth() + 1, f.getDate()].map(x => String(x).padStart(2, '0')).join('-'); };
  const diasEntre = (a, b) => Math.round((new Date(b + 'T12:00') - new Date(a + 'T12:00')) / 86400000) + 1;
  const cuantosDias = n => n === 7 ? '1 semana' : n === 14 ? '2 semanas' : n === 21 ? '3 semanas' : n + ' días';

  function totales(etapas) {
    const s = f => etapas.reduce((a, e) => a + f(e), 0);
    return { distancia: s(e => e.ruta.distancia), segundos: s(e => e.ruta.segundos), subida: s(e => e.ruta.subida), carretera: s(e => e.ruta.carretera), sinCama: etapas.filter((e, i) => e.fin && !e.fin[4]).length };
  }

  return { CLASES, MAX_DIAS, AVANCE, mide, meta, encaja, repartir, calcular, rehacer, otroFinal, rodeo, diasPara, partir, JUNTO, camasCerca, dia, diasEntre, cuantosDias, totales };
})(typeof module !== 'undefined' ? require('./ruta.js') : Ruta);
if (typeof module !== 'undefined') module.exports = Viaje;
