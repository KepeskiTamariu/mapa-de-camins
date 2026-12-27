(() => {
  const BROUTER = 'https://brouter.de/brouter';
  const PERFIL = document.getElementById('perfil-pie').textContent;
  const CATALUNYA = L.latLngBounds([40.45, 0.10], [42.95, 3.45]);
  const COLOR = { camino: '#1b5fc4', calle: '#5d6673', tranquila: '#ff6a55', trafico: '#b3001b' };
  const $ = id => document.getElementById(id);

  const mapa = L.map('mapa', { zoomControl: false, maxBounds: CATALUNYA.pad(0.15), minZoom: 7 }).setView([41.955, 2.31], 11);
  L.control.zoom({ position: 'topright', zoomInTitle: 'Acercar', zoomOutTitle: 'Alejar' }).addTo(mapa);
  L.control.scale({ imperial: false, position: 'bottomright' }).addTo(mapa);
  mapa.attributionControl.setPrefix(false);
  L.tileLayer('https://geoserveis.icgc.cat/servei/catalunya/mapa-base/wmts/topografic/MON3857NW/{z}/{x}/{y}.png', {
    maxZoom: 19, attribution: 'Mapa © <a href="https://www.icgc.cat">ICGC</a> (CC BY) · Caminos © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · Rutas: BRouter'
  }).on('tileerror', () => { $('aviso-mapa').hidden = false; }).on('tileload', () => { $('aviso-mapa').hidden = true; }).addTo(mapa);

  const puntos = { A: null, B: null };
  let activo = 'A';
  let capa = L.layerGroup().addTo(mapa);
  let idPerfil = null, subida = null, turno = 0, control = null, espera = null, ultimaBusqueda = 0;

  const dormir = ms => new Promise(r => setTimeout(r, ms));

  function activar(letra) {
    activo = letra;
    for (const l of ['A', 'B']) $('tocar-' + l).setAttribute('aria-pressed', String(l === letra));
    mapa.getContainer().classList.toggle('eligiendo', !!letra);
    $('ayuda').textContent = letra
      ? `Toca el mapa para poner ${letra}, o búscalo por su nombre.`
      : 'Arrastra A o B para cambiar la ruta.';
  }

  function poner(letra, lat, lon, nombre) {
    if (!CATALUNYA.contains([lat, lon])) return estado('Ese punto queda fuera de Cataluña.', true);
    if (puntos[letra]) puntos[letra].setLatLng([lat, lon]);
    else {
      const m = L.marker([lat, lon], {
        draggable: true, autoPan: true, keyboard: false, title: `Punto ${letra}: arrástralo para moverlo`,
        icon: L.divIcon({ className: 'pin pin-' + letra, html: `<span><b>${letra}</b></span>`, iconSize: [36, 44], iconAnchor: [18, 43] })
      }).addTo(mapa);
      m.on('dragend', () => {
        const p = m.getLatLng();
        if (!CATALUNYA.contains(p)) { m.setLatLng(m._ultima); return estado('Ese punto queda fuera de Cataluña.', true); }
        m._ultima = p;
        $('texto-' + letra).value = 'Punto en el mapa';
        pedir();
      });
      puntos[letra] = m;
    }
    puntos[letra]._ultima = puntos[letra].getLatLng();
    $('texto-' + letra).value = nombre || 'Punto en el mapa';
    $('lista-' + letra).replaceChildren();
    activar(!puntos.A ? 'A' : !puntos.B ? 'B' : null);
    pedir();
  }

  function estado(texto, error) {
    $('estado').textContent = texto || '';
    $('estado').classList.toggle('error', !!error);
    $('reintentar').hidden = true;
  }

  function limpiarRuta() { capa.clearLayers(); $('resultado').hidden = true; }

  function pedir() {
    clearTimeout(espera);
    turno++;
    if (control) control.abort();
    limpiarRuta();
    if (!puntos.A || !puntos.B) {
      if (!idPerfil && (puntos.A || puntos.B)) subirPerfil().catch(() => {});
      return estado('');
    }
    estado('Calculando la ruta… puede tardar unos segundos.');
    espera = setTimeout(calcular, 500);
  }

  // Se envía al elegir el primer punto, para que la ruta tarde menos después.
  function subirPerfil() {
    subida ??= fetch(BROUTER + '/profile', { method: 'POST', body: PERFIL }).then(r => r.json()).then(j => {
      if (!j.profileid || j.error) throw new Error(j.error || 'perfil');
      idPerfil = j.profileid;
    }).finally(() => { subida = null; });
    return subida;
  }

  async function calcular() {
    const mio = turno;
    control = new AbortController();
    const { signal } = control;
    const reloj = setTimeout(() => control.abort('tiempo'), 90000);
    const a = puntos.A.getLatLng(), b = puntos.B.getLatLng();
    let fallo = null;
    try {
      for (let intento = 0; intento < 3; intento++) {
        try {
          if (!idPerfil) await subirPerfil();
          const r = await fetch(`${BROUTER}?lonlats=${a.lng.toFixed(6)},${a.lat.toFixed(6)}|${b.lng.toFixed(6)},${b.lat.toFixed(6)}&profile=${idPerfil}&alternativeidx=0&format=geojson`, { signal });
          const texto = await r.text();
          if (mio !== turno) return;
          let datos = null;
          try { datos = JSON.parse(texto); } catch { /* BRouter manda los errores como texto */ }
          if (r.ok && datos && datos.features) return mostrar(Ruta.interpretar(datos), a, b);
          fallo = Ruta.explicarError(texto);
          if (fallo.tipo === 'sin-camino' || fallo.tipo === 'sin-ruta') break;
          idPerfil = null;
        } catch (e) {
          if (mio !== turno) return;
          if (signal.aborted) { fallo = Ruta.explicarError('timeout'); break; }
          fallo = { texto: 'No he podido conectar con el servicio de rutas. Comprueba tu conexión y vuelve a probar.' };
          idPerfil = null;
        }
        // BRouter rechaza a veces una petición suelta y la acepta poco después.
        if (intento < 2) await dormir(3000 * (intento + 1));
        if (mio !== turno) return;
      }
      estado(fallo.texto, true);
      $('reintentar').hidden = false;
    } finally { clearTimeout(reloj); }
  }

  function mostrar(ruta, a, b) {
    if (ruta.prohibida) return estado('La única ruta encontrada pasa por un tramo privado o prohibido, así que no la enseño. Prueba a mover un punto.', true);
    limpiarRuta();
    estado('');
    L.polyline(ruta.coords, { color: '#fff', weight: 10, opacity: 0.9, interactive: false }).addTo(capa);
    for (const t of ruta.tramos)
      L.polyline(t.puntos, { color: COLOR[t.tipo], weight: t.tipo === 'trafico' ? 7 : 5, interactive: false }).addTo(capa);

    const ini = ruta.coords[0], fin = ruta.coords[ruta.coords.length - 1];
    const lejos = [];
    for (const [letra, p, q] of [['A', a, ini], ['B', b, fin]]) {
      const m = Ruta.metrosEntre([p.lat, p.lng], q);
      if (m > 30) L.polyline([[p.lat, p.lng], q], { color: '#20262e', weight: 3, dashArray: '2 7', interactive: false }).addTo(capa);
      if (m > 100) lejos.push(`${letra} está a ${Ruta.distanciaTexto(m)} del camino más cercano por el que se puede pasar.`);
    }

    $('d-carretera').textContent = Ruta.distanciaTexto(ruta.carretera);
    $('d-tranquila').textContent = Ruta.distanciaTexto(ruta.metros.tranquila);
    $('d-trafico').textContent = Ruta.distanciaTexto(ruta.metros.trafico);
    $('d-calle').textContent = Ruta.distanciaTexto(ruta.metros.calle);
    $('d-camino').textContent = Ruta.distanciaTexto(ruta.metros.camino);
    $('d-distancia').textContent = Ruta.distanciaTexto(ruta.distancia);
    $('d-tiempo').textContent = Ruta.tiempoTexto(ruta.segundos);
    $('d-subida').textContent = Math.round(ruta.subida) + ' m';
    const avisos = [];
    if (ruta.metros.trafico > 0) avisos.push(`Hay ${Ruta.distanciaTexto(ruta.metros.trafico)} por carretera con posible tráfico.`);
    $('avisos').replaceChildren(...avisos.concat(lejos).map(t => Object.assign(document.createElement('li'), { textContent: t })));
    $('resultado').hidden = false;
    const movil = matchMedia('(max-width: 759px)').matches;
    mapa.fitBounds(L.latLngBounds(ruta.coords).extend(a).extend(b), { padding: movil ? [30, 45] : [60, 60] });
  }

  async function buscar(letra) {
    const q = $('texto-' + letra).value.trim();
    const lista = $('lista-' + letra);
    if (!q || q === 'Punto en el mapa') return;
    const boton = $('form-' + letra).querySelector('button[type=submit]');
    boton.disabled = true;
    const decir = t => lista.replaceChildren(Object.assign(document.createElement('li'), { className: 'nota', textContent: t }));
    decir('Buscando…');
    try {
      // Nominatim permite como máximo una consulta por segundo.
      await dormir(Math.max(0, ultimaBusqueda + 1100 - Date.now()));
      ultimaBusqueda = Date.now();
      const u = new URL('https://nominatim.openstreetmap.org/search');
      u.search = new URLSearchParams({ q, format: 'jsonv2', limit: '6', countrycodes: 'es', viewbox: '0.10,42.95,3.45,40.45', bounded: '1', 'accept-language': 'ca,es' });
      const r = await fetch(u);
      if (!r.ok) throw new Error(r.status);
      const sitios = await r.json();
      if (!sitios.length) return decir('No encuentro ese lugar. Prueba con otro nombre o toca el mapa.');
      lista.replaceChildren(...sitios.map(s => {
        const b = document.createElement('button');
        b.type = 'button';
        const partes = s.display_name.split(', ');
        const nombre = s.name || partes[0];
        b.append(Object.assign(document.createElement('strong'), { textContent: nombre }),
          Object.assign(document.createElement('small'), { textContent: partes.slice(1, 4).join(', ') }));
        b.addEventListener('click', () => {
          poner(letra, +s.lat, +s.lon, nombre);
          if (!puntos.A || !puntos.B) mapa.setView([+s.lat, +s.lon], 14);
        });
        const li = document.createElement('li');
        li.append(b);
        return li;
      }));
    } catch {
      decir(location.protocol === 'file:'
        ? 'Buscar por nombre solo funciona cuando la web está publicada. De momento, toca el mapa para elegir el punto.'
        : 'El buscador no responde ahora. Puedes tocar el mapa para elegir el punto.');
    } finally { boton.disabled = false; }
  }

  for (const letra of ['A', 'B']) {
    $('form-' + letra).addEventListener('submit', e => { e.preventDefault(); $('texto-' + letra).blur(); buscar(letra); });
    $('tocar-' + letra).addEventListener('click', () => activar(activo === letra ? null : letra));
    $('texto-' + letra).addEventListener('focus', e => { activar(letra); e.target.select(); });
  }
  mapa.on('click', e => { if (activo) poner(activo, e.latlng.lat, e.latlng.lng); });
  $('reintentar').addEventListener('click', pedir);
  $('intercambiar').addEventListener('click', () => {
    if (!puntos.A || !puntos.B) return;
    const a = puntos.A.getLatLng(), b = puntos.B.getLatLng(), ta = $('texto-A').value;
    puntos.A.setLatLng(b); puntos.B.setLatLng(a);
    puntos.A._ultima = b; puntos.B._ultima = a;
    $('texto-A').value = $('texto-B').value; $('texto-B').value = ta;
    pedir();
  });
  $('borrar').addEventListener('click', () => {
    for (const l of ['A', 'B']) {
      if (puntos[l]) puntos[l].remove();
      puntos[l] = null;
      $('texto-' + l).value = '';
      $('lista-' + l).replaceChildren();
    }
    pedir();
    activar('A');
  });
  activar('A');
})();
