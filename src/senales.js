// Dice por qué ruta señalizada (GR, PR, vía verde...) va cada tramo: lista, nombres sobre el mapa y texto al seguirla.
function Senales({ mapa, actual, modo, mirar, alCargar }) {
  const $ = id => document.getElementById(id), S = Senderos, dist = Ruta.distanciaTexto;
  const nuevo = (tag, props = {}, ...hijos) => { const e = Object.assign(document.createElement(tag), props); e.append(...hijos); return e; };
  const pedidas = new Map(), capa = L.layerGroup().addTo(mapa);
  let indice = null, fecha = '', puesta = null;

  const pide = f => fetch('senderos/' + f, { signal: AbortSignal.timeout(30000) }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });
  function recordar(mapaDe, k, hacer) {
    if (!mapaDe.has(k)) { const p = hacer(); p.catch(() => mapaDe.delete(k)); mapaDe.set(k, p); }
    return mapaDe.get(k);
  }
  // Lo señalizado de una ruta; se guarda en ella. Si algo no se puede cargar falla entero: nunca se enseña a medias.
  async function deRuta(r, m = modo()) {
    if (r.senderos) return r.senderos;
    indice ??= pide('indice.json').catch(e => { indice = null; throw e; });
    const i = await indice, hay = new Set(i.zonas);
    fecha = i.fecha;
    const datos = await Promise.all(S.zonas(r.coords).filter(z => hay.has(z)).map(z => recordar(pedidas, z, () => pide(`z/${z}.json`))));
    return r.senderos ??= S.enRuta(datos, r, m);
  }

  // ---------- Nombres sobre el mapa ----------
  const CLASE = t => /^GR /.test(t.nombre) ? 'gr' : /^PR/.test(t.nombre) ? 'pr' : t.tipo === 'verde' ? 'verde' : '';
  function rotulos(r, donde) {
    const sitios = Perfil.situar(r.coords, r.distancia), puestos = [];
    for (const t of r.senderos.tramos.slice().sort((a, b) => b.metros - a.metros)) {
      if (t.metros < 400 || puestos.length >= 8) break;
      const p = sitios.punto(t.inicio + t.metros / 2);
      // Dos rótulos muy juntos se tapan: manda el del tramo más largo.
      if (puestos.some(q => Ruta.metrosEntre(p, q) < r.distancia / 14)) continue;
      puestos.push(p);
      const texto = t.nombre.length > 24 ? t.nombre.slice(0, 22).trim() + '…' : t.nombre;
      L.marker(p, { interactive: false, keyboard: false, zIndexOffset: -500, icon: L.divIcon({ className: 'rotulo ' + CLASE(t), iconSize: [0, 0], html: nuevo('span', { textContent: texto }) }) }).addTo(donde);
    }
  }

  // ---------- Lista ----------
  const enKm = m => 'Km ' + (m / 1000).toFixed(1).replace('.', ',');
  const texto = t => nuevo('p', { className: 'nota', textContent: t });
  const juntar = (l, max) => l.length > max ? l.slice(0, max).join(', ') + ` y ${l.length - max} más` : l.join(' y ').replace(/ y (?=.* y )/g, ', ');
  function pintar() {
    const r = actual();
    if (!r) return;
    const total = Ruta.senalizados(r, modo());
    if (!r.senderos) {
      $('sn-resumen').textContent = total >= 50 ? `${dist(total)} de ${dist(r.distancia)}` : '';
      $('sn-lista').replaceChildren(texto('Buscando por qué rutas pasa…'));
      deRuta(r).then(() => { if (actual() === r) alCargar(); }).catch(() => {
        if (actual() === r) $('sn-lista').replaceChildren(texto('No he podido cargar los nombres de las rutas señalizadas.'), nuevo('button', { type: 'button', className: 'ancho', textContent: 'Volver a probar', onclick: pintar }));
      });
      return;
    }
    const { tramos, otras } = r.senderos, cuales = S.resumen(r.senderos).map(x => x.nombre);
    if (puesta !== r) { puesta = r; capa.clearLayers(); rotulos(r, capa); }
    $('sn-resumen').textContent = tramos.length ? `${total >= 50 ? dist(total) + ' de ' + dist(r.distancia) + ': ' : ''}${juntar(cuales, 3)}` : 'No consta ninguno en esta ruta';
    $('sn-lista').replaceChildren(
      ...(tramos.length ? [nuevo('ul', { className: 'revisar' }, ...tramos.map(t => nuevo('li', {}, nuevo('button', { type: 'button', onclick: () => mirar(t) },
        nuevo('strong', { textContent: `${enKm(t.inicio)} · ${t.nombre}` }),
        nuevo('small', { textContent: `Durante ${dist(t.metros)}${t.tambien.length ? '. También es: ' + juntar(t.tambien, 2) : ''}.` })))))] : []),
      ...(otras.length ? [texto(`También coincide con rutas a pie: ${juntar(otras, 4)}. Sus señales no indican que sean aptas para bici.`)] : []),
      texto(`Entre caminos parecidos prefiero los señalizados, pero nunca cuentan como ventaja si van por carretera. Que una ruta conste en OpenStreetMap${fecha ? ' (' + fecha.split('-').reverse().map(Number).join('/') + ')' : ''} no asegura que las señales sigan en su sitio.`));
  }

  // Lo que se dice al tocar la ruta en un punto o al ir por ella, a "d" metros de la salida.
  function frase(r, d) {
    if (!r.senderos) return '';
    const t = S.en(r.senderos, d), q = S.proximo(r.senderos, d);
    if (t) return `Vas por ${t.nombre}: quedan ${dist(t.inicio + t.metros - d)}.`;
    return q ? `En ${dist(q.inicio - d)} empieza ${q.nombre}.` : '';
  }

  return {
    pintar, deRuta, rotulos, frase,
    en: (r, d) => r.senderos && S.en(r.senderos, d),
    olvidar() { puesta = null; capa.clearLayers(); },
    ocultar(si) { if (si) capa.remove(); else capa.addTo(mapa); }
  };
}
