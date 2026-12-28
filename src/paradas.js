// Paradas de bus y tren: se ven en el mapa, sirven para empezar o acabar y dicen cómo llegar y volver ese día.
function Paradas({ mapa, puntoDe, poner, salida, actual, alCargar }) {
  const $ = id => document.getElementById(id), T = Transporte, dist = Ruta.distanciaTexto;
  const MAXIMO = 250; // paradas a la vez en el mapa
  const BUS = '<rect x="5" y="4" width="14" height="13" rx="2.5"/><path d="M5 11h14M8 17v2.5M16 17v2.5"/>', TREN = '<rect x="6" y="3" width="12" height="14" rx="4"/><path d="M6 10h12M9 17l-2.5 4M15 17l2.5 4"/>';
  let datos = null, cargando = null, visibles = false, vez = 0;
  const celdas = {}, pidiendo = {}, capa = L.layerGroup(), puestas = new Map();
  const nuevo = (tag, props = {}, ...hijos) => { const e = Object.assign(document.createElement(tag), props); e.append(...hijos); return e; };

  const traer = async nombre => { const r = await fetch('transporte/' + nombre, { signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error(r.status); return r.json(); };
  const cargar = () => cargando ??= traer('paradas.json').then(d => { datos = d; alCargar(); }).catch(e => { cargando = null; throw e; });
  // La versión en la dirección evita mezclar horarios nuevos con zonas viejas guardadas por el navegador.
  const celda = k => pidiendo[k] ??= traer(`h/${k}.json?v=${datos.version}`).then(c => { celdas[k] = c; }).catch(e => { delete pidiendo[k]; throw e; });
  const zonas = lista => Promise.all([...new Set(lista.map(({ i }) => T.celdaDe(datos.paradas[i][2], datos.paradas[i][3])))].map(celda));

  const fechaDe = d => [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(x => String(x).padStart(2, '0')).join('-');
  const minDe = d => d.getHours() * 60 + d.getMinutes();
  const FUENTE = { bus: 'autobuses interurbanos (Generalitat)', renfe: 'Rodalies y Regionales (Renfe)', fgc: 'FGC' };
  const corta = f => f.split('-').reverse().map(Number).join('/');
  const diaTexto = d => d.toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' });

  // ---------- En el mapa ----------
  function pintarMapa() {
    if (!visibles || !datos) return;
    const lim = mapa.getBounds().pad(0.05), dentro = [];
    datos.paradas.forEach((s, i) => { if (lim.contains([s[2], s[3]])) dentro.push(i); });
    const trenes = dentro.filter(i => datos.paradas[i][4]), caben = dentro.length <= MAXIMO, ver = new Set(caben ? dentro : trenes.length <= MAXIMO ? trenes : []);
    for (const [i, m] of puestas) if (!ver.has(i)) { m.remove(); puestas.delete(i); }
    for (const i of ver) if (!puestas.has(i)) {
      const s = datos.paradas[i], m = L.marker([s[2], s[3]], { title: T.nombre(datos, i), alt: (s[4] ? 'Estación ' : 'Parada ') + T.nombre(datos, i), zIndexOffset: -2000, icon: L.divIcon({ className: 'pt' + (s[4] ? ' pt-tren' : ''), html: `<span><svg viewBox="0 0 24 24" aria-hidden="true">${s[4] ? TREN : BUS}</svg></span>`, iconSize: [32, 32] }) });
      m.on('click', () => abrir(i));
      puestas.set(i, m.addTo(capa));
    }
    aviso(!dentro.length ? 'No constan paradas en esta zona.' : caben ? '' : trenes.length && trenes.length <= MAXIMO ? 'Acerca el mapa para ver también las paradas de bus.' : 'Acerca el mapa para ver las paradas.');
  }
  function aviso(t) { $('aviso-paradas').textContent = t; $('aviso-paradas').hidden = !t; }
  async function mostrar(si) {
    visibles = si;
    $('paradas').setAttribute('aria-pressed', String(si));
    $('paradas').textContent = si ? 'Ocultar paradas' : 'Ver paradas';
    if (!si) { capa.remove(); return aviso(''); }
    capa.addTo(mapa);
    aviso(datos ? '' : 'Cargando las paradas…');
    try { await cargar(); pintarMapa(); }
    catch { if (visibles) { await mostrar(false); aviso('No he podido cargar las paradas. Vuelve a probar.'); setTimeout(() => { if (!visibles) aviso(''); }, 5000); } }
  }
  $('paradas').addEventListener('click', () => mostrar(!visibles));
  mapa.on('moveend', pintarMapa);
  // En el móvil la ficha necesita el sitio de los botones del mapa.
  mapa.on('popupopen', () => document.body.classList.add('con-ficha')).on('popupclose', () => document.body.classList.remove('con-ficha'));

  // ---------- Una parada ----------
  const notasDe = lista => [...new Set(lista.flatMap(x => x.notas))].map(k => datos.notas[k]);
  function abrir(i) {
    const s = datos.paradas[i], d = salida() || new Date(), cuerpo = nuevo('div', { textContent: 'Cargando horarios…' }), usar = nuevo('div', { className: 'pt-usar' });
    const boton = (texto, id) => usar.append(nuevo('button', { type: 'button', textContent: texto, onclick: () => { mapa.closePopup(); poner(id, s[2], s[3], s[0]); } }));
    if (actual().circular) boton('Empezar y acabar aquí', 'A'); else { boton('Empezar aquí', 'A'); boton('Acabar aquí', 'B'); }
    const caja = nuevo('div', { className: 'pt-ficha' }, nuevo('strong', { textContent: T.nombre(datos, i) }), usar, cuerpo);
    const globo = L.popup({ maxWidth: 270, minWidth: 220, maxHeight: Math.max(170, Math.min(340, mapa.getSize().y - 110)), autoPanPaddingTopLeft: [12, 12], autoPanPaddingBottomRight: [60, 12] }).setLatLng([s[2], s[3]]).setContent(caja).openOn(mapa);
    const k = T.celdaDe(s[2], s[3]);
    celda(k).then(() => {
      const f = fechaDe(d), seg = actual().segundos, fin = new Date(+d + (seg || 0) * 1000);
      if (!T.cubre(datos, f, s[4])) return cuerpo.replaceChildren(nuevo('p', { textContent: `No tengo horarios del ${diaTexto(d)}.` }));
      const p = T.pasos(datos, celdas[k], i, T.numeroDia(datos, f)), sube = p.filter(x => x.sube), baja = p.filter(x => x.baja);
      const lista = (l, otro) => nuevo('ul', {}, ...l.map(x => nuevo('li', {}, nuevo('b', { textContent: T.hora(x.min) }), ` ${T.linea(datos, x.linea)} ${otro(x)}${T.reserva(datos, x) ? ' (con reserva)' : ''}`)));
      // Si la parada está junto a la llegada importa la hora de acabar; si no, la de salir.
      const b = puntoDe('B'), h = seg && b && Ruta.metrosEntre(b, [s[2], s[3]]) <= T.CERCA && fechaDe(fin) === f ? minDe(fin) : salida() ? minDe(d) : 0;
      const antes = sube.filter(x => x.min < h), despues = sube.filter(x => x.min >= h);
      const notas = notasDe(p);
      cuerpo.replaceChildren(
        nuevo('p', { textContent: `${diaTexto(d).replace(/^./, c => c.toUpperCase())}:` }),
        ...(antes.length ? [nuevo('details', {}, nuevo('summary', { textContent: `Salen antes de las ${T.hora(h)}` }), lista(antes, x => 'a ' + T.nombre(datos, x.destino)))] : []),
        nuevo('p', { textContent: antes.length ? (despues.length ? `Salen desde las ${T.hora(h)}` : `No consta ninguna salida después de las ${T.hora(h)}.`) : sube.length ? 'Salen de aquí' : 'No consta ninguna salida ese día.', className: 'pt-titulo' }), lista(despues, x => 'a ' + T.nombre(datos, x.destino)),
        ...(baja.length ? [nuevo('details', {}, nuevo('summary', { textContent: 'Llegan aquí' }), lista(baja, x => 'desde ' + T.nombre(datos, x.origen)))] : []),
        ...(notas.length ? [nuevo('details', {}, nuevo('summary', { textContent: 'Avisos de los horarios' }), nuevo('ul', {}, ...notas.map(t => nuevo('li', { textContent: t }))))] : []));
    }).catch(() => { cuerpo.textContent = 'No he podido cargar los horarios. Cierra y vuelve a tocar la parada.'; }).finally(() => { if (globo.isOpen()) globo.update(); });
  }

  // ---------- Llegar y volver ----------
  function ver(i) {
    if (!visibles) mostrar(true);
    mapa.setView([datos.paradas[i][2], datos.paradas[i][3]], 16, { animate: false });
    abrir(i);
  }
  const fila = (titulo, detalle, i) => nuevo('li', {}, nuevo('button', { type: 'button', onclick: () => ver(i) }, nuevo('strong', { textContent: titulo }), nuevo('small', { textContent: detalle })));
  const aPie = x => x.metros < 50 ? 'al lado' : 'a ' + dist(x.metros);
  const extra = x => (datos.lineas[x.linea][2] === 3 ? ' Puede parar fuera de la estación: míralo en los carteles.' : '') + (T.reserva(datos, x) ? ' Hay que reservar o tiene alguna parada con reserva: mira el aviso de la parada.' : x.notas.length ? ' Tiene avisos: míralos en la parada.' : '');
  const lugar = x => (datos.paradas[x.parada][4] ? 'Estación ' : 'Parada ') + datos.paradas[x.parada][0];
  const sale = x => fila(`${T.hora(x.min)} · ${T.linea(datos, x.linea)} a ${T.nombre(datos, x.destino)}`, `${lugar(x)}, ${aPie(x)}.${extra(x)}`, x.parada);
  const llega = x => fila(`${T.hora(x.min)} · ${T.linea(datos, x.linea)} desde ${T.nombre(datos, x.origen)}`, `${lugar(x)}, ${aPie(x)}.${extra(x)}`, x.parada);
  const texto = t => nuevo('p', { className: 'nota', textContent: t });
  const titulo = t => nuevo('h3', { textContent: t });
  // Si hay trenes y autobuses, unos cuantos de cada: en una ciudad los autobuses taparían los trenes.
  function mezcla(lista, cuantos) {
    const tren = lista.filter(x => datos.paradas[x.parada][4]), bus = lista.filter(x => !datos.paradas[x.parada][4]);
    if (!tren.length || !bus.length) return new Set(lista.slice(0, cuantos + 1));
    return new Set([...tren.slice(0, cuantos), ...bus.slice(0, cuantos)]);
  }
  const algunos = (lista, cuantos) => { const m = mezcla(lista, cuantos); return lista.filter(x => m.has(x)); };
  const ul = filas => nuevo('ul', { className: 'revisar' }, ...filas);

  // Si no hay nada a mano, las tres paradas más cercanas con servicio ese día (hasta 10 km).
  async function lejos(p, n, llegando) {
    const out = [], zonasVistas = new Set();
    for (const x of T.cerca(datos, p, 10000)) {
      const s = datos.paradas[x.i], k = T.celdaDe(s[2], s[3]);
      zonasVistas.add(k);
      if (zonasVistas.size > 9) break;
      await celda(k);
      const util = T.pasos(datos, celdas[k], x.i, n).filter(y => llegando ? y.baja : y.sube);
      if (util.length && !out.some(o => datos.paradas[o.i][0] === s[0])) out.push({ ...x, util });
      if (out.length === 3) break;
    }
    if (!out.length) return [texto('Tampoco consta ninguna parada con servicio ese día a menos de 10 km.')];
    return [texto('Las paradas más cercanas con servicio ese día, en línea recta:'), ul(out.map(o => fila(`${T.nombre(datos, o.i)} · a ${dist(o.metros)}`,
      `${llegando ? 'Llegan' : 'Salen'} ${o.util.length} ese día; ${llegando ? 'la primera' : 'la última'}, a las ${T.hora(o.util[llegando ? 0 : o.util.length - 1].min)}.`, o.i)))];
  }

  // Devuelve { bloques, avisos } para la ruta que se está mirando.
  async function calcular(r) {
    await cargar();
    const s = salida(), fin = new Date(+s + r.segundos * 1000), [fa, fb] = [fechaDe(s), fechaDe(fin)], [na, nb] = [fa, fb].map(f => T.numeroDia(datos, f));
    const faltan = datos.fuentes.filter((_, k) => !T.cubre(datos, fa, k) || !T.cubre(datos, fb, k));
    const sinDatos = faltan.map(f => texto(`No tengo los horarios de ${FUENTE[f.nombre]} de ese día: van del ${corta(f.desde)} al ${corta(f.hasta)}.`));
    if (faltan.length === datos.fuentes.length) return { bloques: sinDatos, avisos: [] };
    const A = T.cerca(datos, puntoDe('A')), B = r.circular ? A : T.cerca(datos, puntoDe('B'));
    await zonas([...A, ...B]);
    const ha = minDe(s), hb = minDe(fin), avisos = [], bloques = sinDatos;
    const { antes, despues } = T.llegadas(datos, celdas, A, na, ha);
    bloques.push(titulo(`Para llegar a la salida antes de las ${T.hora(ha)}`));
    if (antes.length) bloques.push(ul(algunos(antes, 2).map(llega)));
    else if (despues.length) bloques.push(texto('No consta ninguno en las tres horas anteriores. Los siguientes, por si puedes salir más tarde:'), ul(algunos(despues, 1).map(llega)));
    else bloques.push(texto(`No consta ninguna llegada útil ese día a menos de ${dist(T.CERCA)} de la salida, en línea recta.`), ...await lejos(puntoDe('A'), na, true));

    bloques.push(titulo(`Para volver ${r.circular ? 'al acabar' : 'desde la llegada'}, después de las ${T.hora(hb)}`));
    const v = T.salidas(datos, celdas, B, nb, hb);
    if (!r.circular && B.length && A.length && Ruta.metrosEntre(puntoDe('A'), puntoDe('B')) > 500) {
      const d = T.directos(datos, celdas, B, A, nb, hb);
      bloques.push(texto(d.length ? 'Sin transbordo hasta la salida:' : 'No consta ninguno sin transbordo hasta la salida a partir de esa hora.'));
      if (d.length) bloques.push(ul(d.slice(0, 3).map(x => fila(`${T.hora(x.sube.min)} · ${T.linea(datos, x.sube.linea)}, llega a las ${T.hora(x.baja.min)}`,
        `De ${datos.paradas[x.sube.parada][0]}, ${aPie(x.sube)}, a ${T.nombre(datos, x.baja.parada)}, ${aPie(x.baja)} de la salida.${extra(x.sube)}`, x.sube.parada))));
      if (d.length && v.despues.length) bloques.push(texto('Otros que salen:'));
    }
    if (v.despues.length) {
      bloques.push(ul(algunos(v.despues, 3).map(sale)));
      const u = v.despues[v.despues.length - 1];
      bloques.push(texto(v.despues.length === 1 ? 'Es el último del día: si lo pierdes, no consta otro.' : `El último del día sale a las ${T.hora(u.min)}: ${T.linea(datos, u.linea)} a ${T.nombre(datos, u.destino)}.`));
    } else if (v.antes.length) {
      const u = v.antes[v.antes.length - 1];
      bloques.push(texto(`No consta ninguno después de esa hora. El último sale a las ${T.hora(u.min)}.`), ul([sale(u)]));
      if (!faltan.length) avisos.push(`Llegarías tarde al último transporte: sale a las ${T.hora(u.min)} y acabarías hacia las ${T.hora(hb)}.`);
    } else bloques.push(texto(`No consta ninguna salida ese día a menos de ${dist(T.CERCA)} de la llegada.`), ...await lejos(puntoDe(r.circular ? 'A' : 'B'), nb, false));
    return { bloques, avisos };
  }

  // Se calcula al abrir el apartado, o siempre si las paradas ya están cargadas. "clave" evita repetirlo sin cambios.
  let hecha = null, avisosHechos = [];
  function pintar() {
    const r = actual(), s = salida(), a = puntoDe('A'), b = puntoDe('B');
    if (!r.segundos || !a || !(r.circular || b)) return;
    const clave = s && [r.circular, +s, r.segundos, a, r.circular ? '' : b].join();
    if (clave === hecha) return;
    const caja = $('pt-lista');
    if (!s) { hecha = clave; avisosHechos = []; return caja.replaceChildren(texto('Pon el día y la hora de salida.')); }
    if (!datos && !$('transporte').open) return;
    hecha = clave; avisosHechos = [];
    const mia = ++vez;
    caja.replaceChildren(texto('Mirando los horarios…'));
    calcular(r).then(({ bloques, avisos }) => {
      if (mia !== vez) return;
      const f = datos.fuentes.map(x => `${FUENTE[x.nombre]}, publicados el ${corta(x.publicado)}`).join('; ');
      const enlace = nuevo('a', { href: 'https://mou-te.gencat.cat', target: '_blank', rel: 'noopener', textContent: 'Mou-te' });
      const pie = nuevo('p', { className: 'nota' }, `Horarios oficiales de ${f}. No recogen retrasos ni cortes de última hora y puede faltar alguna línea: confírmalos antes de salir en `, enlace, '. Las distancias son en línea recta.');
      caja.replaceChildren(...bloques, pie);
      avisosHechos = avisos;
      if (avisos.length) alCargar();
    }).catch(() => {
      if (mia !== vez) return;
      hecha = null;
      caja.replaceChildren(texto('No he podido cargar los horarios.'), nuevo('button', { type: 'button', className: 'ancho', textContent: 'Volver a probar', onclick: pintar }));
    });
  }
  $('transporte').addEventListener('toggle', () => { if ($('transporte').open) pintar(); });

  return { pintar, avisos: () => avisosHechos, olvidar() { hecha = null; avisosHechos = []; vez++; }, ocultar(si) { if (visibles) { si ? capa.remove() : capa.addTo(mapa); if (si) aviso(''); else pintarMapa(); } } };
}
