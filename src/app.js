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
  const fondo = capaIcgc => L.tileLayer(`https://geoserveis.icgc.cat/servei/catalunya/mapa-base/wmts/${capaIcgc}/MON3857NW/{z}/{x}/{y}.png`, {
    maxZoom: 19, attribution: (capaIcgc === 'orto' ? 'Foto' : 'Mapa') + ' © <a href="https://www.icgc.cat">ICGC</a> (CC BY) · Caminos © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · Rutas: BRouter'
  }).on('tileerror', () => { $('aviso-mapa').hidden = false; }).on('tileload', () => { $('aviso-mapa').hidden = true; });
  const capaMapa = fondo('topografic').addTo(mapa), capaFoto = fondo('orto');

  const CONFIANZA = [{ nombre: 'baja', color: '#7a1fa2' }, { nombre: 'media', color: '#d07a00' }, { nombre: 'alta', color: '#14804a' }];
  const MAX_PARADAS = 8;

  // Salida, paradas y llegada, en orden. Cada punto: { id, m (marcador), texto }.
  let puntos = [{ id: 'A' }, { id: 'B' }], activo = 'A', serie = 0;
  const buscarPunto = id => puntos.find(p => p.id === id);
  const puestos = () => puntos.filter(p => p.m);
  const completos = () => !!(puntos[0].m && puntos[puntos.length - 1].m);
  const letraDe = p => p.id === 'A' || p.id === 'B' ? p.id : String(puntos.indexOf(p));
  const nombreDe = p => p.id === 'A' ? 'la salida' : p.id === 'B' ? 'la llegada' : 'la parada ' + letraDe(p);
  let vista = 'carretera', foco = null, foto = false, dibujada = null;
  let capa = L.layerGroup().addTo(mapa);
  const idPerfil = {}, subida = {};
  let modo = 'pie', candidatas = [], elegida = 'sin', calculando = false, faltan = false, encuadrar = true;
  let turno = 0, control = null, espera = null, ultimaBusqueda = 0;

  const dormir = ms => new Promise(r => setTimeout(r, ms));

  const icono = d => { const t = document.createElement('template'); t.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`; return t.content.firstChild; };
  const LUPA = '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>', PIN = '<path d="M12 21s7-6.2 7-11a7 7 0 0 0-14 0c0 4.8 7 11 7 11Z"/><circle cx="12" cy="10" r="2.5"/>',
    EQUIS = '<path d="M6 6l12 12M18 6 6 18"/>', SUBE = '<path d="M12 19V5M6 11l6-6 6 6"/>';

  function pintarPuntos() {
    $('puntos').replaceChildren(...puntos.flatMap(p => {
      const parada = p.id !== 'A' && p.id !== 'B', n = letraDe(p), quien = nombreDe(p);
      const f = document.createElement('form');
      f.className = 'fila'; f.id = 'form-' + p.id;
      const letra = Object.assign(document.createElement('span'), { className: 'letra' + (p.id === 'B' ? ' b' : parada ? ' parada' : ''), textContent: n });
      const campo = Object.assign(document.createElement('input'), { id: 'texto-' + p.id, type: 'text', value: p.texto || '', placeholder: p.id === 'A' ? 'Salida' : p.id === 'B' ? 'Llegada' : 'Parada ' + n, autocomplete: 'off', enterKeyHint: 'search' });
      campo.setAttribute('aria-label', campo.placeholder);
      const boton = (dibujo, texto, accion, tipo = 'button') => {
        const b = Object.assign(document.createElement('button'), { type: tipo, className: 'icono', title: texto });
        b.setAttribute('aria-label', texto); b.append(icono(dibujo));
        if (accion) b.addEventListener('click', accion);
        return b;
      };
      const botones = document.createElement('span');
      botones.className = 'botones';
      botones.append(boton(LUPA, 'Buscar ' + quien, null, 'submit'));
      if (parada) {
        if (puntos.indexOf(p) > 1) botones.append(boton(SUBE, `Pasar ${quien} antes`, () => {
          const k = puntos.indexOf(p);
          [puntos[k - 1], puntos[k]] = [puntos[k], puntos[k - 1]];
          pintarPuntos(); pedir();
        }));
        botones.append(boton(EQUIS, 'Quitar ' + quien, () => {
          const habia = !!p.m;
          if (p.m) p.m.remove();
          puntos = puntos.filter(x => x !== p);
          activar(siguiente());
          if (habia) pedir();
        }));
      } else {
        const b = boton(PIN, `Elegir ${quien} en el mapa`, () => activar(activo === p.id ? null : p.id));
        b.id = 'tocar-' + p.id;
        botones.append(b);
      }
      f.append(letra, campo, botones);
      f.addEventListener('submit', e => { e.preventDefault(); campo.blur(); buscar(p.id); });
      campo.addEventListener('input', () => { p.texto = campo.value; });
      campo.addEventListener('focus', () => { marcar(p.id); campo.select(); });
      const lista = Object.assign(document.createElement('ul'), { id: 'lista-' + p.id, className: 'lista' });
      lista.setAttribute('aria-live', 'polite');
      if (p.m) p.m.setIcon(dibujoPin(p));
      return [f, lista];
    }));
    $('anadir').hidden = puntos.length - 2 >= MAX_PARADAS;
    $('anadir').textContent = puntos.length > 2 ? '+ Añadir otra parada' : '+ Añadir parada';
    $('volver').hidden = !puntos[0].m || !!puntos[puntos.length - 1].m;
    $('intercambiar').hidden = !completos();
    marcar(activo);
  }

  const dibujoPin = p => L.divIcon({ className: 'pin ' + (p.id === 'B' ? 'pin-B' : p.id === 'A' ? '' : 'pin-parada'), html: `<span><b>${letraDe(p)}</b></span>`, iconSize: [36, 44], iconAnchor: [18, 43] });
  const siguiente = () => { const p = puntos.find(x => !x.m); return p ? p.id : null; };

  // Qué punto se coloca con el próximo toque en el mapa.
  function marcar(id) {
    activo = id;
    for (const f of document.querySelectorAll('#puntos form')) f.classList.toggle('activa', f.id === 'form-' + id);
    for (const l of ['A', 'B']) $('tocar-' + l).setAttribute('aria-pressed', String(l === id));
    mapa.getContainer().classList.toggle('eligiendo', !!id);
    $('ayuda').textContent = id ? `Toca el mapa para poner ${nombreDe(buscarPunto(id))}, o búscala por su nombre.` : 'Arrastra cualquier punto para cambiar la ruta.';
  }
  function activar(id) { activo = id; pintarPuntos(); }

  function poner(id, lat, lon, nombre) {
    const p = buscarPunto(id);
    if (!p) return;
    if (!CATALUNYA.contains([lat, lon])) return estado('Ese punto queda fuera de Cataluña.', true);
    if (p.m) p.m.setLatLng([lat, lon]);
    else {
      const m = p.m = L.marker([lat, lon], { draggable: true, autoPan: true, keyboard: false, title: 'Arrástralo para moverlo', icon: dibujoPin(p) }).addTo(mapa);
      m.on('dragend', () => {
        const q = m.getLatLng();
        if (!CATALUNYA.contains(q)) { m.setLatLng(p.ultima); return estado('Ese punto queda fuera de Cataluña.', true); }
        p.ultima = q; p.texto = 'Punto en el mapa';
        pintarPuntos(); pedir();
      });
    }
    p.ultima = p.m.getLatLng();
    p.texto = nombre || 'Punto en el mapa';
    activar(siguiente());
    pedir();
  }

  function estado(texto, error) {
    $('estado').textContent = texto || '';
    $('estado').classList.toggle('error', !!error);
    $('reintentar').hidden = true;
  }

  function limpiarRuta() { capa.clearLayers(); mapa.closePopup(); dibujada = null; foco = null; $('resultado').hidden = true; }

  function pedir() {
    clearTimeout(espera);
    turno++;
    if (control) control.abort();
    candidatas = []; elegida = 'sin'; faltan = false; encuadrar = true; calculando = false;
    limpiarRuta();
    if (!completos()) {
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
  async function pedirRuta(sitios, m, nivel, signal) {
    let fallo;
    for (let intento = 0; intento < 3; intento++) {
      if (intento) await dormir(3000 * intento);
      if (signal.aborted) return {};
      try {
        await subirPerfil(m);
        const r = await fetch(`${BROUTER}?lonlats=${sitios.map(p => p.lng.toFixed(6) + ',' + p.lat.toFixed(6)).join('|')}&profile=${idPerfil[m]}&alternativeidx=0&format=geojson&profile:nivel=${nivel}`,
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
    const sitios = puestos().map(p => p.m.getLatLng());
    calculando = true;
    let fallo = null;
    // De una en una: el servicio falla si se le piden varias a la vez.
    for (const nivel of NIVELES) {
      const res = await pedirRuta(sitios, m, nivel, signal);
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
    const { rutas, fuera, rapida } = sel;
    const actual = rutas.find(x => x.clase === elegida) || rutas[rutas.length - 1];
    const ruta = actual.ruta;
    estado(calculando ? `Buscando opciones con menos carretera… (${candidatas.length} de ${NIVELES.length})` : faltan ? 'No he podido calcular todas las opciones. Puede faltar alguna.' : '');
    $('reintentar').hidden = calculando || !faltan;

    if (ruta !== dibujada) { foco = null; mapa.closePopup(); }
    dibujada = ruta;
    otras = rutas.filter(x => x !== actual);
    dibujar();

    const dist = Ruta.distanciaTexto, avisos = [];
    const [baja, media, alta] = ruta.confianza;
    if (ruta.metros.trafico > 0) avisos.push(`Hay ${dist(ruta.metros.trafico)} por carretera con posible tráfico.`);
    if (baja > 0) avisos.push(`Hay ${dist(baja)} de confianza baja. Míralos en la foto aérea antes de salir.`);
    if (ruta.desmontar > 0) avisos.push(`Hay ${dist(ruta.desmontar)} donde toca bajarse de la bici.`);
    for (const p of puestos()) {
      const m = lejania(ruta, p.m.getLatLng()).metros;
      if (m > 100) avisos.push(`${nombreDe(p)[0].toUpperCase() + nombreDe(p).slice(1)} está a ${dist(m)} del camino más cercano por el que se puede pasar.`);
    }
    $('avisos').replaceChildren(...avisos.map(t => Object.assign(document.createElement('li'), { textContent: t })));

    const conFoco = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.clase : null;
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
    if (conFoco) { const e = $('opciones').querySelector(`[data-clase="${conFoco}"]`); if (e) e.focus(); }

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
    [baja, media, alta].forEach((m, i) => {
      $('c-' + i).textContent = dist(m);
      $('b-' + i).style.flexGrow = m;
    });
    listar('revisar-baja', ruta, 0);
    listar('revisar-media', ruta, 1);
    $('sin-baja').hidden = baja > 0;
    $('mas-media').hidden = !media;
    $('resultado').hidden = false;
    if (encuadrar) {
      encuadrar = false;
      const movil = matchMedia('(max-width: 759px)').matches;
      mapa.fitBounds(puestos().reduce((c, p) => c.extend(p.m.getLatLng()), L.latLngBounds(ruta.coords)), { padding: movil ? [30, 45] : [60, 60] });
    }
  }

  let otras = [];
  function lejania(ruta, p) {
    let mejor = { metros: Infinity };
    for (const c of ruta.coords) { const m = Ruta.metrosEntre([p.lat, p.lng], c); if (m < mejor.metros) mejor = { metros: m, c }; }
    return mejor;
  }

  function dibujar() {
    capa.clearLayers();
    const ruta = dibujada;
    if (!ruta) return;
    for (const x of otras)
      L.polyline(x.ruta.coords, { color: foto ? '#fff' : '#3f4853', weight: 5, opacity: 0.55, dashArray: '1 8' })
        .on('click', e => { if (activo) return; L.DomEvent.stop(e); escoger(x.clase); }).addTo(capa);
    // Sobre la foto la línea va fina, para que se vea el camino que hay debajo.
    if (!foto) L.polyline(ruta.coords, { color: '#fff', weight: 10, opacity: 0.9, interactive: false }).addTo(capa);
    const lineas = vista === 'confianza'
      ? ruta.partes.map(p => ({ puntos: p.puntos, color: CONFIANZA[p.nivel].color, dash: p.nivel === 0 ? '7 6' : null, peso: 5 }))
      : ruta.tramos.map(t => ({ puntos: t.puntos, color: COLOR[t.tipo], peso: t.tipo === 'trafico' ? 7 : 5 }));
    for (const l of lineas)
      L.polyline(l.puntos, { color: l.color, weight: foto ? 3 : l.peso, dashArray: l.dash, lineCap: l.dash ? 'butt' : 'round', interactive: false }).addTo(capa);
    if (foco) {
      for (const c of [foco.puntos[0], foco.puntos[foco.puntos.length - 1]])
        L.circleMarker(c, { radius: 9, color: '#111', weight: 2, fillColor: '#ffe14d', fillOpacity: 1, interactive: false }).addTo(capa);
    }
    // Línea ancha e invisible para poder tocar la ruta con el dedo.
    for (const p of ruta.partes)
      L.polyline(p.puntos, { color: '#000', opacity: 0, weight: 24 }).on('click', e => {
        if (activo) return;
        L.DomEvent.stop(e);
        const caja = document.createElement('div');
        caja.append(Object.assign(document.createElement('strong'), { textContent: `Confianza ${CONFIANZA[p.nivel].nombre}` }),
          Object.assign(document.createElement('p'), { textContent: p.motivo + '.' }));
        L.popup({ maxWidth: 240 }).setLatLng(e.latlng).setContent(caja).openOn(mapa);
      }).addTo(capa);
    for (const p of puestos()) {
      const q = p.m.getLatLng(), l = lejania(ruta, q);
      if (l.metros > 30) L.polyline([q, l.c], { color: foto ? '#fff' : '#20262e', weight: 3, dashArray: '2 7', interactive: false }).addTo(capa);
    }
  }

  function listar(id, ruta, nivel) {
    $(id).replaceChildren(...Ruta.porRevisar(ruta, nivel).map(g => {
      const b = Object.assign(document.createElement('button'), { type: 'button' });
      b.append(Object.assign(document.createElement('strong'), { textContent: `Km ${(g.inicio / 1000).toFixed(1).replace('.', ',')} · ${g.metros < 10 ? 'menos de 10 m' : Ruta.distanciaTexto(g.metros)}` }),
        Object.assign(document.createElement('small'), { textContent: g.motivos.slice(0, 2).join('. ') + '.' }));
      b.addEventListener('click', () => {
        foco = g; vista = 'confianza';
        ponerFoto(true); ponerVista();
        mapa.fitBounds(L.latLngBounds(g.puntos), { maxZoom: 18, padding: [50, 50] });
        $('mapa').scrollIntoView({ block: 'nearest' });
      });
      const li = document.createElement('li');
      li.append(b);
      return li;
    }));
  }

  function ponerVista() {
    for (const v of ['carretera', 'confianza']) {
      $('vista-' + v).setAttribute('aria-pressed', String(v === vista));
      $('panel-' + v).hidden = v !== vista;
    }
    dibujar();
  }
  function ponerFoto(si) {
    foto = si;
    if (si) { capaFoto.addTo(mapa); capaMapa.remove(); } else { capaMapa.addTo(mapa); capaFoto.remove(); }
    $('foto').textContent = si ? 'Ver mapa' : 'Ver foto aérea';
    dibujar();
  }

  function escoger(clase) { elegida = clase; pintar(); }

  async function buscar(letra) {
    const p = buscarPunto(letra), q = (p.texto || '').trim();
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
          if (!completos()) mapa.setView([+s.lat, +s.lon], 14);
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
    // Da la vuelta al recorrido entero, paradas incluidas.
    const datos = puntos.map(p => ({ m: p.m, texto: p.texto })).reverse();
    const sitios = datos.map(d => d.m && d.m.getLatLng());
    puntos.forEach((p, i) => { p.texto = datos[i].texto; });
    const marcadores = puntos.map(p => p.m).filter(Boolean);
    if (marcadores.length === puntos.length) puntos.forEach((p, i) => { p.m.setLatLng(sitios[i]); p.ultima = sitios[i]; });
    activar(siguiente());
    pedir();
  });
  $('anadir').addEventListener('click', () => {
    const p = { id: 'P' + (++serie) };
    puntos.splice(puntos.length - 1, 0, p);
    activar(p.id);
  });
  $('volver').addEventListener('click', () => {
    const q = puntos[0].m.getLatLng();
    poner('B', q.lat, q.lng, puntos[0].texto);
  });
  $('foto').addEventListener('click', () => ponerFoto(!foto));
  for (const v of ['carretera', 'confianza']) $('vista-' + v).addEventListener('click', () => { vista = v; ponerVista(); });
  $('borrar').addEventListener('click', () => {
    for (const p of puntos) if (p.m) p.m.remove();
    puntos = [{ id: 'A' }, { id: 'B' }];
    pedir();
    activar('A');
  });
  textoRodeo();
  activar('A');
  subirPerfil(modo).catch(() => {});
})();
