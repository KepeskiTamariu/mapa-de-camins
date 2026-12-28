// Guardar rutas en el aparato y seguirlas sin cobertura. "app" trae lo que hace falta de la pantalla principal.
const Guia = app => {
  const $ = id => document.getElementById(id), { mapa, colores } = app;
  const MAPAS = 'mapas-v1', RUTAS = 'rutas-v1'; // MAPAS se llama igual en sw.js
  const URL_MAPA = k => `https://geoserveis.icgc.cat/servei/catalunya/mapa-base/wmts/topografic/MON3857NW/${k}.png`;
  const dist = Ruta.distanciaTexto, mb = b => Math.max(1, Math.round(b / 1e6)) + ' MB';
  const puede = 'serviceWorker' in navigator && 'caches' in window && location.protocol !== 'file:';
  const esIphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  // En iPhone, la web abierta desde su icono no comparte lo guardado con Safari, y Safari borra lo que no se usa.
  const faltaIcono = esIphone && !navigator.standalone && !matchMedia('(display-mode: standalone)').matches;
  const grafico = Grafico($('g-grafico'), { alto: 56 });
  let rutas = [], guardando = null, mensaje = null, viaje = null, editando = null;

  const crear = (tipo, datos, ...hijos) => { const e = Object.assign(document.createElement(tipo), datos); e.append(...hijos); return e; };
  const boton = (texto, accion, clase = '') => { const b = crear('button', { type: 'button', textContent: texto, className: clase }); b.addEventListener('click', accion); return b; };

  // ---------- Guardar ----------
  const direccion = id => new URL('ruta-guardada/' + id, location.href.split(/[?#]/)[0]).href;
  async function leerRutas() {
    const c = await caches.open(RUTAS);
    const todas = await Promise.all((await c.keys()).map(k => c.match(k).then(r => r.json()).catch(() => null)));
    rutas = todas.filter(Boolean).sort((a, b) => b.guardada - a.guardada);
  }
  const escribir = async r => (await caches.open(RUTAS)).put(direccion(r.id), new Response(JSON.stringify(r), { headers: { 'Content-Type': 'application/json' } }));

  function conLimite(promesa, ms) { return Promise.race([promesa, new Promise((_, no) => setTimeout(() => no(new Error('tiempo')), ms))]); }

  // La propia web también tiene que estar guardada, o sin cobertura no se abriría.
  async function webLista() {
    await conLimite(navigator.serviceWorker.ready, 20000);
    if (!await caches.match(new URL('./', location.href).href)) throw new Error('web');
  }

  async function bajarMapa(lista, signal, avance) {
    const c = await caches.open(MAPAS), tengo = new Set((await c.keys()).map(k => k.url));
    let pendientes = lista.filter(k => !tengo.has(URL_MAPA(k))), hechas = lista.length - pendientes.length, lleno = false;
    avance(hechas, lista.length);
    for (let vuelta = 0; vuelta < 3 && pendientes.length && !lleno; vuelta++) {
      if (vuelta) await new Promise(r => setTimeout(r, 2000 * vuelta));
      const cola = pendientes, mal = [];
      let i = 0;
      // De cuatro en cuatro, para no abusar de un servicio público.
      await Promise.all([1, 2, 3, 4].map(async () => {
        while (i < cola.length && !lleno && !signal.aborted) {
          const k = cola[i++];
          try {
            const r = await fetch(URL_MAPA(k), { signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]) });
            if (!r.ok || !/image/.test(r.headers.get('content-type'))) throw new Error(r.status);
            await c.put(URL_MAPA(k), r);
            avance(++hechas, lista.length);
          } catch (e) { if (e.name === 'QuotaExceededError') lleno = true; mal.push(k); }
        }
      }));
      if (signal.aborted) throw new DOMException('cancelado', 'AbortError');
      pendientes = mal;
    }
    return { faltan: pendientes.length, lleno };
  }

  async function guardar(datos) {
    if (guardando) return;
    const control = new AbortController(), antes = rutas.find(r => r.id === datos.id);
    guardando = { id: datos.id, control, texto: 'Preparando…' };
    mensaje = null;
    pintar();
    const decir = t => { if (guardando) { guardando.texto = t; for (const e of [$('g-progreso'), $('g-progreso-lista')]) if (e) e.textContent = t; } };
    try {
      navigator.storage?.persist?.().catch(() => {});
      await webLista();
      const { completar, ...ruta } = datos;
      if (completar) Object.assign(ruta, await completar());
      // Se apunta desde el principio: así, si se corta, se puede completar después.
      Object.assign(ruta, { guardada: antes ? antes.guardada : Date.now(), titulo: antes ? antes.titulo : ruta.titulo, completa: false, sinMapa: false });
      await escribir(ruta);
      const lista = Seguir.baldosas(ruta.coords);
      const { faltan, lleno } = await bajarMapa(lista, control.signal, (n, t) => decir(`Guardando el mapa… ${Math.floor(n / t * 100)} %. No cierres la web.`));
      ruta.completa = !faltan;
      ruta.titulo = (rutas.find(r => r.id === ruta.id) || ruta).titulo; // por si le han cambiado el nombre mientras tanto
      await escribir(ruta);
      mensaje = { id: ruta.id, mal: !!faltan, texto: lleno ? 'No queda sitio en este aparato. Borra alguna ruta guardada o libera espacio, y pulsa "Completar el mapa".'
        : faltan ? 'Se ha cortado y falta parte del mapa. Con buena conexión, pulsa "Completar el mapa".'
        : 'Guardada. Ya puedes seguirla sin cobertura.' + (ruta.cruces && ruta.zonas ? '' : ' No he podido comprobar todos los cruces de agua y carreteras: puede faltar algún aviso.') + (ruta.servicios ? '' : ' Va sin fuentes ni refugios: no los he podido cargar.') };
    } catch (e) {
      if (control.signal.aborted) { if (!antes) await quitar(datos.id); else if (antes.sinMapa) { await escribir({ ...antes, titulo: (rutas.find(r => r.id === antes.id) || antes).titulo }); await leerRutas(); await limpiarMapas(); } }
      else mensaje = { id: datos.id, mal: true, texto: 'No he podido guardarla. Comprueba tu conexión y vuelve a probar.' };
    }
    guardando = null;
    await leerRutas().catch(() => {});
    pintar();
  }

  async function quitar(id) {
    await (await caches.open(RUTAS)).delete(direccion(id));
    await leerRutas();
    await limpiarMapas();
  }
  // Solo se borran los trozos de mapa que no usa ninguna otra ruta.
  async function limpiarMapas() {
    const usados = new Set(rutas.filter(r => !r.sinMapa).flatMap(r => Seguir.baldosas(r.coords)).map(URL_MAPA)), c = await caches.open(MAPAS);
    for (const k of await c.keys()) if (!usados.has(k.url)) await c.delete(k);
  }

  // Guarda solo la ruta, sin el mapa: ocupa muy poco y es al momento.
  async function guardarSolo(datos) {
    const { completar, ...ruta } = datos;
    Object.assign(ruta, { guardada: Date.now(), completa: false, sinMapa: true });
    try {
      navigator.storage?.persist?.().catch(() => {});
      await escribir(ruta);
      await leerRutas();
      mensaje = { id: ruta.id, texto: 'Guardada en "Mis rutas". Para seguirla hace falta cobertura, si no guardas también el mapa.' };
    } catch { mensaje = { id: ruta.id, mal: true, texto: 'No he podido guardarla. Puede que no quede sitio en este aparato.' }; }
    pintar();
    // Los avisos de agua y carreteras y las fuentes se añaden cuando están, sin hacer esperar.
    completar().then(async extra => {
      const r = rutas.find(x => x.id === ruta.id);
      if (r && r.sinMapa && !(guardando && guardando.id === r.id)) await escribir(Object.assign(r, extra));
    }).catch(() => {});
  }

  // ---------- Pantalla de guardar ----------
  function pintar() {
    $('t-guardadas').textContent = rutas.length ? `Mis rutas (${rutas.length})` : 'Mis rutas';
    $('sin-guardadas').hidden = !!rutas.length;
    $('l-guardadas').replaceChildren(...rutas.map(r => {
      const ver = boton('Ver', () => { $('guardadas').open = false; app.ver(r); }, 'principal'), seguir = boton('Seguir', () => empezar(r)), borrar = boton('Borrar', async () => {
        if (!borrar.dataset.seguro) { borrar.dataset.seguro = 1; borrar.textContent = '¿Seguro? Borrar'; setTimeout(() => { delete borrar.dataset.seguro; borrar.textContent = 'Borrar'; }, 4000); return; }
        borrar.disabled = true;
        await quitar(r.id);
        if (mensaje && mensaje.id === r.id) mensaje = null;
        pintar();
      }, 'texto');
      ver.setAttribute('aria-label', 'Ver ' + r.titulo); seguir.setAttribute('aria-label', 'Seguir ' + r.titulo); borrar.setAttribute('aria-label', 'Borrar ' + r.titulo);
      borrar.disabled = !!guardando;
      const fila = crear('div', { className: 'g-botones' }, ver, seguir), bajando = !!guardando && guardando.id === r.id;
      const mas = crear('div', { className: 'g-mas' }, boton('Cambiar nombre', () => { editando = { id: r.id, texto: r.titulo }; pintar(); $('nombre-ruta').select(); }, 'texto'),
        ...(r.completa || bajando || !puede ? [] : [Object.assign(boton(r.sinMapa ? 'Guardar su mapa' : 'Completar el mapa', () => guardar(r), 'texto'), { disabled: !!guardando })]), borrar);
      const li = crear('li', {}, editando && editando.id === r.id ? cambiarNombre(r) : crear('strong', { textContent: r.titulo }),
        crear('small', { textContent: `${dist(r.distancia)} · ${Ruta.tiempoTexto(r.segundos)} · ${Math.round(r.subida)} m de subida · guardada el ${new Date(r.guardada).toLocaleDateString('es', { day: 'numeric', month: 'long' })}. ${r.completa ? 'Se puede usar sin cobertura.' : r.sinMapa ? 'Sin mapa guardado: necesita cobertura.' : 'Falta parte del mapa.'}` }), fila, mas);
      if (bajando) li.append(crear('p', { id: 'g-progreso-lista', className: 'nota', textContent: guardando.texto }), boton('Cancelar', () => guardando && guardando.control.abort(), 'texto'));
      else if (mensaje && mensaje.id === r.id && mensaje.mal) li.append(crear('p', { className: 'nota', textContent: mensaje.texto }));
      return li;
    }));

    const d = app.actual(), id = d && Seguir.clave(d.coords, d.modo), ya = rutas.find(r => r.id === id), esta = guardando && guardando.id === id;
    $('guardar').hidden = !puede || !!(ya && ya.completa) || !!esta;
    $('guardar').disabled = !!guardando;
    $('guardar').textContent = !ya ? 'Guardar para usar sin cobertura' : ya.sinMapa ? 'Guardar también su mapa' : 'Completar el mapa';
    $('guardar-solo').hidden = !puede || !!ya || !!esta;
    $('seguir-actual').hidden = !ya || !!esta;
    $('cancelar-guardar').hidden = !esta;
    const m = mensaje && mensaje.id === id ? mensaje : null;
    $('g-progreso').textContent = !puede ? '' : guardando ? guardando.texto : m ? m.texto : ya && ya.completa ? 'Guardada en este aparato, con su mapa.'
      : d && !faltaIcono ? `${ya ? 'Guardada en "Mis rutas". Con' : 'Para usarla sin cobertura se guarda también'} el mapa${ya ? ' ocupa' : ':'} unos ${mb(Seguir.bytes(Seguir.baldosas(d.coords)))}. Mejor con wifi.` : '';
    $('g-progreso').classList.toggle('error', !!(m && m.mal));
  }

  function cambiarNombre(r) {
    const campo = crear('input', { id: 'nombre-ruta', type: 'text', maxLength: 80, value: editando.texto, enterKeyHint: 'done' });
    campo.setAttribute('aria-label', 'Nombre de la ruta');
    campo.addEventListener('input', () => { editando.texto = campo.value; });
    campo.addEventListener('keydown', e => { if (e.key === 'Escape') { editando = null; pintar(); } });
    const f = crear('form', { className: 'nombre' }, campo, crear('button', { type: 'submit', textContent: 'Guardar' }));
    f.addEventListener('submit', async e => {
      e.preventDefault();
      const nuevo = campo.value.trim();
      editando = null;
      // Si se está guardando su mapa, el nombre se escribe también al acabar.
      if (nuevo) { r.titulo = nuevo; await escribir(r).catch(() => {}); }
      app.repintar(); pintar();
    });
    return f;
  }

  function pulsarGuardar(conMapa) {
    if (faltaIcono) {
      $('instalar').open = true;
      $('instalar').scrollIntoView({ block: 'start' });
      return;
    }
    const d = app.actual();
    if (!d) return;
    const id = Seguir.clave(d.coords, d.modo);
    if (conMapa) guardar({ ...d, id }); else guardarSolo({ ...d, id });
  }

  // ---------- Seguir ----------
  // Tres capas: donde no hay mapa detallado guardado se ve debajo el de menos detalle, ampliado.
  const capaMapa = (max, min) => L.tileLayer(URL_MAPA('{z}/{x}/{y}'), { maxNativeZoom: max, maxZoom: 19, minZoom: min, zIndex: max, attribution: 'Mapa © <a href="https://www.icgc.cat">ICGC</a> (CC BY) · Caminos © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' });
  const RECUERDO = 'siguiendo';
  const recordar = v => { try { v ? localStorage.setItem(RECUERDO, JSON.stringify(v)) : localStorage.removeItem(RECUERDO); } catch { /* sin memoria: solo se pierde el poder retomarla */ } };

  function empezar(ruta, antes = null) {
    if (viaje) return;
    const linea = Seguir.preparar(ruta.coords);
    viaje = { ruta, linea, antes, centrar: true, capas: L.layerGroup(), yo: L.layerGroup(), vigila: null, bloqueo: null, visto: false };
    document.body.classList.add('guiando');
    $('guia').hidden = false;
    $('g-titulo').textContent = ruta.titulo;
    app.apartar(true);
    const c = viaje.capas;
    [capaMapa(13, 14), capaMapa(15, 16), capaMapa(16, 7)].forEach(x => x.addTo(c));
    L.polyline(ruta.coords, { color: '#fff', weight: 11, opacity: 0.9, interactive: false }).addTo(c);
    for (const t of ruta.tramos) L.polyline(t.puntos, { color: colores[t.tipo], weight: 6, interactive: false }).addTo(c);
    for (const f of Seguir.flechas(linea, Math.max(350, linea.total / 40)))
      L.marker(f.p, { interactive: false, keyboard: false, icon: L.divIcon({ className: 'flecha', iconSize: [18, 18], html: `<svg viewBox="0 0 18 18" style="transform:rotate(${Math.round(f.giro)}deg)"><path d="M9 2 15 15 9 12 3 15Z"/></svg>` }) }).addTo(c);
    // Las rutas guardadas antes de existir el perfil no lo traen: se calcula con las alturas que sí tienen.
    viaje.perfil = ruta.perfil || Perfil.calcular(ruta, ruta.modo);
    $('g-grafico').hidden = !viaje.perfil;
    grafico.poner(viaje.perfil);
    grafico.marcar(null);
    viaje.avisos = [...(ruta.cruces ? ruta.cruces.agua.map(x => ({ ...x, texto: x.vado ? 'vado' : 'posible cruce de riera sin puente', color: '#005f9e' })) : []),
      ...(ruta.cruces ? ruta.cruces.rapidas.map(x => ({ ...x, texto: 'posible cruce de carretera rápida', color: '#b3001b' })) : [])].sort((a, b) => a.km - b.km);
    for (const x of viaje.avisos) L.circleMarker(x.p, { radius: 8, color: '#fff', weight: 2, fillColor: x.color, fillOpacity: 1 })
      .bindPopup(crear('span', { textContent: x.texto[0].toUpperCase() + x.texto.slice(1) + (x.nombre ? ': ' + x.nombre : '') + '.' })).addTo(c);
    for (const q of ruta.puntos) L.marker(q.p, { interactive: false, keyboard: false, icon: app.pin(q.letra) }).addTo(c);
    ponerServicios();
    c.addTo(mapa); viaje.yo.addTo(mapa);
    mapa.invalidateSize({ animate: false });
    mapa.fitBounds(L.latLngBounds(ruta.coords), { padding: [35, 45], animate: false });
    estado('Buscando tu posición…', 'Al aire libre puede tardar un minuto.');
    $('g-avance').textContent = `${dist(ruta.distancia)} en total · ${Ruta.tiempoTexto(ruta.segundos)}`;
    $('g-barra').style.width = '0'; $('g-proximo').textContent = '';
    $('g-subida').textContent = subidaDesde(0);
    $('g-agua').textContent = aguaDesde(0);
    ponerSenderos();
    $('g-centrar').hidden = true;
    recordar({ id: ruta.id, avance: antes ? antes.avance : null, hora: Date.now() });
    vigilar();
  }

  // Las rutas guardadas antes de tener fuentes las reciben la primera vez que se abren con conexión.
  function ponerServicios() {
    const v = viaje, r = v.ruta;
    if (r.servicios) return void [...r.servicios.agua, ...r.servicios.refugios].forEach(x => L.marker([x.punto[1], x.punto[2]], { keyboard: false, alt: Servicios.nombre(x.punto), icon: app.fuentes.icono(x.punto) }).bindPopup(() => app.fuentes.ficha(x.punto)).addTo(v.capas));
    if (navigator.onLine) app.fuentes.deRuta(r).then(() => {
      if (rutas.some(x => x.id === r.id)) escribir(r).catch(() => {});
      if (viaje === v) { ponerServicios(); $('g-agua').textContent = aguaDesde(v.avance || 0); }
    }).catch(() => {});
  }
  // Lo mismo con las rutas señalizadas. Las guardadas sin el detalle de los tramos no lo pueden saber.
  function ponerSenderos() {
    const v = viaje, r = v.ruta, trechos = r.trechos || r.detalle && r.detalle.trechos;
    $('g-sendero').textContent = v.avance == null ? '' : app.senales.frase(r, v.avance);
    if (r.senderos) return app.senales.rotulos(r, v.capas);
    if (!navigator.onLine || !trechos) return;
    app.senales.deRuta({ coords: r.coords, trechos }, r.modo).then(s => {
      r.senderos = s;
      if (rutas.some(x => x.id === r.id)) escribir(r).catch(() => {});
      if (viaje === v) ponerSenderos();
    }).catch(() => {});
  }
  // La próxima agua potable y el próximo refugio, a partir de los metros recorridos.
  function aguaDesde(d) {
    const s = viaje.ruta.servicios;
    if (!s) return '';
    const a = Servicios.proximo(s.agua, d, p => p[0] === 0), r = Servicios.proximo(s.refugios, d);
    const cual = x => `en ${dist(x.km - d)}${x.punto[3] ? ' (' + x.punto[3] + ')' : ''}`;
    return (a ? `Próxima agua potable ${cual(a)}.` : 'No consta más agua potable en la ruta.') + (r ? ` ${r.punto[0] === 5 ? 'Cobijo' : 'Refugio'} ${cual(r)}.` : '');
  }

  // La subida en la que estás o la próxima, a partir de los metros recorridos.
  function subidaDesde(d) {
    const p = viaje.perfil;
    if (!p) return '';
    const t = p.tramos.find(x => x.clase === 'sube' && x.fin > d + 50);
    if (!t) return p.tramos.some(x => x.clase === 'sube') ? 'Ya no quedan subidas largas.' : 'No hay subidas largas.';
    const dentro = t.inicio <= d + 50, h = dentro ? Math.round(Perfil.en(p, t.fin).altura - Perfil.en(p, d).altura) : t.desnivel;
    return dentro ? `Subida: faltan ${Math.max(0, h)} m de desnivel en ${dist(t.fin - d)}.` : `Próxima subida en ${dist(t.inicio - d)}: ${h} m de desnivel en ${dist(t.metros)}.`;
  }

  function estado(titulo, detalle, clase = '') {
    $('g-estado').className = 'g-estado ' + clase;
    if ($('g-frase').textContent !== titulo) $('g-frase').textContent = titulo; // solo si cambia, para no repetirlo en voz alta
    $('g-detalle').textContent = detalle || '';
  }

  function vigilar() {
    if (!viaje) return;
    if (!navigator.geolocation) return estado('Este navegador no puede dar tu posición.', 'Puedes ver la ruta en el mapa igualmente.', 'mal');
    if (viaje.vigila !== null) navigator.geolocation.clearWatch(viaje.vigila);
    viaje.vigila = navigator.geolocation.watchPosition(situar, e => {
      if (!viaje) return;
      if (e.code === 1) estado('No tengo permiso para ver tu posición.', esIphone ? 'En el iPhone: Ajustes, Privacidad y seguridad, Localización. Actívala y permite que esta web la use. Luego sal de la ruta y vuelve a entrar.' : 'Permite la ubicación para esta web en los ajustes del navegador. Luego sal de la ruta y vuelve a entrar.', 'mal');
      else if (!viaje.visto || Date.now() - viaje.visto > 60000) estado('No encuentro tu posición.', 'Sigo intentándolo. Entre paredes, árboles o rocas cuesta más.', 'mal');
    }, { enableHighAccuracy: true, maximumAge: 2000 });
    despierta();
  }
  // Mantiene la pantalla encendida, si el aparato deja: con ella apagada una web no recibe la posición.
  async function despierta() {
    const v = viaje;
    try {
      if (!navigator.wakeLock || v.bloqueo && !v.bloqueo.released) return;
      const b = await navigator.wakeLock.request('screen');
      if (viaje === v) v.bloqueo = b; else b.release();
    } catch { /* con poca batería puede negarse */ }
  }

  function situar(pos) {
    if (!viaje) return;
    const { linea, ruta } = viaje, { latitude, longitude, accuracy, heading, speed } = pos.coords, p = [latitude, longitude], hora = pos.timestamp || Date.now();
    viaje.visto = Date.now();
    const u = Seguir.ubicar(linea, p, viaje.antes, hora, ruta.modo === 'bici' ? 6 : 1.7), s = Seguir.situacion(u.metros, accuracy);
    viaje.yo.clearLayers();
    L.circle(p, { radius: accuracy, color: '#0b6bff', weight: 1, fillOpacity: 0.12, interactive: false }).addTo(viaje.yo);
    if (s === 'fuera') L.polyline([p, u.p], { color: '#111', weight: 3, dashArray: '3 8', interactive: false }).addTo(viaje.yo);
    const gira = heading != null && !isNaN(heading) && speed > 0.4;
    L.marker(p, { interactive: false, keyboard: false, zIndexOffset: 1000, icon: L.divIcon({ className: 'yo', iconSize: [34, 34], html: `<svg viewBox="0 0 34 34" style="transform:rotate(${gira ? Math.round(heading) : 0}deg)">${gira ? '<path d="M17 0 24 10H10Z"/>' : ''}<circle cx="17" cy="17" r="9"/></svg>` }) }).addTo(viaje.yo);
    viaje.p = p;

    if (s === 'dentro') {
      viaje.antes = { avance: u.avance, hora };
      if (!viaje.apuntado || hora - viaje.apuntado > 10000) { viaje.apuntado = hora; recordar({ id: ruta.id, avance: u.avance, hora }); }
      const queda = Math.max(0, linea.total - u.avance), parte = u.avance / linea.total;
      if (queda < 30 && parte > 0.9) estado('Has llegado al final de la ruta.', '', 'bien');
      else estado('Estás en la ruta.', '', 'bien');
      const d = parte * ruta.distancia, resta = viaje.perfil ? ruta.segundos - Perfil.en(viaje.perfil, d).tiempo : ruta.segundos * (1 - parte);
      $('g-avance').textContent = `Llevas ${dist(u.avance)} · quedan ${dist(queda)}, unos ${Ruta.tiempoTexto(resta)}`;
      grafico.marcar(d);
      $('g-subida').textContent = subidaDesde(d);
      $('g-agua').textContent = aguaDesde(viaje.avance = d);
      $('g-sendero').textContent = app.senales.frase(ruta, d);
      $('g-barra').style.width = parte * 100 + '%';
      const x = viaje.avisos.find(a => a.km > u.avance + 5);
      $('g-proximo').textContent = x ? `En ${dist(x.km - u.avance)}: ${x.texto}${x.nombre ? ' (' + x.nombre + ')' : ''}.` : '';
    } else {
      $('g-proximo').textContent = $('g-sendero').textContent = '';
      if (s === 'imprecisa') estado('Todavía no sé bien dónde estás.', `El error puede ser de ${dist(accuracy)}. Espera un poco a cielo abierto.${accuracy > 1000 && esIphone ? ' Comprueba que la localización exacta está activada en los ajustes.' : ''}`);
      else if (s === 'fuera') estado(`Estás fuera de la ruta, a ${dist(u.metros)}.`, 'La línea de puntos marca lo más cercano en línea recta, no un camino.', 'mal');
      else estado(`La ruta está a ${dist(u.metros)} de aquí.`, 'Cuando te acerques, verás por dónde vas.');
    }
    if (viaje.centrar && s !== 'lejos' && s !== 'imprecisa') {
      mapa.setView(p, viaje.acercado ? mapa.getZoom() : 15, { animate: false });
      viaje.acercado = true;
    }
    if (!viaje.centrar || s === 'lejos') $('g-centrar').hidden = false;
  }

  function salir() {
    if (!viaje) return;
    if (viaje.vigila !== null) navigator.geolocation.clearWatch(viaje.vigila);
    if (viaje.bloqueo) viaje.bloqueo.release().catch(() => {});
    viaje.capas.remove(); viaje.yo.remove();
    viaje = null;
    recordar(null);
    document.body.classList.remove('guiando');
    $('guia').hidden = $('g-centrar').hidden = true;
    app.apartar(false);
    mapa.invalidateSize({ animate: false });
    pintar();
  }

  $('g-salir').addEventListener('click', salir);
  $('g-centrar').addEventListener('click', () => {
    if (!viaje || !viaje.p) return;
    viaje.centrar = true;
    mapa.setView(viaje.p, Math.max(15, mapa.getZoom()));
    viaje.acercado = true;
    $('g-centrar').hidden = true;
  });
  mapa.on('dragstart', () => { if (viaje) { viaje.centrar = false; $('g-centrar').hidden = !viaje.p; } });
  // Al volver a encender la pantalla hay que pedir otra vez la posición: el iPhone la deja parada.
  document.addEventListener('visibilitychange', () => { if (viaje && document.visibilityState === 'visible') vigilar(); });
  new ResizeObserver(() => { if (viaje) mapa.invalidateSize({ animate: false }); }).observe($('mapa'));

  $('guardar').addEventListener('click', () => pulsarGuardar(true));
  $('guardar-solo').addEventListener('click', () => pulsarGuardar(false));
  $('cancelar-guardar').addEventListener('click', () => guardando && guardando.control.abort());
  $('seguir-actual').addEventListener('click', () => { const d = app.actual(), r = d && rutas.find(x => x.id === Seguir.clave(d.coords, d.modo)); if (r) empezar(r); });
  $('instalar').hidden = !puede || !faltaIcono;

  const conexion = () => {
    $('sin-red').hidden = navigator.onLine;
    $('sin-red').textContent = rutas.some(r => r.completa) ? 'No hay conexión. Puedes seguir las rutas que guardaste con su mapa.' : 'No hay conexión, y no hay rutas guardadas con su mapa en este aparato.';
    if (!navigator.onLine && rutas.length) $('guardadas').open = true;
  };
  addEventListener('online', conexion); addEventListener('offline', conexion);

  (async () => {
    if (puede) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
      await leerRutas().catch(() => {});
      // Si el móvil cerró la web a mitad de camino, se retoma donde estaba.
      let r = null;
      try { r = JSON.parse(localStorage.getItem(RECUERDO)); } catch { /* nada que retomar */ }
      const ruta = r && Date.now() - r.hora < 12 * 3600e3 && rutas.find(x => x.id === r.id);
      if (ruta && !app.hayEnlace()) empezar(ruta, r.avance == null ? null : { avance: r.avance, hora: r.hora });
    }
    conexion(); pintar();
  })();

  return { pintar, activa: () => !!viaje, titulo: id => (rutas.find(r => r.id === id) || {}).titulo };
};
