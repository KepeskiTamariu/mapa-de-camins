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
    if (enRuta(t, modo)) return false;
    return !t.surface && !t.sac_scale && !t.trail_visibility;
  }

  const FIRME_BUENO = /^(asphalt|paved|concrete|paving_stones|compacted|fine_gravel|gravel|sett)$/;
  const BICI = ['bicycle_icn', 'bicycle_ncn', 'bicycle_rcn', 'bicycle_lcn', 'bicycle_'];
  const RUTA_BICI = [...BICI, 'bicycle_mtb', 'mtb_', 'mtb_lcn', 'mtb_mtb', 'mtb_ncn', 'mtb_rcn'];
  // A pie también valen las de bici, porque ahí están las vías verdes.
  const RUTA_PIE = ['hiking_iwn', 'hiking_nwn', 'hiking_rwn', 'hiking_lwn', 'hiking_', 'foot_nwn', 'foot_rwn', 'foot_lwn', 'foot_', ...BICI];
  const enRuta = (t, modo) => (modo === 'bici' ? RUTA_BICI : RUTA_PIE).some(r => t['route_' + r] === 'yes');
  const BARRERA = /^(gate|lift_gate|swing_gate|chain|door|fence|yes|debris|log|fallen_tree|rope|barrier|bar)$/;

  // Cuánto se puede fiar uno de poder pasar por aquí: 2 alta, 1 media, 0 baja.
  // Sin datos es siempre baja. Se guarda el motivo para enseñarlo.
  function confianza(t, nodo = {}, modo = 'pie') {
    const h = t.highway || '';
    const senal = enRuta(t, modo);
    const permiso = PERMITIDO.test((modo === 'bici' ? t.bicycle : t.foot) || '');
    const ruta = modo === 'bici' ? 'ruta de bici señalizada' : 'ruta señalizada';
    let nivel, motivo;
    const pon = (n, m) => { nivel = n; motivo = m; };
    const visible = /^(good|excellent)$/.test(t.trail_visibility || '');

    if (t.informal === 'yes') pon(0, 'Paso no oficial');
    else if (/^(bad|horrible|no)$/.test(t.trail_visibility || '')) pon(0, 'Sendero que se ve mal');
    else if (/^(horrible|very_horrible|impassable)$/.test(t.smoothness || '')) pon(0, 'Firme en muy mal estado');
    else if (h === 'track') {
      const g = t.tracktype, firme = t.surface || t.smoothness;
      if (g === 'grade5' || g === 'grade4') pon(senal ? 1 : 0, 'Pista de firme blando o irregular' + (senal ? ', pero ' + ruta : ''));
      else if (g === 'grade1' || g === 'grade2') pon(2, 'Pista en buen estado según el mapa' + (senal ? ' y ' + ruta : ''));
      else if (g === 'grade3' || firme) pon(senal ? 2 : 1, 'Pista con el firme descrito' + (senal ? ' y ' + ruta : ', sin señalizar'));
      else if (senal) pon(1, `Pista en ${ruta}, sin datos de su estado`);
      else pon(0, 'Pista sin datos de su estado ni señalización');
    } else if (h === 'path' || h === 'bridleway') {
      const datos = t.surface || t.sac_scale || visible || t.trail_visibility || t.smoothness || (modo === 'bici' && t['mtb:scale']);
      if (modo === 'bici' && dudoso(t, modo)) pon(0, 'No consta que el sendero sea apto para bici');
      else if (senal && datos) pon(2, `Sendero en ${ruta} y con datos`);
      else if (senal) pon(1, `Sendero en ${ruta}, sin datos de su estado`);
      else if (datos || permiso) pon(1, 'Sendero con algún dato, sin señalizar');
      else pon(0, 'Sendero sin datos ni señalización');
      if (nivel === 2 && t.sac_scale === 'mountain_hiking') pon(1, 'Sendero de montaña: puede ser empinado o irregular');
    } else if (h === 'service') {
      if (permiso || t.access === 'yes') pon(2, 'Vía de acceso con el paso permitido');
      else pon(1, 'Vía de acceso: podría ser de una finca');
    } else if (h === 'footway' || h === 'cycleway' || h === 'steps') {
      if (t.surface || permiso || senal) pon(2, h === 'cycleway' ? 'Carril bici' : 'Paso peatonal');
      else pon(1, (h === 'cycleway' ? 'Carril bici' : h === 'steps' ? 'Escaleras' : 'Paso peatonal') + ' sin más datos');
    } else if (h === 'unclassified' && SIN_ASFALTO.test(t.surface || '')) pon(1, 'Camino rural sin asfaltar');
    else if (h) pon(2, CON_TRAFICO.test(h) || h === 'unclassified' || h === 'road' ? 'Carretera' : 'Calle');
    else pon(0, 'Sin datos');

    const rebaja = m => { if (nivel === 2) { nivel = 1; motivo = m; } else motivo += '. ' + m; };
    const acceso = (modo === 'bici' ? t.bicycle : t.foot) || t.access;
    if (acceso === 'permissive') rebaja('El propietario deja pasar, pero puede cambiar');
    if (modo === 'bici' && t.bicycle === 'dismount') rebaja('Hay que bajarse de la bici');
    const pasoLibre = PERMITIDO.test((modo === 'bici' ? nodo.bicycle : nodo.foot) || nodo.access || '') || nodo.access === 'yes' || (modo === 'bici' ? nodo.bicycle : nodo.foot) === 'yes';
    if (BARRERA.test(nodo.barrier || '') && !pasoLibre) rebaja('Hay una puerta o barrera que podría estar cerrada');
    return { nivel, motivo };
  }

  // Metros fuera de la carretera por alguna ruta señalizada (GR, PR, vía verde...).
  const senalizados = (r, modo = 'pie') => r.trechos.reduce((a, t) => a + (t.tipo !== 'tranquila' && t.tipo !== 'trafico' && t.etiquetas && enRuta(t.etiquetas, modo) ? t.metros : 0), 0);

  const vado = t => /^(yes|stepping_stones)$/.test(t.ford || '') && t.ford;

  // Método MIDE, el de las guías de montaña: 5 km/h por pista o carretera, 4 por sendero y 3 si es difícil;
  // 400 m de subida o 600 de bajada por hora. Cuenta el mayor de los dos tiempos más la mitad del menor.
  function tiempoAPie(trechos, subida, coordenadas) {
    const llano = trechos.reduce((h, t) => h + t.metros / 1000 / t.ritmo, 0);
    const altura = i => coordenadas[i][2] || 0;
    const bajada = Math.max(0, subida - (altura(coordenadas.length - 1) - altura(0)));
    const desnivel = subida / 400 + bajada / 600;
    return Math.round((Math.max(llano, desnivel) + Math.min(llano, desnivel) / 2) * 3600);
  }
  const ritmo = t => /^(demanding|alpine|difficult)/.test(t.sac_scale || '') ? 3 : /^(path|steps|bridleway)$/.test(t.highway || '') ? 4 : 5;

  // Cada fila de "messages" describe el tramo que TERMINA en su coordenada.
  function interpretar(geojson, modo = 'pie') {
    const f = geojson.features[0];
    const p = f.properties;
    const coords = f.geometry.coordinates.map(c => [c[1], c[0]]);
    const [cab, ...filas] = p.messages;
    const col = n => cab.indexOf(n);
    const cLon = col('Longitude'), cLat = col('Latitude'), cDist = col('Distance'),
      cVia = col('WayTags'), cNodo = col('NodeTags'), cHora = col('Time');
    const clave = (lat, lon) => Math.round(lat * 1e6) + ',' + Math.round(lon * 1e6);

    const tramos = [];
    const metros = { camino: 0, calle: 0, tranquila: 0, trafico: 0 };
    let desde = 0, cortado = false, desmontar = 0, tunel = 0, km = 0, hora = 0;
    const trechos = [], partes = [], metrosConf = [0, 0, 0];
    filas.forEach((fila, n) => {
      const via = etiquetas(fila[cVia]), nodo = etiquetas(fila[cNodo]);
      const meta = (+fila[cLat]) + ',' + (+fila[cLon]);
      // A veces la primera fila es un trocito de menos de un metro que acaba donde empieza la ruta.
      if (+fila[cDist] < 2 && clave(...coords[desde]) === meta && n < filas.length - 1) return;
      let hasta = desde + 1;
      while (hasta < coords.length && clave(...coords[hasta]) !== meta) hasta++;
      if (n === filas.length - 1) hasta = coords.length - 1;
      if (hasta >= coords.length) throw new Error('La ruta recibida no se puede interpretar');
      const tp = tipo(via);
      metros[tp] += +fila[cDist];
      if (modo === 'bici' && via.bicycle === 'dismount') desmontar += +fila[cDist];
      if (via.tunnel === 'yes') tunel += +fila[cDist];
      if (prohibido(via, modo) || prohibido(nodo, modo)) cortado = true;
      const puntos = coords.slice(desde, hasta + 1);
      const ultimo = tramos[tramos.length - 1];
      if (ultimo && ultimo.tipo === tp) ultimo.puntos.push(...puntos.slice(1));
      else tramos.push({ tipo: tp, puntos });
      // Una puerta solo afecta al último trocito, no a todo el tramo que llega hasta ella.
      trechos.push({
        puntos: puntos.slice(), inicio: km, metros: +fila[cDist], tipo: tp, via: via.highway || '', ritmo: ritmo(via),
        seg: cHora < 0 ? 0 : Math.max(0, +fila[cHora] - hora), etiquetas: via,
        salva: (!!via.bridge && via.bridge !== 'no') || (!!via.tunnel && via.tunnel !== 'no'),
        vado: vado(via) || '', vadoFin: vado(nodo) || '',
        sac: via.sac_scale || '', mtb: via['mtb:scale'] || '', pista: via.tracktype || ''
      });
      if (cHora >= 0) hora = +fila[cHora];
      const total = +fila[cDist], sinPuerta = confianza(via, {}, modo), conPuerta = confianza(via, nodo, modo);
      const cola = conPuerta.motivo !== sinPuerta.motivo && puntos.length > 2 ? Math.min(total, metrosEntre(...puntos.slice(-2))) : 0;
      const trozos = cola ? [[sinPuerta, puntos.slice(0, -1), total - cola], [conPuerta, puntos.slice(-2), cola]] : [[conPuerta, puntos, total]];
      for (const [conf, pts, m] of trozos) {
        metrosConf[conf.nivel] += m;
        const previa = partes[partes.length - 1];
        if (previa && previa.nivel === conf.nivel && previa.tipo === tp && previa.motivo === conf.motivo) {
          previa.puntos.push(...pts.slice(1));
          previa.metros += m;
        } else partes.push({ ...conf, tipo: tp, puntos: pts.slice(), metros: m, inicio: km });
        km += m;
      }
      desde = hasta;
    });

    return {
      alturas: f.geometry.coordinates.map(c => c[2]),
      coords, tramos, metros, trechos, partes, confianza: metrosConf, prohibida: cortado, desmontar, tunel,
      distancia: +p['track-length'],
      subida: +p['filtered ascend'],
      segundos: modo === 'pie' ? tiempoAPie(trechos, +p['filtered ascend'], f.geometry.coordinates) : +p['total-time'],
      carretera: metros.tranquila + metros.trafico
    };
  }

  // Lo que se baja en total: lo que se sube menos la diferencia de altura entre el final y el principio.
  function bajada(r) {
    const a = r.alturas.find(h => h != null), b = r.alturas.findLast(h => h != null);
    return a == null ? 0 : Math.max(0, r.subida - (b - a));
  }

  // Junta partes seguidas del mismo nivel, con sus motivos de más a menos largo.
  function porRevisar(ruta, nivel) {
    const grupos = [];
    let previo = -1;
    ruta.partes.forEach((p, i) => {
      if (p.nivel !== nivel) return;
      let g = grupos[grupos.length - 1];
      if (!g || previo !== i - 1) grupos.push(g = { inicio: p.inicio, metros: 0, puntos: [], motivos: new Map() });
      g.metros += p.metros;
      g.puntos.push(...p.puntos);
      g.motivos.set(p.motivo, (g.motivos.get(p.motivo) || 0) + p.metros);
      previo = i;
    });
    return grupos.map(g => ({ ...g, motivos: [...g.motivos].sort((a, b) => b[1] - a[1]).map(x => x[0]) }));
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

  // De mejor a peor: carretera tranquila, camino dudoso y carretera con tráfico.
  const metrosDudosos = r => r.partes.reduce((a, p) => a + (p.nivel === 0 && (p.tipo === 'camino' || p.tipo === 'calle') ? p.metros : 0), 0);
  const peso = r => r.metros.tranquila + 1.5 * metrosDudosos(r) + 2 * r.metros.trafico;

  function parecidas(a, b) {
    const comun = Math.min(compartido(a, b), compartido(b, a));
    const margen = Math.max(400, a.distancia * 0.03);
    const pocaDiferencia = Math.abs(peso(a) - peso(b)) < margen && Math.abs(a.carretera - b.carretera) < margen;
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
    const fuera = !dentro.includes(mejor) && sin.carretera - mejor.carretera > 400 && !parecidas(mejor, sin) ? mejor : null;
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

  // marcas: [{ p: [lat, lon], nombre }]
  function gpx(ruta, titulo, marcas = [], modo = 'pie') {
    const x = s => String(s).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]);
    const pt = (tag, p, dentro) => `<${tag} lat="${p[0].toFixed(6)}" lon="${p[1].toFixed(6)}">${dentro}</${tag}>`;
    return '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Mapa de camins" xmlns="http://www.topografix.com/GPX/1/1">\n'
      + `<metadata><name>${x(titulo)}</name><copyright author="OpenStreetMap contributors"><license>https://www.openstreetmap.org/copyright</license></copyright></metadata>\n`
      + marcas.map(m => pt('wpt', m.p, `<name>${x(m.nombre)}</name>`)).join('\n')
      + `\n<trk><name>${x(titulo)}</name><type>${modo === 'bici' ? 'cycling' : 'hiking'}</type><trkseg>\n`
      + ruta.coords.map((p, i) => pt('trkpt', p, ruta.alturas[i] == null ? '' : `<ele>${ruta.alturas[i]}</ele>`)).join('\n')
      + '\n</trkseg></trk></gpx>\n';
  }

  function explicarError(texto) {
    const t = (texto || '').toLowerCase();
    if (/position not mapped/.test(t))
      return { tipo: 'sin-camino', texto: 'Alguno de los puntos no tiene cerca ningún camino por el que se pueda pasar. Muévelo hacia un camino o una calle.' };
    if (/island|no track found/.test(t))
      return { tipo: 'sin-ruta', texto: 'No hay ninguna ruta posible entre los puntos sin pasar por tramos prohibidos, privados o demasiado difíciles, o falta algún camino en el mapa. Prueba a mover un punto.' };
    if (/profile/.test(t))
      return { tipo: 'perfil', texto: 'El servicio de rutas no ha podido calcularla. Espera un momento y vuelve a probar.' };
    if (/watchdog|timeout|killed/.test(t))
      return { tipo: 'ocupado', texto: 'El servicio de rutas está ocupado o la ruta es demasiado larga. Espera un momento y vuelve a probar.' };
    return { tipo: 'otro', texto: 'El servicio de rutas no ha podido calcularla. Espera un momento y vuelve a probar.' };
  }

  return { etiquetas, senalizados, tipo, prohibido, dudoso, confianza, porRevisar, compartido, parecidas, peso, elegir, interpretar, bajada, metrosEntre, distanciaTexto, tiempoTexto, gpx, explicarError };
})();
if (typeof module !== 'undefined') module.exports = Ruta;
