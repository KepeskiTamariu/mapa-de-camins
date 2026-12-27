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

  function prohibido(t) {
    if (t.foot && /^(no|private|permit|use_sidepath)$/.test(t.foot)) return true;
    if (t.foot && PERMITIDO.test(t.foot)) return false;
    return PROHIBIDO.test(t.access || '');
  }

  // Cada fila de "messages" describe el tramo que TERMINA en su coordenada.
  function interpretar(geojson) {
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
    let desde = 0, cortado = false;
    filas.forEach((fila, n) => {
      const via = etiquetas(fila[cVia]);
      const meta = (+fila[cLat]) + ',' + (+fila[cLon]);
      let hasta = desde + 1;
      while (hasta < coords.length && clave(...coords[hasta]) !== meta) hasta++;
      if (n === filas.length - 1) hasta = coords.length - 1;
      if (hasta >= coords.length) throw new Error('La ruta recibida no se puede interpretar');
      const tp = tipo(via);
      metros[tp] += +fila[cDist];
      if (prohibido(via) || prohibido(etiquetas(fila[cNodo]))) cortado = true;
      const puntos = coords.slice(desde, hasta + 1);
      const ultimo = tramos[tramos.length - 1];
      if (ultimo && ultimo.tipo === tp) ultimo.puntos.push(...puntos.slice(1));
      else tramos.push({ tipo: tp, puntos });
      desde = hasta;
    });

    return {
      coords, tramos, metros, prohibida: cortado,
      distancia: +p['track-length'],
      subida: +p['filtered ascend'],
      segundos: +p['total-time'],
      carretera: metros.tranquila + metros.trafico
    };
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
    if (/watchdog|timeout|killed/.test(t))
      return { tipo: 'ocupado', texto: 'El servicio de rutas está ocupado o la ruta es demasiado larga. Espera un momento y vuelve a probar.' };
    return { tipo: 'otro', texto: 'El servicio de rutas no ha podido calcularla. Espera un momento y vuelve a probar.' };
  }

  return { etiquetas, tipo, prohibido, interpretar, metrosEntre, distanciaTexto, tiempoTexto, explicarError };
})();
if (typeof module !== 'undefined') module.exports = Ruta;
