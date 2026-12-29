// Dónde dormir (dormir/sitios.json) y, en las rutas de más de un día, en cuántos días hacerlas y por qué zona parar.
function Dormir({ mapa, actual, modo, tiempo, situar, alCargar }) {
  const $ = id => document.getElementById(id), dist = Ruta.distanciaTexto;
  const nuevo = (tag, props = {}, ...hijos) => { const e = Object.assign(document.createElement(tag), props); e.append(...hijos); return e; };
  let datos = null, cargando = null, dibujada = null, mal = false;
  const capa = L.layerGroup().addTo(mapa);
  const cargar = () => cargando ??= fetch('dormir/sitios.json', { signal: AbortSignal.timeout(30000) }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(d => datos = d).catch(e => { cargando = null; throw e; });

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
    cargar, camas, cuantas, pintar, etapas,
    olvidar() { dibujada = null; capa.clearLayers(); $('etapas').hidden = true; },
    ocultar(si) { if (si) capa.remove(); else capa.addTo(mapa); }
  };
}
