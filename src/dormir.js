// Dónde dormir (dormir/sitios.json) y, en las rutas de más de un día, en cuántos días hacerlas y por qué zona parar.
function Dormir({ mapa, actual, modo, tiempo, situar, alCargar }) {
  const $ = id => document.getElementById(id), dist = Ruta.distanciaTexto;
  const nuevo = (tag, props = {}, ...hijos) => { const e = Object.assign(document.createElement(tag), props); e.append(...hijos); return e; };
  let datos = null, cargando = null, dibujada = null, mal = false;
  const capa = L.layerGroup().addTo(mapa);
  const cargar = () => cargando ??= fetch('dormir/sitios.json', { signal: AbortSignal.timeout(30000) }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(d => datos = d).catch(e => { cargando = null; throw e; });

  // ---------- Casilla "Dónde dormir" ----------
  const CAMA = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6v13M3 15h18v4M21 15v-2a3 3 0 0 0-3-3h-7v5"/><circle cx="7" cy="11.5" r="1.8"/></svg>';
  const capaCamas = L.layerGroup().addTo(mapa), cercanas = new WeakMap();
  let camasTodas = null, pidiendo = null, pedido = { rutas: [] }, vez = 0;
  const cargarCamas = () => pidiendo ??= fetch('dormir/camas.json', { signal: AbortSignal.timeout(30000) }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(d => camasTodas = d.camas).catch(e => { pidiendo = null; throw e; });
  const decir = t => { $('aviso-camas').textContent = t; $('aviso-camas').hidden = !t; };
  // rutas: de qué rutas (una, o las etapas de un viaje). conRefugios: los que ya salen con el agua no se repiten.
  async function mostrarCamas(rutas, m, conRefugios) {
    const yo = ++vez;
    pedido = { rutas, m, conRefugios };
    if (!rutas.length) { capaCamas.clearLayers(); return decir(''); }
    if (!camasTodas) {
      decir('Cargando los alojamientos…');
      try { await cargarCamas(); } catch { if (yo === vez) decir('No he podido cargar los alojamientos. Desmarca y marca la casilla para volver a probar.'); return; }
      if (yo !== vez) return;
    }
    const cerca = new Map();
    for (const r of rutas) {
      if (!cercanas.has(r)) cercanas.set(r, Viaje.camasCerca(camasTodas, r.coords, m));
      for (const x of cercanas.get(r)) if (!cerca.has(x.cama) || x.metros < cerca.get(x.cama)) cerca.set(x.cama, x.metros);
    }
    const refugios = conRefugios ? rutas.flatMap(r => r.servicios ? r.servicios.refugios.map(x => x.punto) : []) : [];
    const lista = [...cerca].filter(([c]) => c[0] > 1 || !refugios.some(p => Ruta.metrosEntre([p[1], p[2]], [c[2], c[3]]) < 150)).sort((a, b) => a[1] - b[1]);
    capaCamas.clearLayers();
    // De lejos se taparían: se enseñan los que caben, y se dice que hay más.
    const vista = mapa.getBounds().pad(0.3), puestas = [], sinPoner = [];
    for (const [c, metros] of lista) {
      const q = mapa.latLngToLayerPoint([c[2], c[3]]);
      if (mapa.getZoom() < 17 && puestas.some(w => Math.abs(w.x - q.x) < 26 && Math.abs(w.y - q.y) < 26)) { if (vista.contains([c[2], c[3]])) sinPoner.push(c); continue; }
      puestas.push(q);
      L.marker([c[2], c[3]], { title: c[1] || 'Refugio sin nombre', alt: `${c[1] || 'Refugio sin nombre'}. ${Viaje.CLASES[c[0]]}`, zIndexOffset: -800, icon: L.divIcon({ className: 'pt cama', html: `<span>${CAMA}</span>`, iconSize: [32, 32] }) })
        .bindPopup(() => fichaCama(c, metros), { maxWidth: 250, autoPanPaddingTopLeft: [12, 12], autoPanPaddingBottomRight: [60, 12] }).addTo(capaCamas);
    }
    decir(!lista.length ? `No consta ningún alojamiento a menos de ${dist(Viaje.JUNTO[m])} de la ruta.` : sinPoner.length ? 'Hay más alojamientos: acerca el mapa para verlos.' : '');
  }
  function fichaCama([clase, nombre, , , d = {}], metros) {
    const caja = nuevo('div', { className: 'pt-ficha' }, nuevo('strong', { textContent: nombre || 'Refugio sin nombre' }), nuevo('p', { textContent: `${Viaje.CLASES[clase]}. ${metros < 30 ? 'Al lado de la ruta' : `A ${dist(metros)} de la ruta, en línea recta`}.` }));
    if (d.tel) caja.append(nuevo('p', {}, 'Teléfono: ', nuevo('a', { href: 'tel:' + d.tel.split(/[;,]/)[0].replace(/[^+\d]/g, ''), textContent: d.tel.split(/[;,]/)[0].trim() })));
    if (d.web) caja.append(nuevo('p', {}, nuevo('a', { href: d.web, target: '_blank', rel: 'noopener', textContent: 'Página del alojamiento' })));
    if (!d.tel && !d.web) caja.append(nuevo('p', { textContent: 'No constan teléfono ni página.' }));
    caja.append(nuevo('p', { className: 'nota', textContent: 'Llama antes: puede estar cerrado o lleno.' }));
    return caja;
  }
  mapa.on('zoomend', () => { if (pedido.rutas.length) mostrarCamas(pedido.rutas, pedido.m, pedido.conRefugios); });

  // Los alojamientos que constan en un sitio, con teléfono y página si los hay.
  function camas(s) {
    if (!s[4]) return nuevo('p', { className: 'nota', textContent: 'No consta ningún alojamiento. Busca dónde dormir antes de salir.' });
    const li = s[5].map(([clase, nombre, , , d = {}]) => nuevo('li', {}, nuevo('span', { textContent: `${nombre || 'Sin nombre'} · ${Viaje.CLASES[clase].toLowerCase()}` }),
      ...(d.tel ? [' ', nuevo('a', { href: 'tel:' + d.tel.split(/[;,]/)[0].replace(/[^+\d]/g, ''), textContent: 'Llamar' })] : []),
      ...(d.web ? [' ', nuevo('a', { href: d.web, target: '_blank', rel: 'noopener', textContent: 'Página' })] : [])));
    if (s[4] > s[5].length) li.push(nuevo('li', { textContent: s[4] - s[5].length === 1 ? 'Y otro más.' : `Y ${s[4] - s[5].length} más.` }));
    return nuevo('ul', { className: 'camas' }, ...li);
  }
  const cuantas = s => s[4] ? s[4] === 1 ? '1 alojamiento' : s[4] + ' alojamientos' : 'no consta alojamiento';

  const etapas = r => !r || Viaje.diasPara(r.segundos) < 2 || !datos ? null : r.reparto === undefined ? r.reparto = Viaje.partir({ ruta: r, sitios: datos.sitios, modo: modo(), tiempo: tiempo(r) }) : r.reparto;
  const lugar = (e, r) => e.sitio ? e.sitio[2] : `el km ${Math.round(e.km / 1000)}`;

  function pintar() {
    const r = actual(), larga = !!r && Viaje.diasPara(r.segundos) > 1, l = etapas(r);
    $('etapas').hidden = !l;
    if (larga && !datos && !mal) cargar().then(() => { if (actual() === r) alCargar(); }).catch(() => { mal = true; });
    if (dibujada === r && r) return;
    capa.clearLayers();
    dibujada = l ? r : null;
    if (!l) return;
    const n = l.length, cortes = l.slice(0, -1);
    $('et-titulo').replaceChildren(`Mejor en ${n} días`, nuevo('small', { textContent: 'Parando por ' + cortes.map(e => lugar(e, r)).join(cortes.length > 2 ? ', ' : ' y ') }));
    $('et-lista').replaceChildren(...l.map((e, i) => {
      const li = nuevo('li', {}, nuevo('strong', { textContent: e.sitio ? `Día ${e.dia}: hasta la zona de ${e.sitio[2]}` : i === n - 1 ? `Día ${e.dia}: hasta el final` : `Día ${e.dia}: hasta el km ${Math.round(e.km / 1000)}, más o menos` }),
        nuevo('small', { textContent: `Unas ${Ruta.tiempoTexto(e.segundos)} · ${dist(e.metros)}` }));
      if (i === n - 1) return li;
      const ver = nuevo('button', { type: 'button', className: 'texto', textContent: 'Ver la zona', onclick: () => mapa.fitBounds(L.latLngBounds(situar(r).trozo(e.desde, e.hasta)), { padding: [40, 40], maxZoom: 14 }) });
      li.append(nuevo('p', { className: 'nota', textContent: `Buen sitio para parar entre el km ${Math.round(e.desde / 1000)} y el ${Math.round(e.hasta / 1000)}.${e.lejos >= 300 ? ` ${e.sitio[2]} queda a ${dist(e.lejos)} de la ruta.` : ''}${e.opciones.length ? ' También: ' + e.opciones.map(s => s[2]).join(', ') + '.' : ''}` }));
      li.append(e.sitio ? nuevo('details', {}, nuevo('summary', { textContent: `Dormir en ${e.sitio[2]} (${cuantas(e.sitio)})` }), camas(e.sitio)) : nuevo('p', { className: 'nota', textContent: 'No consta ningún pueblo ni alojamiento cerca. Lleva con qué dormir o cambia la ruta.' }), ver);
      return li;
    }));
    for (const e of cortes) {
      const s = situar(r);
      L.polyline(s.trozo(e.desde, e.hasta), { color: '#ffc400', weight: 22, opacity: 0.45, interactive: false, className: 'fin-dia' }).addTo(capa).bringToBack();
      L.marker(s.punto(e.km), { interactive: false, keyboard: false, icon: L.divIcon({ className: 'fin-dia rotulo-dia', iconSize: [0, 0], html: nuevo('span', { textContent: `Fin día ${e.dia}${e.sitio ? ' · ' + e.sitio[2] : ''}` }).outerHTML }) }).addTo(capa);
    }
  }

  return {
    cargar, mostrarCamas, camas, cuantas, pintar, etapas,
    olvidar() { mostrarCamas([]); dibujada = null; capa.clearLayers(); $('etapas').hidden = true; },
    ocultar(si) { for (const c of [capa, capaCamas]) if (si) c.remove(); else c.addTo(mapa); if (si) decir(''); }
  };
}
