// Fuentes y refugios: se ven en el mapa y, con una ruta hecha, dice cuáles quedan en el camino.
function Fuentes({ mapa, actual, usos, alCargar }) {
  const $ = id => document.getElementById(id), S = Servicios, dist = Ruta.distanciaTexto;
  const MAXIMO = 250; // puntos a la vez en el mapa
  const GOTA = '<path d="M12 3s6.5 7 6.5 11.5a6.5 6.5 0 0 1-13 0C5.5 10 12 3 12 3Z"/>', CASA = '<path d="M3 12 12 4l9 8M6 10v10h12V10"/>', TECHO = '<path d="M3 11 12 5l9 6M6 10v10M18 10v10"/>';
  const DIBUJO = [GOTA, GOTA, GOTA + '<path d="M4 4l16 16"/>', CASA + '<path d="M10 20v-6h4v6"/>', CASA, TECHO];
  const nuevo = (tag, props = {}, ...hijos) => { const e = Object.assign(document.createElement(tag), props); e.append(...hijos); return e; };
  const icono = p => L.divIcon({ className: `pt sv sv-${p[0]}`, html: `<span><svg viewBox="0 0 24 24" aria-hidden="true">${DIBUJO[p[0]]}</svg></span>`, iconSize: [32, 32] });
  let datos = null, cargando = null, visibles = false, apartado = false, ruta = null;
  const capa = L.layerGroup().addTo(mapa), puestas = new Map();

  const cargar = () => cargando ??= fetch('fuentes/puntos.json', { signal: AbortSignal.timeout(30000) }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(d => { datos = d; }).catch(e => { cargando = null; throw e; });
  // Lo que hay junto a una ruta; se guarda en ella.
  const deRuta = async r => { await cargar(); return r.servicios ??= S.enRuta(datos.puntos, r); };

  // ---------- En el mapa ----------
  function aviso(t) { $('aviso-fuentes').textContent = t; $('aviso-fuentes').hidden = !t; }
  function pintarMapa() {
    const ver = new Set(ruta && ruta.servicios ? [...ruta.servicios.agua, ...ruta.servicios.refugios].map(x => x.punto) : []);
    if (visibles && datos) {
      const lim = mapa.getBounds().pad(0.05), dentro = datos.puntos.filter(p => lim.contains([p[1], p[2]])), refugios = dentro.filter(p => p[0] === 3 || p[0] === 4);
      const caben = dentro.length <= MAXIMO, algunos = refugios.length && refugios.length <= MAXIMO;
      for (const p of caben ? dentro : algunos ? refugios : []) ver.add(p);
      aviso(!dentro.length ? 'No constan fuentes ni refugios en esta zona.' : caben ? '' : algunos ? 'Acerca el mapa para ver también las fuentes y los cobijos.' : 'Acerca el mapa para ver las fuentes y los refugios.');
    }
    for (const [p, m] of puestas) if (!ver.has(p)) { m.remove(); puestas.delete(p); }
    for (const p of ver) if (!puestas.has(p))
      puestas.set(p, L.marker([p[1], p[2]], { title: S.nombre(p), alt: `${S.nombre(p)}. ${S.CLASES[p[0]].detalle}`, zIndexOffset: -1000, icon: icono(p) }).on('click', () => abrir(p)).addTo(capa));
  }
  async function mostrar(si) {
    visibles = si;
    $('fuentes').setAttribute('aria-pressed', String(si));
    $('fuentes').textContent = si ? 'Ocultar fuentes y refugios' : 'Ver fuentes y refugios';
    aviso(si && !datos ? 'Cargando las fuentes…' : '');
    if (!si) return pintarMapa();
    try { await cargar(); pintarMapa(); }
    catch { if (visibles) { await mostrar(false); aviso('No he podido cargar las fuentes. Vuelve a probar.'); setTimeout(() => { if (!visibles) aviso(''); }, 5000); } }
  }
  $('fuentes').addEventListener('click', () => mostrar(!visibles));
  mapa.on('moveend', () => { if (visibles && !apartado) pintarMapa(); });

  // ---------- Un punto ----------
  function ficha(p) {
    const d = S.datosDe(p), caja = nuevo('div', { className: 'pt-ficha' }, nuevo('strong', { textContent: S.nombre(p) }), ...S.notas(p).map(t => nuevo('p', { textContent: t + '.' })));
    if (d.abre) caja.append(nuevo('p', { textContent: 'Horario apuntado: ' + d.abre }));
    if (d.tel) caja.append(nuevo('p', {}, 'Teléfono: ', ...d.tel.split(';').flatMap((t, i) => [i ? ', ' : '', nuevo('a', { href: 'tel:' + t.replace(/[^+\d]/g, ''), textContent: t.trim() })])));
    if (/^https?:\/\//.test(d.web || '')) caja.append(nuevo('p', {}, nuevo('a', { href: d.web, target: '_blank', rel: 'noopener', textContent: 'Página del refugio' })));
    return caja;
  }
  function abrir(p) {
    const caja = ficha(p), usar = nuevo('div', { className: 'pt-usar' });
    for (const [texto, accion] of usos()) usar.append(nuevo('button', { type: 'button', textContent: texto, onclick: () => { mapa.closePopup(); accion(p[1], p[2], S.nombre(p)); } }));
    caja.append(usar);
    L.popup({ maxWidth: 270, minWidth: 200, autoPanPaddingTopLeft: [12, 12], autoPanPaddingBottomRight: [60, 12] }).setLatLng([p[1], p[2]]).setContent(caja).openOn(mapa);
  }

  // ---------- En el camino ----------
  const enKm = m => 'Km ' + (m / 1000).toFixed(1).replace('.', ',');
  const texto = t => nuevo('p', { className: 'nota', textContent: t });
  const lista = l => nuevo('ul', { className: 'revisar' }, ...l.map(x => {
    const q = x.pasos[0], otra = x.pasos.slice(1).map(y => enKm(y.km).toLowerCase());
    const donde = q.metros < 30 ? 'Al lado de la ruta' : `A ${dist(q.metros)} de la ruta`;
    return nuevo('li', {}, nuevo('button', { type: 'button', onclick: () => { mapa.setView([x.punto[1], x.punto[2]], 16, { animate: false }); abrir(x.punto); } },
      nuevo('strong', { textContent: `${enKm(q.km)} · ${S.nombre(x.punto)}` }),
      nuevo('small', { textContent: `${S.notas(x.punto).join('. ')}. ${donde}${otra.length ? ', y otra vez en el ' + otra.join(' y el ') : ''}.${x.mas ? ` Hay ${x.mas} más cerca.` : ''}` })));
  }));
  const cuantos = (n, uno, varios) => n ? n + ' ' + (n === 1 ? uno : varios) : '';
  function pintar() {
    const r = actual();
    if (!r) return;
    if (ruta !== r) { ruta = r; pintarMapa(); }
    if (!r.servicios) {
      $('sv-resumen').textContent = '';
      $('sv-lista').replaceChildren(texto('Buscando fuentes y refugios…'));
      deRuta(r).then(() => { if (actual() === r) alCargar(); }).catch(() => {
        if (actual() === r) $('sv-lista').replaceChildren(texto('No he podido cargar las fuentes y los refugios. No des por hecho que no hay.'), nuevo('button', { type: 'button', className: 'ancho', textContent: 'Volver a probar', onclick: pintar }));
      });
      return;
    }
    pintarMapa();
    const { agua, refugios, seco } = r.servicios;
    $('sv-resumen').textContent = [cuantos(agua.length, 'punto de agua', 'puntos de agua'), cuantos(refugios.length, 'refugio o cobijo', 'refugios o cobijos')].filter(Boolean).join(' y ') || 'No consta ninguno';
    $('sv-lista').replaceChildren(nuevo('h3', { textContent: 'Agua' }),
      texto(seco.total ? 'No consta agua potable en toda la ruta. Llévala de casa.' : `El tramo más largo sin agua potable que conste es de ${dist(seco.hasta - seco.desde)}: del ${enKm(seco.desde).toLowerCase()} al ${enKm(seco.hasta).toLowerCase()}.`),
      ...(agua.length ? [lista(agua)] : []), nuevo('h3', { textContent: 'Refugios y cobijos' }),
      ...(refugios.length ? [lista(refugios)] : [texto(`No consta ninguno a menos de ${dist(S.CERCA.refugio)}.`)]),
      texto(`Busco agua a menos de ${dist(S.CERCA.agua)} de la ruta y refugios a menos de ${dist(S.CERCA.refugio)}, en línea recta. Los datos son de OpenStreetMap${datos && datos.fecha ? ' (' + datos.fecha.split('-').reverse().map(Number).join('/') + ')' : ''}: puede faltar alguno, y una fuente puede estar seca o cortada.`));
  }

  return {
    pintar, deRuta, icono, ficha,
    avisos: () => { const r = actual(); return r && r.servicios && r.servicios.seco.total && r.distancia >= 5000 ? ['No consta agua potable en toda la ruta. Llévala de casa.'] : []; },
    olvidar() { ruta = null; pintarMapa(); },
    ocultar(si) { apartado = si; if (si) { capa.remove(); aviso(''); } else { capa.addTo(mapa); pintarMapa(); } }
  };
}
