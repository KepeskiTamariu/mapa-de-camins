// Interpreta la respuesta de BRouter. Sin mapa ni red, para poder probarlo aparte.
const Ruta = (() => {
  const CON_TRAFICO = /^(trunk|primary|secondary|tertiary)(_link)?$/;
  const SIN_ASFALTO = /^(unpaved|gravel|ground|dirt|compacted|fine_gravel|earth|grass|sand|pebblestone|mud)$/;
  const PROHIBIDO = /^(private|no|agricultural|customers|delivery|permit|military|psv|hov)$/;
  const PERMITIDO = /^(yes|designated|permissive|destination)$/;

  function etiquetas(texto) {
    const t = {};
    for (const par of (texto || '').split(' ')) {
      const i = par.indexOf('=');
      if (i > 0) t[par.slice(0, i)] = par.slice(i + 1);
    }
    return t;
  }

  function tipo(t) {
    const h = t.highway || '';
    if (CON_TRAFICO.test(h)) return 'trafico';
    if (h === 'unclassified' || h === 'road') return SIN_ASFALTO.test(t.surface || '') ? 'camino' : 'tranquila';
    if (/^(residential|living_street|service|pedestrian)$/.test(h)) return 'calle';
    return 'camino';
  }

  const en = (v, lista) => lista.split('|').includes(v);

  // Mismas reglas que los perfiles .brf: segunda comprobación, por si acaso.
  function prohibido(t, modo = 'pie') {
    const acceso = PROHIBIDO.test(t.access || '');
    if (modo === 'bici') {
      if (t.bicycle) {
        if (en(t.bicycle, 'no|private|use_sidepath|permit')) return true;
        if (PERMITIDO.test(t.bicycle) || t.bicycle === 'dismount') return false;
      }
      if (t.vehicle) {
        if (en(t.vehicle, 'no|private|agricultural|permit|military|emergency|psv|hov')) return true;
        if (PERMITIDO.test(t.vehicle) || t.vehicle === 'yes') return false;
      }
      return acceso;
    }
    if (t.foot && en(t.foot, 'no|private|permit|use_sidepath')) return true;
    if (t.foot && PERMITIDO.test(t.foot)) return false;
    return acceso;
  }

  function dudoso(t, modo = 'pie') {
    if (t.highway !== 'path') return false;
    if (en(t.trail_visibility, 'bad|horrible|no')) return true;
    if (modo === 'bici') {
      if (en(t.smoothness, 'horrible|very_horrible|impassable')) return true;
      return !PERMITIDO.test(t.bicycle || '') && !t['mtb:scale'];
    }
    if (['iwn', 'nwn', 'rwn', 'lwn'].some(r => t['route_hiking_' + r] === 'yes')) return false;
    return !t.surface && !t.sac_scale && !t.trail_visibility;
  }

  // Cada fila de "messages" describe el tramo que TERMINA en su coordenada.
  function interpretar(geojson, modo = 'pie') {
    const f = geojson.features[0];
    const p = f.properties;
    const coords = f.geometry.coordinates.map(c => [c[1], c[0]]);
    const [cab, ...filas] = p.messages;
    const col = n => cab.indexOf(n);
    const cLon = col('Longitude'), cLat = col('Latitude'), cDist = col('Distance'),
      cVia = col('WayTags'), cNodo = col('NodeTags');
    const clave = (lat, lon) => Math.round(lat * 1e6) + ',' + Math.round(lon * 1e6);

    const tramos = [];
    const metros = { camino: 0, calle: 0, tranquila: 0, trafico: 0 };
    let desde = 0, cortado = false, metrosDudosos = 0, desmontar = 0;
    filas.forEach((fila, n) => {
      const via = etiquetas(fila[cVia]);
      const meta = (+fila[cLat]) + ',' + (+fila[cLon]);
      let hasta = desde + 1;
      while (hasta < coords.length && clave(...coords[hasta]) !== meta) hasta++;
      if (n === filas.length - 1) hasta = coords.length - 1;
      if (hasta >= coords.length) throw new Error('La ruta recibida no se puede interpretar');
      const tp = tipo(via);
      metros[tp] += +fila[cDist];
      if (dudoso(via, modo)) metrosDudosos += +fila[cDist];
      if (modo === 'bici' && via.bicycle === 'dismount') desmontar += +fila[cDist];
      if (prohibido(via, modo) || prohibido(etiquetas(fila[cNodo]), modo)) cortado = true;
      const puntos = coords.slice(desde, hasta + 1);
      const ultimo = tramos[tramos.length - 1];
      if (ultimo && ultimo.tipo === tp) ultimo.puntos.push(...puntos.slice(1));
      else tramos.push({ tipo: tp, puntos });
      desde = hasta;
    });

    return {
      coords, tramos, metros, prohibida: cortado, dudosos: metrosDudosos, desmontar,
      distancia: +p['track-length'],
      subida: +p['filtered ascend'],
      segundos: +p['total-time'],
      carretera: metros.tranquila + metros.trafico
    };
  }

  // Parte del recorrido de "a" que también está en "b" (0 a 1).
  function compartido(a, b) {
    const celda = 25, k = Math.cos(a.coords[0][0] * Math.PI / 180);
    const pasos = r => {
      const out = [];
      for (let i = 1; i < r.coords.length; i++) {
        const [p, q] = [r.coords[i - 1], r.coords[i]];
        const n = Math.max(1, Math.round(metrosEntre(p, q) / 15)), m = metrosEntre(p, q) / n;
        for (let j = 0; j < n; j++) out.push([
          Math.round((p[0] + (q[0] - p[0]) * j / n) * 111200 / celda),
          Math.round((p[1] + (q[1] - p[1]) * j / n) * 111200 * k / celda), m]);
      }
      return out;
    };
    const cerca = new Set();
    for (const [y, x] of pasos(b)) for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) cerca.add((y + i) + ',' + (x + j));
    let si = 0, total = 0;
    for (const [y, x, m] of pasos(a)) { total += m; if (cerca.has(y + ',' + x)) si += m; }
    return total ? si / total : 1;
  }

  // La carretera con tráfico pesa el doble que la tranquila.
  const peso = r => r.metros.tranquila + 2 * r.metros.trafico;

  function parecidas(a, b) {
    const comun = Math.min(compartido(a, b), compartido(b, a));
    const pocaDiferencia = Math.abs(peso(a) - peso(b)) < Math.max(400, a.distancia * 0.03);
    return comun > 0.95 ? Math.abs(peso(a) - peso(b)) < 1000 : comun > 0.7 && pocaDiferencia;
  }

  // candidatas: rutas ya calculadas. rodeo: 0.3 = hasta un 30 % más de tiempo que la rápida.
  function elegir(candidatas, rodeo, modo = 'pie') {
    const validas = candidatas.filter(r => !r.prohibida);
    if (!validas.length) return null;
    const rapida = validas.reduce((a, b) => b.segundos < a.segundos ? b : a);
    const limite = rapida.segundos * (1 + rodeo) + 30;
    const dentro = validas.filter(r => r.segundos <= limite);
    const menos = lista => lista.reduce((a, b) => peso(b) < peso(a) || (peso(b) === peso(a) && b.segundos < a.segundos) ? b : a);
    const sin = menos(dentro);
    const rutas = [{ clase: 'rapida', ruta: rapida }];
    const distinta = r => rutas.every(x => !parecidas(x.ruta, r));
    if (sin !== rapida && peso(sin) < peso(rapida) && distinta(sin)) {
      // Equilibrada: la que mejor cambia minutos por carretera evitada, distinta de las otras dos.
      const segPorMetro = modo === 'bici' ? 0.18 : 0.6;
      const nota = r => r.segundos + peso(r) * segPorMetro;
      const medias = dentro.filter(r => r !== rapida && r !== sin && peso(r) < peso(rapida) && !parecidas(r, sin) && distinta(r));
      if (medias.length) rutas.push({ clase: 'equilibrada', ruta: medias.reduce((a, b) => nota(b) < nota(a) ? b : a) });
      rutas.push({ clase: 'sin', ruta: sin });
    }
    // Una opción con bastante menos carretera que queda fuera del límite.
    const mejor = menos(validas);
    const fuera = !dentro.includes(mejor) && peso(sin) - peso(mejor) > 400 && !parecidas(mejor, sin) ? mejor : null;
    return { rutas, fuera, rapida };
  }

  function metrosEntre(a, b) {
    const r = Math.PI / 180;
    const x = (b[1] - a[1]) * r * Math.cos((a[0] + b[0]) / 2 * r);
    return Math.hypot(x, (b[0] - a[0]) * r) * 6371000;
  }

  function distanciaTexto(m) {
    if (m < 1000) return Math.round(m / 10) * 10 + ' m';
    return (m / 1000).toFixed(1).replace('.', ',') + ' km';
  }

  function tiempoTexto(s) {
    const min = Math.round(s / 300) * 5;
    if (min < 60) return Math.max(5, min) + ' min';
    return Math.floor(min / 60) + ' h' + (min % 60 ? ' ' + (min % 60) + ' min' : '');
  }

  function explicarError(texto) {
    const t = (texto || '').toLowerCase();
    if (/position not mapped/.test(t))
      return { tipo: 'sin-camino', texto: 'Uno de los dos puntos no tiene cerca ningún camino por el que se pueda pasar. Muévelo hacia un camino o una calle.' };
    if (/island|no track found/.test(t))
      return { tipo: 'sin-ruta', texto: 'No hay ninguna ruta posible entre A y B sin pasar por tramos prohibidos, privados o demasiado difíciles, o falta algún camino en el mapa. Prueba a mover un punto.' };
    if (/profile/.test(t))
      return { tipo: 'perfil', texto: 'El servicio de rutas no ha podido calcularla. Espera un momento y vuelve a probar.' };
    if (/watchdog|timeout|killed/.test(t))
      return { tipo: 'ocupado', texto: 'El servicio de rutas está ocupado o la ruta es demasiado larga. Espera un momento y vuelve a probar.' };
    return { tipo: 'otro', texto: 'El servicio de rutas no ha podido calcularla. Espera un momento y vuelve a probar.' };
  }

  return { etiquetas, tipo, prohibido, dudoso, compartido, parecidas, elegir, interpretar, metrosEntre, distanciaTexto, tiempoTexto, explicarError };
})();
if (typeof module !== 'undefined') module.exports = Ruta;
