(() => {
  const BROUTER = 'https://brouter.de/brouter';
  const PERFIL = { pie: document.getElementById('perfil-pie').textContent, bici: document.getElementById('perfil-bici').textContent };
  const NIVELES = [0, 3, 2, 1]; // 0 = rápida, 3 = casi sin carretera
  const NOMBRE = { rapida: 'Rápida', equilibrada: 'Equilibrada', sin: 'Casi sin carretera' };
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
  const idPerfil = {}, subida = {};
  let modo = 'pie', candidatas = [], elegida = 'sin', calculando = false, faltan = false, encuadrar = true;
  let turno = 0, control = null, espera = null, ultimaBusqueda = 0;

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
    candidatas = []; elegida = 'sin'; faltan = false; encuadrar = true; calculando = false;
    limpiarRuta();
    if (!puntos.A || !puntos.B) {
      subirPerfil(modo).catch(() => {});
      return estado('');
    }
    estado('Calculando la primera ruta… puede tardar medio minuto.');
    espera = setTimeout(calcular, 500);
  }

  // Las reglas se envían una vez y se recuerda su número en el navegador (nunca ubicaciones).
  const huella = m => 'reglas-' + m + '-' + [...PERFIL[m]].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7);
  function recordar(m, id) {
    idPerfil[m] = id;
    try { id ? localStorage.setItem(huella(m), id) : localStorage.removeItem(huella(m)); } catch { /* sin memoria: se vuelven a enviar */ }
  }
  for (const m of ['pie', 'bici']) try { idPerfil[m] = localStorage.getItem(huella(m)); } catch { /* igual */ }

  async function subirPerfil(m) {
    if (idPerfil[m]) return;
    subida[m] ??= fetch(BROUTER + '/profile', { method: 'POST', body: PERFIL[m] }).then(r => r.json()).then(j => {
      if (!j.profileid || j.error) throw new Error(j.error || 'perfil');
      recordar(m, j.profileid);
    }).finally(() => { subida[m] = null; });
    return subida[m];
  }

  // Devuelve { ruta } o { fallo }. BRouter rechaza a veces una petición y la acepta poco después.
  async function pedirRuta(a, b, m, nivel, signal) {
    let fallo;
    for (let intento = 0; intento < 3; intento++) {
      if (intento) await dormir(3000 * intento);
      if (signal.aborted) return {};
      try {
        await subirPerfil(m);
        const r = await fetch(`${BROUTER}?lonlats=${a.lng.toFixed(6)},${a.lat.toFixed(6)}|${b.lng.toFixed(6)},${b.lat.toFixed(6)}&profile=${idPerfil[m]}&alternativeidx=0&format=geojson&profile:nivel=${nivel}`,
          { signal: AbortSignal.any([signal, AbortSignal.timeout(60000)]) });
        const texto = await r.text();
        let datos = null;
        try { datos = JSON.parse(texto); } catch { /* BRouter manda los errores como texto */ }
        if (r.ok && datos && datos.features) return { ruta: Ruta.interpretar(datos, m) };
        // Un 500 vacío es que el servicio ya ha borrado nuestras reglas: se envían otra vez.
        fallo = Ruta.explicarError(r.status === 500 && !texto.trim() ? 'profile' : texto);
        if (fallo.tipo === 'sin-camino' || fallo.tipo === 'sin-ruta') return { fallo };
        if (fallo.tipo === 'perfil') recordar(m, null);
      } catch (e) {
        if (signal.aborted) return {};
        fallo = e.name === 'TimeoutError' ? Ruta.explicarError('timeout')
          : { texto: 'No he podido conectar con el servicio de rutas. Comprueba tu conexión y vuelve a probar.' };
      }
    }
    return { fallo };
  }

  async function calcular() {
    const mio = turno, m = modo;
    control = new AbortController();
    const { signal } = control;
    const a = puntos.A.getLatLng(), b = puntos.B.getLatLng();
    calculando = true;
    let fallo = null;
    // De una en una: el servicio falla si se le piden varias a la vez.
    for (const nivel of NIVELES) {
      const res = await pedirRuta(a, b, m, nivel, signal);
      if (mio !== turno) return;
      if (res.ruta) candidatas.push(res.ruta);
      else {
        fallo = res.fallo;
        faltan = true;
        if (fallo.tipo === 'sin-camino' || fallo.tipo === 'sin-ruta' || !candidatas.length) break;
      }
      if (candidatas.length) pintar();
    }
    calculando = false;
    if (candidatas.length) pintar();
    else { estado(fallo.texto + (m === 'bici' && fallo.tipo === 'sin-ruta' ? ' A pie quizá sí se pueda.' : ''), true); $('reintentar').hidden = false; }
  }

  const rodeo = () => +$('rodeo').value / 100;
  function textoRodeo() {
    const v = +$('rodeo').value;
    const t = v ? `Hasta un ${v} % más de tiempo que la rápida` : 'Nada: solo la rápida';
    $('t-rodeo').textContent = t;
    $('rodeo').setAttribute('aria-valuetext', t);
  }

  function pintar() {
    const sel = Ruta.elegir(candidatas, rodeo(), modo);
    if (!sel) return estado('Las rutas encontradas pasan por algún tramo privado o prohibido, así que no las enseño. Prueba a mover un punto.', true);
    const a = puntos.A.getLatLng(), b = puntos.B.getLatLng();
    const { rutas, fuera, rapida } = sel;
    const actual = rutas.find(x => x.clase === elegida) || rutas[rutas.length - 1];
    const ruta = actual.ruta;
    estado(calculando ? `Buscando opciones con menos carretera… (${candidatas.length} de ${NIVELES.length})` : faltan ? 'No he podido calcular todas las opciones. Puede faltar alguna.' : '');
    $('reintentar').hidden = calculando || !faltan;

    capa.clearLayers();
    for (const x of rutas) if (x !== actual)
      L.polyline(x.ruta.coords, { color: '#3f4853', weight: 5, opacity: 0.55, dashArray: '1 8' })
        .on('click', e => { L.DomEvent.stop(e); escoger(x.clase); }).addTo(capa);
    L.polyline(ruta.coords, { color: '#fff', weight: 10, opacity: 0.9, interactive: false }).addTo(capa);
    for (const t of ruta.tramos)
      L.polyline(t.puntos, { color: COLOR[t.tipo], weight: t.tipo === 'trafico' ? 7 : 5, interactive: false }).addTo(capa);

    const dist = Ruta.distanciaTexto, avisos = [];
    if (ruta.metros.trafico > 0) avisos.push(`Hay ${dist(ruta.metros.trafico)} por carretera con posible tráfico.`);
    if (ruta.dudosos > 0) avisos.push(`Hay ${dist(ruta.dudosos)} de sendero dudoso: ${modo === 'bici' ? 'no consta que sea apto para bici o está en mal estado' : 'faltan datos o se ve mal'}.`);
    if (ruta.desmontar > 0) avisos.push(`Hay ${dist(ruta.desmontar)} donde toca bajarse de la bici.`);
    for (const [letra, p, q] of [['A', a, ruta.coords[0]], ['B', b, ruta.coords[ruta.coords.length - 1]]]) {
      const m = Ruta.metrosEntre([p.lat, p.lng], q);
      if (m > 30) L.polyline([[p.lat, p.lng], q], { color: '#20262e', weight: 3, dashArray: '2 7', interactive: false }).addTo(capa);
      if (m > 100) avisos.push(`${letra} está a ${dist(m)} del camino más cercano por el que se puede pasar.`);
    }
    $('avisos').replaceChildren(...avisos.map(t => Object.assign(document.createElement('li'), { textContent: t })));

    const foco = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.clase : null;
    $('opciones').replaceChildren(...rutas.map(x => {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.clase = x.clase;
      b.setAttribute('aria-pressed', String(x === actual));
      const poner = (clase, texto) => { const e = document.createElement('span'); e.className = clase; e.textContent = texto; b.append(e); };
      poner('o-nombre', NOMBRE[x.clase]);
      poner('o-carretera', dist(x.ruta.carretera) + ' de carretera');
      const extra = x.ruta.segundos - rapida.segundos;
      poner('o-datos', `${Ruta.tiempoTexto(x.ruta.segundos)}${extra >= 150 ? ' (+' + Ruta.tiempoTexto(extra) + ')' : ''} · ${dist(x.ruta.distancia)} · ${Math.round(x.ruta.subida)} m de subida`);
      b.addEventListener('click', () => escoger(x.clase));
      return b;
    }));
    if (foco) { const e = $('opciones').querySelector(`[data-clase="${foco}"]`); if (e) e.focus(); }

    let nota = '';
    if (!calculando) {
      if (fuera) nota = `Con ${Ruta.tiempoTexto(fuera.segundos - rapida.segundos)} más que la rápida, la carretera bajaría a ${dist(fuera.carretera)}. Sube el rodeo para verla.`;
      else if (rutas.length === 1 && !faltan) nota = 'Las otras opciones salen casi iguales o no quitan carretera, así que solo enseño una.';
      else if (rutas.length === 2 && !faltan) nota = 'Solo hay dos opciones que se diferencien de verdad.';
    }
    $('nota-opciones').textContent = nota;

    $('d-tranquila').textContent = dist(ruta.metros.tranquila);
    $('d-trafico').textContent = dist(ruta.metros.trafico);
    $('d-calle').textContent = dist(ruta.metros.calle);
    $('d-camino').textContent = dist(ruta.metros.camino);
    $('resultado').hidden = false;
    if (encuadrar) {
      encuadrar = false;
      const movil = matchMedia('(max-width: 759px)').matches;
      mapa.fitBounds(L.latLngBounds(ruta.coords).extend(a).extend(b), { padding: movil ? [30, 45] : [60, 60] });
    }
  }

  function escoger(clase) { elegida = clase; pintar(); }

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
      const pregunta = () => fetch(u, { signal: AbortSignal.timeout(12000) }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });
      const sitios = await pregunta().catch(async () => { await dormir(2000); ultimaBusqueda = Date.now(); return pregunta(); });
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
  $('rodeo').addEventListener('input', () => { textoRodeo(); if (candidatas.length) pintar(); });
  for (const m of ['pie', 'bici']) $('modo-' + m).addEventListener('click', () => {
    if (modo === m) return;
    modo = m;
    for (const x of ['pie', 'bici']) $('modo-' + x).setAttribute('aria-pressed', String(x === m));
    pedir();
  });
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
  textoRodeo();
  activar('A');
  subirPerfil(modo).catch(() => {});
})();
