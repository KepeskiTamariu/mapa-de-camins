(() => {
  const BROUTER = 'https://brouter.de/brouter';
  const PERFIL = { pie: document.getElementById('perfil-pie').textContent, bici: document.getElementById('perfil-bici').textContent };
  const NIVELES = [0, 3, 2, 1]; // 0 = rápida, 3 = casi sin carretera
  const NOMBRE = { rapida: 'Rápida', equilibrada: 'Equilibrada', sin: 'Casi sin carretera', lluvia: 'Tras la lluvia' };
  const CATALUNYA = L.latLngBounds([40.45, 0.10], [42.95, 3.45]);
  const COLOR = { camino: '#1b5fc4', calle: '#5d6673', tranquila: '#ff6a55', trafico: '#b3001b' };
  const $ = id => document.getElementById(id);

  const mapa = L.map('mapa', { zoomControl: false, maxBounds: CATALUNYA.pad(0.15), minZoom: 7 }).setView([41.955, 2.31], 11);
  L.control.zoom({ position: 'topright', zoomInTitle: 'Acercar', zoomOutTitle: 'Alejar' }).addTo(mapa);
  L.control.scale({ imperial: false, position: 'topleft' }).addTo(mapa);
  mapa.attributionControl.setPrefix(false);
  const fondo = capaIcgc => L.tileLayer(`https://geoserveis.icgc.cat/servei/catalunya/mapa-base/wmts/${capaIcgc}/MON3857NW/{z}/{x}/{y}.png`, {
    maxZoom: 19, attribution: (capaIcgc === 'orto' ? 'Foto' : 'Mapa') + ' © <a href="https://www.icgc.cat">ICGC</a> (CC BY) · Caminos © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · Rutas: BRouter'
  }).on('tileerror', () => { $('aviso-mapa').hidden = !navigator.onLine; }).on('tileload', () => { $('aviso-mapa').hidden = true; });
  const capaMapa = fondo('topografic').addTo(mapa), capaFoto = fondo('orto');
  const capaAgua = L.tileLayer.wms('https://gis.miteco.gob.es/geoserver/agua/Zi_laminas_q100/wms', { layers: 'Zi_laminas_q100', format: 'image/png', transparent: true, opacity: 0.55, zIndex: 5, attribution: 'Zonas inundables © MITECO (CC BY)' });

  const CONFIANZA = [{ nombre: 'baja', color: '#7a1fa2' }, { nombre: 'media', color: '#d07a00' }, { nombre: 'alta', color: '#14804a' }];
  const MAX_PARADAS = 8;

  // Salida, paradas y llegada, en orden. Cada punto: { id, m (marcador), texto }.
  let puntos = [{ id: 'A' }, { id: 'B' }], activo = 'A', serie = 0;
  const buscarPunto = id => puntos.find(p => p.id === id);
  const puestos = () => puntos.filter(p => p.m);
  // En una ruta circular solo hay salida; los demás puntos se guardan aquí por si se vuelve atrás.
  let circular = false, guardados = [], hechas = [], tanda = 0, objetivo = null;
  const cuanto = { tiempo: 3, km: { pie: 10, bici: 30 } };
  let medida = 'tiempo';
  const completos = () => !!(puntos[0].m && puntos[puntos.length - 1].m);
  const letraDe = p => p.id === 'A' || p.id === 'B' ? p.id : String(puntos.indexOf(p));
  const nombreDe = p => p.id === 'A' ? 'la salida' : p.id === 'B' ? 'la llegada' : 'la parada ' + letraDe(p);
  let vista = 'carretera', foco = null, foto = false, dibujada = null;
  let capa = L.layerGroup().addTo(mapa);
  const idPerfil = {}, subida = {};
  let modo = 'pie', candidatas = [], elegida = 'sin', calculando = false, faltan = false, encuadrar = true;
  let abierta = null; // ruta guardada o recibida por enlace que se está mirando: { envio, titulo, ruta, origen, cambiada }
  let turno = 0, control = null, espera = null, ultimaBusqueda = 0;

  const esIphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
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
    $('anadir').hidden = circular || puntos.length - 2 >= MAX_PARADAS;
    $('anadir').textContent = puntos.length > 2 ? '+ Añadir otra parada' : '+ Añadir parada';
    $('volver').hidden = !puntos[0].m || !!puntos[puntos.length - 1].m;
    $('intercambiar').hidden = circular || !completos();
    $('salir-aqui').hidden = !!puntos[0].m && puntos[0].texto === Posicion.NOMBRE;
    marcar(activo);
  }

  // Textos que no son el nombre de un sitio: ni se buscan ni salen en los títulos.
  const anonimo = t => !t || t === 'Punto en el mapa' || t === Posicion.NOMBRE;
  const dibujoPin = p => pinDe(letraDe(p));
  const pinDe = letra => L.divIcon({ className: 'pin ' + (letra === 'B' ? 'pin-B' : letra === 'A' ? '' : 'pin-parada'), html: `<span><b>${letra}</b></span>`, iconSize: [36, 44], iconAnchor: [18, 43] });
  const siguiente = () => { const p = puntos.find(x => !x.m); return p ? p.id : null; };

  // Qué punto se coloca con el próximo toque en el mapa.
  function marcar(id) {
    activo = id;
    for (const f of document.querySelectorAll('#puntos form')) f.classList.toggle('activa', f.id === 'form-' + id);
    for (const l of ['A', 'B']) if ($('tocar-' + l)) $('tocar-' + l).setAttribute('aria-pressed', String(l === id));
    mapa.getContainer().classList.toggle('eligiendo', !!id);
    $('ayuda').textContent = id ? `Toca el mapa para poner ${nombreDe(buscarPunto(id))}, o búscala por su nombre.` : circular ? 'Arrastra la salida para cambiarla de sitio.' : 'Arrastra cualquier punto para cambiar la ruta.';
    $('buscar-vueltas').hidden = !circular;
  }
  function activar(id) { activo = id; pintarPuntos(); }

  function poner(id, lat, lon, nombre) {
    const p = buscarPunto(id);
    if (!p) return;
    if (!CATALUNYA.contains([lat, lon])) return estado('Ese punto queda fuera de Cataluña.', true);
    colocar(p, lat, lon, nombre);
    activar(siguiente());
    pedir();
  }
  function colocar(p, lat, lon, nombre) {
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
  }

  function estado(texto, error) {
    $('estado').textContent = texto || '';
    $('estado').classList.toggle('error', !!error);
    $('reintentar').hidden = true;
  }

  function limpiarRuta() { capa.clearLayers(); mapa.closePopup(); capaPunto.clearLayers(); if (paradas) paradas.olvidar(); dibujada = null; if (fuentes) fuentes.olvidar(); if (senales) senales.olvidar(); if (dormirEn) dormirEn.olvidar(); foco = null; $('resultado').hidden = true; ampliar(false); document.body.classList.remove('con-ruta'); }

  function pedir() {
    abierta = null;
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    reiniciar();
    if (!completos()) {
      subirPerfil(modo).catch(() => {});
      return estado('');
    }
    // Una ruta circular son muchos cálculos: solo se empieza al pulsar el botón.
    if (circular) { subirPerfil(modo).catch(() => {}); return estado(''); }
    estado('Calculando la primera ruta… puede tardar medio minuto.');
    espera = setTimeout(calcular, 500);
  }

  function reiniciar() {
    clearTimeout(espera);
    turno++;
    if (control) control.abort();
    lluvia = null; buscandoLluvia = false; textoLluvia = ''; candidatas = []; hechas = []; elegida = 'sin'; faltan = false; encuadrar = true; calculando = false;
    limpiarRuta();
    $('bloque-rodeo').hidden = circular || !!abierta;
    for (const id of ['t-copiar', 't-enlace']) decir(id, '');
    $('enlace-a-mano').hidden = true;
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
  async function pedirRuta(sitios, m, nivel, signal, extra = '') {
    let fallo;
    for (let intento = 0; intento < 3; intento++) {
      if (intento) await dormir(3000 * intento);
      if (signal.aborted) return {};
      try {
        await subirPerfil(m);
        const r = await fetch(`${BROUTER}?lonlats=${sitios.map(p => p.lng.toFixed(6) + ',' + p.lat.toFixed(6)).join('|')}&profile=${idPerfil[m]}&alternativeidx=0&format=geojson&profile:nivel=${nivel}${extra}`,
          { signal: AbortSignal.any([signal, AbortSignal.timeout(60000)]) });
        const texto = await r.text();
        let datos = null;
        try { datos = JSON.parse(texto); } catch { /* BRouter manda los errores como texto */ }
        if (r.ok && datos && datos.features) return { ruta: Ruta.interpretar(circular ? Vuelta.recortar(datos) : datos, m) };
        // Un 500 vacío es que el servicio ya ha borrado nuestras reglas: se envían otra vez.
        // 403, 429 y 503: el servicio, que es compartido, no admite más peticiones ahora.
        fallo = Ruta.explicarError(r.status === 500 && !texto.trim() ? 'profile' : [403, 429, 503].includes(r.status) ? 'watchdog' : texto);
        if (fallo.tipo === 'sin-camino' || fallo.tipo === 'sin-ruta') return { fallo };
        if (fallo.tipo === 'perfil') recordar(m, null);
      } catch (e) {
        if (signal.aborted) return {};
        fallo = e.name === 'TimeoutError' ? Ruta.explicarError('timeout')
          : { texto: 'No he podido conectar con el servicio de rutas: puede que esté saturado o que no tengas conexión. Espera un minuto y vuelve a probar.' };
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
      if (res.ruta) { res.ruta.nivel = nivel; candidatas.push(res.ruta); }
      else {
        fallo = res.fallo;
        faltan = true;
        if (fallo.tipo === 'sin-camino' || fallo.tipo === 'sin-ruta' || !candidatas.length) break;
      }
      // Lo señalizado puede alargar tanto la de menos carretera que se salga del rodeo: entonces se pide también sin esa preferencia.
      const rapida = candidatas.find(r => r.nivel === 0);
      if (nivel === 3 && res.ruta && rapida && res.ruta.segundos > rapida.segundos * (1 + Math.min(rodeo(), 0.3))) {
        pintar();
        const extra = '&profile:senal=0', otra = await pedirRuta(sitios, m, nivel, signal, extra);
        if (mio !== turno) return;
        // Su enlace va con puntos de guía, porque no se puede volver a pedir solo con el nivel.
        if (otra.ruta) candidatas.push(Object.assign(otra.ruta, { nivel, extra, guiada: true })); else faltan = true;
      }
      if (candidatas.length) pintar();
    }
    calculando = false;
    if (candidatas.length) pintar();
    else { estado(fallo.texto + (m === 'bici' && fallo.tipo === 'sin-ruta' ? ' A pie quizá sí se pueda.' : ''), true); $('reintentar').hidden = false; }
  }

  async function calcularVueltas(otra) {
    if (!puntos[0].m) { activar('A'); return estado('Primero pon la salida: tócala en el mapa o búscala por su nombre.', true); }
    tanda = otra ? tanda + 1 : 0;
    pedir();
    const mio = turno, m = modo, q = puntos[0].m.getLatLng();
    objetivo = { tipo: medida, valor: medida === 'tiempo' ? cuanto.tiempo : cuanto.km[m] };
    control = new AbortController();
    const { signal } = control;
    calculando = true;
    estado('Buscando rutas circulares… puede tardar un minuto o dos.');
    let fallo = null, seguidos = 0;
    for (let p; (p = Vuelta.siguiente(hechas, objetivo, m, tanda));) {
      const extra = `&engineMode=4&roundTripDistance=${p.radio}&roundTripStartDirection=${p.rumbo}`;
      const res = await pedirRuta([q], m, 3, signal, extra);
      if (mio !== turno) return;
      // Si el servicio deja de responder no es que no haya rutas: se insiste una vez y, si no, se dice.
      if (!res.ruta && !/^sin-/.test(res.fallo.tipo || '')) {
        fallo = res.fallo;
        if (++seguidos === 2) { faltan = true; break; }
        await dormir(5000);
        if (mio !== turno) return;
        continue;
      }
      if (res.ruta) { Object.assign(res.ruta, { nivel: 3, extra, vuelta: p, clase: `v${p.rumbo}-${p.radio}` }); seguidos = 0; }
      else { fallo = res.fallo; if (fallo.tipo === 'sin-camino' && !candidatas.length && hechas.length === 3) break; }
      hechas.push({ ...p, ruta: res.ruta || null });
      candidatas = hechas.map(h => h.ruta).filter(Boolean);
      if (seleccion()) pintar();
      else estado(`Buscando rutas circulares… (${hechas.length} probadas)`);
      await dormir(700); // sin apretar a un servicio gratuito
      if (mio !== turno) return;
    }
    calculando = false;
    if (seleccion()) return pintar();
    estado(!faltan && (candidatas.length || !fallo) ? 'No he encontrado ninguna ruta circular de esa medida desde aquí sin repetir mucho camino. Prueba con otra medida o mueve la salida.' : fallo.texto, true);
    $('reintentar').hidden = !fallo;
  }

  // Lo que se enseña: { rutas: [{ clase, ruta, nombre }], fuera, rapida }, o null si no hay nada.
  function seleccion() {
    if (abierta) return abierta.ruta && !abierta.ruta.prohibida ? { exactas: true, rutas: [{ clase: 'abierta', ruta: abierta.ruta, nombre: titulo() }] } : null;
    if (!circular) return Ruta.elegir(candidatas, rodeo(), modo);
    const { rutas, exactas } = Vuelta.elegir(hechas, objetivo, modo);
    return rutas.length ? { exactas, rutas: rutas.map(ruta => ({ clase: ruta.clase, ruta, nombre: `${Vuelta.dificultad(ruta, modo).nombre}, hacia el ${Vuelta.direccion(ruta)}` })) } : null;
  }
  const CORTE = 'El servicio de rutas ha dejado de responder antes de acabar. Puede haber más rutas: espera un minuto y vuelve a probar.';
  const medidaTexto = () => objetivo.tipo === 'tiempo' ? Ruta.tiempoTexto(objetivo.valor * 3600) : objetivo.valor + ' km';

  const rodeo = () => +$('rodeo').value / 100;
  function textoRodeo() {
    const v = +$('rodeo').value;
    const t = v ? `Hasta un ${v} % más de tiempo que la rápida` : 'Nada: solo la rápida';
    $('t-rodeo').textContent = t;
    $('rodeo').setAttribute('aria-valuetext', t);
  }

  function pintar() {
    const sel = seleccion();
    if (!sel) return estado('Las rutas encontradas pasan por algún tramo privado o prohibido, así que no las enseño. Prueba a mover un punto.', true);
    const { rutas, fuera, rapida } = sel;
    if (lluvia) rutas.push({ clase: 'lluvia', ruta: lluvia });
    const actual = rutas.find(x => x.clase === elegida) || rutas[circular ? 0 : rutas.length - 1];
    const ruta = actual.ruta;
    if (abierta) estado('');
    else if (circular) estado(calculando ? `Buscando más rutas circulares… (${hechas.length} probadas)` : faltan ? CORTE : '', !calculando && faltan);
    else estado(calculando ? `Buscando opciones con menos carretera… (${candidatas.filter(r => r.extra !== '&profile:senal=0').length} de ${NIVELES.length})` : faltan ? 'No he podido calcular todas las opciones. Puede faltar alguna.' : '');
    $('reintentar').hidden = calculando || !faltan;
    $('otras-vueltas').hidden = !circular || calculando || !!abierta;
    $('otras-opciones').hidden = circular || !abierta;

    // Mientras llegan vueltas nuevas y no se ha escogido ninguna, el mapa las sigue encuadrando.
    if (circular && elegida === 'sin' && ruta !== dibujada) encuadrar = true;
    if (ruta !== dibujada) { foco = null; mapa.closePopup(); }
    dibujada = ruta;
    otras = rutas.filter(x => x !== actual);
    // Con el cálculo en marcha solo se comprueba lo que se está mirando al acabar, para no pedir de más.
    if (!calculando && !ruta.analizada) analizar(ruta).then(() => { if (dibujada === ruta) pintar(); });
    dibujar();

    const dist = Ruta.distanciaTexto, avisos = [];
    const [baja, media, alta] = ruta.confianza;
    const l = luz(ruta), c = ruta.cruces, z = ruta.zonas;
    // En una ruta de varios días no tiene sentido decir que se llega de noche el primero.
    const varios = ruta.segundos > 12 * 3600 && dormirEn.etapas(ruta);
    if (l && l.tipo === 'noche' && !varios) avisos.push(`Posible llegada de noche: hacia las ${hora(l.llegada)}, y el sol se pone a las ${hora(l.pone)}. Irías a oscuras unos ${dist(ruta.distancia * l.parte)}.`);
    if (c && c.rapidas.length) avisos.push(c.rapidas.length === 1 ? `Posible cruce de una carretera rápida${c.rapidas[0].nombre ? ' (' + c.rapidas[0].nombre + ')' : ''}.` : `Posibles cruces de carreteras rápidas: ${c.rapidas.length}.`);
    if (c && c.agua.length) avisos.push(`${c.agua.length === 1 ? 'Un posible cruce' : c.agua.length + ' posibles cruces'} de riera sin puente. No cruces si baja agua con fuerza.`);
    if (ruta.metros.trafico > 0) avisos.push(`Hay ${dist(ruta.metros.trafico)} por carretera con posible tráfico.`);
    if (baja > 0) avisos.push(`Hay ${dist(baja)} de confianza baja. Míralos en la foto aérea antes de salir.`);
    if (ruta.desmontar > 0) avisos.push(`Hay ${dist(ruta.desmontar)} donde toca bajarse de la bici.`);
    if (ruta.tunel >= 100) avisos.push(`Hay ${dist(ruta.tunel)} de túneles. Lleva luz: alguno puede estar a oscuras.`);
    avisos.push(...paradas.avisos(), ...fuentes.avisos());
    if (l && l.tipo === 'madrugada') avisos.push(`Saldrías a oscuras: el sol sale a las ${hora(l.sale)}.`);
    if (l && l.tipo === 'justo') avisos.push(`Vas justo de luz: llegarías hacia las ${hora(l.llegada)} y el sol se pone a las ${hora(l.pone)}.`);
    if (z && z.some(x => x.q <= 100)) avisos.push(`Hay ${dist(z.filter(x => x.q <= 100).reduce((a, x) => a + x.metros, 0))} en zona inundable.`);
    if (ruta.analizada && (!c || !z)) avisos.push('No he podido comprobar todos los cruces de agua y carreteras, o las zonas inundables.');
    $('t-llegada').textContent = varios ? `Son ${Ruta.tiempoTexto(ruta.segundos)} de camino sin pausas: demasiado para un solo día.` : l ? `Llegarías hacia las ${hora(l.llegada)}, sin contar pausas.` : '';
    for (const p of puestos()) {
      const m = lejania(ruta, p.m.getLatLng()).metros;
      if (m > 500) avisos.unshift(`La ruta no llega hasta ${nombreDe(p)}: se queda a ${dist(m)}. No hay más camino en el mapa por el que se pueda pasar.`);
      else if (m > 100) avisos.push(`${nombreDe(p)[0].toUpperCase() + nombreDe(p).slice(1)} está a ${dist(m)} del camino más cercano por el que se puede pasar.`);
    }
    $('avisos').replaceChildren(...avisos.map(t => Object.assign(document.createElement('li'), { textContent: t })));

    const conFoco = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.clase : null;
    $('opciones').replaceChildren(...rutas.map(x => {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.clase = x.clase;
      b.setAttribute('aria-pressed', String(x === actual));
      const poner = (clase, texto) => { const e = document.createElement('span'); e.className = clase; e.textContent = texto; b.append(e); };
      poner('o-nombre', x.nombre || NOMBRE[x.clase]);
      poner('o-carretera', dist(x.ruta.carretera) + ' de carretera');
      const extra = rapida ? x.ruta.segundos - rapida.segundos : 0;
      poner('o-datos', `${Ruta.tiempoTexto(x.ruta.segundos)}${extra >= 150 ? ' (+' + Ruta.tiempoTexto(extra) + ')' : ''} · ${dist(x.ruta.distancia)} · ${Math.round(x.ruta.subida)} m de subida${x.ruta.confianza[0] >= 100 ? ' · ' + dist(x.ruta.confianza[0]) + ' de confianza baja' : ''}`);
      const senal = Ruta.senalizados(x.ruta, modo);
      if (senal >= 100) poner('o-datos', `${dist(senal)} por caminos señalizados`);
      if (circular) {
        const rep = Vuelta.repetido(x.ruta), { motivos } = Vuelta.dificultad(x.ruta, modo);
        poner('o-datos', `${mayuscula(motivos.join(' y '))} · ${rep >= 100 ? 'repite ' + dist(rep) + ' de camino' : 'casi sin repetir camino'}`);
      }
      else {
        const { nombre, motivos } = Vuelta.dificultad(x.ruta, modo);
        poner('o-datos', `Dificultad ${nombre.toLowerCase()}: ${motivos.join(' y ')}`);
      }
      b.addEventListener('click', () => escoger(x.clase));
      return b;
    }));
    if (conFoco) { const e = $('opciones').querySelector(`[data-clase="${conFoco}"]`); if (e) e.focus(); }

    let nota = '';
    if (abierta) nota = abierta.cambiada ? `El mapa ha cambiado desde que se creó esta ruta (medía ${dist(abierta.envio.metros)}): puede no ser exactamente la misma.` : abierta.origen === 'etapa' ? 'Una etapa de tu viaje. Aquí puedes guardarla con su mapa, seguirla o descargarla.' : abierta.origen === 'enlace' ? 'Ruta recibida por enlace.' : 'Ruta guardada en este aparato.';
    else if (circular) {
      const hay = new Set(rutas.map(x => Vuelta.dificultad(x.ruta, modo).nivel)), faltas = Vuelta.NOMBRES.filter((_, i) => !hay.has(i)).map(x => x.toLowerCase());
      if (!sel.exactas) nota = `${calculando || faltan ? 'De momento no hay' : 'No he encontrado'} ninguna que se ajuste bien a ${medidaTexto()}. Estas son las más cercanas.`;
      if (!calculando && !faltan && faltas.length) nota += ` No he encontrado ninguna ${faltas.join(' ni ')} en las que he probado desde aquí.`;
      if (!calculando) nota += ' La dificultad sale de la subida y del terreno, no de lo larga que es.';
      nota = nota.trim();
    } else if (!calculando) {
      if (fuera) nota = `Con ${Ruta.tiempoTexto(fuera.segundos - rapida.segundos)} más que la rápida, la carretera bajaría a ${dist(fuera.carretera)}. Sube el rodeo para verla.`;
      else if (rutas.length - !!lluvia === 1 && !faltan) nota = 'Las otras opciones salen casi iguales, no quitan carretera o la cambian por caminos dudosos, así que solo enseño una.';
      else if (rutas.length - !!lluvia === 2 && !faltan) nota = 'Solo hay dos opciones que se diferencien de verdad.';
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
    paradas.pintar();
    fuentes.pintar();
    senales.pintar();
    dormirEn.pintar();
    pintarCamas();
    pintarPerfil(ruta);
    pintarAgua(ruta);
    listar('revisar-baja', ruta, 0);
    listar('revisar-media', ruta, 1);
    $('sin-baja').hidden = baja > 0;
    $('mas-media').hidden = !media;
    $('resultado').hidden = false;
    document.body.classList.add('con-ruta');
    if (guia) guia.pintar();
    if (encuadrar && !(guia && guia.activa())) {
      encuadrar = false;
      encuadre(circular ? rutas.flatMap(x => x.ruta.coords) : ruta.coords);
    }
  }
  const limitesDe = coords => puestos().reduce((c, p) => c.extend(p.m.getLatLng()), L.latLngBounds(coords));
  function encuadre(coords) {
    const movil = matchMedia('(max-width: 759px)').matches;
    mapa.fitBounds(limitesDe(coords), { padding: movil ? [30, 45] : [60, 60] });
  }

  // ---------- Mapa completo e iconos ----------
  // Lo que se está mirando y cómo encajarlo; un viaje de varios días pone lo suyo.
  let enVista = () => ({ coords: dibujada && dibujada.coords, encajar: () => encuadre(dibujada.coords) });
  let altura = 0; // por dónde iba la lista de resultados, para volver al mismo sitio
  function ampliar(si) {
    const clases = document.body.classList, panel = document.querySelector('.panel');
    if (clases.contains('mapa-completo') === si) return;
    // Si se veía la ruta entera, se vuelve a encajar en el nuevo tamaño; si se había acercado el mapa, se respeta.
    const { coords, encajar } = enVista(), entera = coords && mapa.getBounds().contains(L.latLngBounds(coords));
    if (si) altura = panel.scrollTop;
    clases.toggle('mapa-completo', si);
    $('ampliar').textContent = si ? 'Minimizar' : 'Ampliar mapa';
    if (!si) panel.scrollTop = altura;
    mapa.invalidateSize({ animate: false });
    if (entera) encajar();
  }
  function menuIconos(si) { $('menu-iconos').hidden = !si; $('iconos').setAttribute('aria-expanded', String(si)); }
  // Esconder un tipo de icono solo cambia lo que se dibuja: las listas y los avisos siguen igual. Se recuerda en el aparato.
  let iconosPropios = null; // en un viaje las casillas mandan sobre sus propias capas y no tocan lo elegido para las rutas
  function verIcono(cual, si) {
    $('ver-' + cual).checked = si;
    document.body.classList.toggle('sin-' + cual, !si);
    try { si ? localStorage.removeItem('sin-' + cual) : localStorage.setItem('sin-' + cual, '1'); } catch { /* sin memoria: vale para esta vez */ }
  }

  let capaPunto = L.layerGroup().addTo(mapa);
  const grafico = Grafico($('p-grafico'), { alMirar: mirarPerfil });
  let posicion = null, guia = null, dormirEn = null, paradas = null, fuentes = null, senales = null, otras = [], lluvia = null, buscandoLluvia = false, textoLluvia = '';
  const MITECO = 'https://gis.miteco.gob.es/geoserver/agua/Zi_laminas_q';
  const cacheTeselas = new Map();

  function tesela(k) {
    if (!cacheTeselas.has(k)) {
      const [x, y] = k.split('/').map(Number);
      const pr = fetch(`https://geoserveis.icgc.cat/servei/catalunya/mapa-base2/vt/${Riesgos.Z}/${k}.pbf`, { signal: AbortSignal.timeout(20000) })
        .then(r => { if (r.status === 204) return []; if (!r.ok) throw new Error(r.status); return r.arrayBuffer().then(b => Riesgos.leerTesela(new Uint8Array(b), x, y, ['waterway', 'transportation'])); });
      pr.catch(() => cacheTeselas.delete(k));
      cacheTeselas.set(k, pr);
    }
    return cacheTeselas.get(k);
  }

  // Mira en el mapa del Ministerio qué parte de la ruta cae en zona inundable de cada periodo.
  async function inundables(ruta) {
    const lim = L.latLngBounds(ruta.coords).pad(0.03), [o, s, e, n] = [lim.getWest(), lim.getSouth(), lim.getEast(), lim.getNorth()];
    const mx = (e - o) * 83000, my = (n - s) * 111200, esc = Math.min(1 / 5, 2000 / Math.max(mx, my));
    const w = Math.max(64, Math.round(mx * esc)), h = Math.max(64, Math.round(my * esc));
    const mascaras = await Promise.all([10, 100, 500].map(async q => {
      const r = await fetch(`${MITECO}${q}/wms?service=WMS&version=1.1.1&request=GetMap&layers=Zi_laminas_q${q}&styles=&srs=EPSG:4326&bbox=${[o, s, e, n].map(v => v.toFixed(5))}&width=${w}&height=${h}&format=image/png&transparent=true`, { signal: AbortSignal.timeout(30000) });
      if (!r.ok || !/image/.test(r.headers.get('content-type'))) throw new Error('inundables');
      const im = await createImageBitmap(await r.blob()), c = Object.assign(document.createElement('canvas'), { width: w, height: h }), x = c.getContext('2d');
      x.drawImage(im, 0, 0);
      return { q, d: x.getImageData(0, 0, w, h).data };
    }));
    const nivel = p => {
      const i = (Math.min(h - 1, Math.floor((n - p[0]) / (n - s) * h)) * w + Math.min(w - 1, Math.floor((p[1] - o) / (e - o) * w))) * 4 + 3;
      const m = mascaras.find(k => k.d[i] > 0);
      return m ? m.q : 0;
    };
    return Riesgos.zonas(ruta, nivel);
  }

  // Cada parte guarda si se pudo comprobar: un fallo nunca se enseña como "no hay".
  function analizar(ruta) {
    ruta.analisis ??= (async () => {
      const [a, b] = await Promise.allSettled([Promise.all(Riesgos.teselas(ruta.coords).map(tesela)).then(x => Riesgos.cruces(ruta, x.flat())), inundables(ruta)]);
      ruta.cruces = a.status === 'fulfilled' ? a.value : ruta.cruces || null; // en una guardada puede haber lo de antes
      ruta.zonas = b.status === 'fulfilled' ? b.value : ruta.zonas || null;
      if (!ruta.cruces || !ruta.zonas) ruta.analisis = null; // se vuelve a intentar al escogerla de nuevo
      ruta.analizada = true;
    })();
    return ruta.analisis;
  }

  async function buscarLluvia() {
    const base = dibujada, mio = turno, m = modo;
    if (!base || buscandoLluvia || calculando) return;
    const sitios = puestos().map(p => p.m.getLatLng());
    buscandoLluvia = true; textoLluvia = 'Buscando una ruta con menos agua… puede tardar un minuto.'; pintar();
    // Primero, las rutas que ya tenemos: puede que alguna cruce menos agua.
    await Promise.all([base, ...candidatas].map(analizar));
    if (mio !== turno) return;
    const util = r => r.cruces && !r.prohibida, menos = (a, b) => Riesgos.riesgo(b) < Riesgos.riesgo(a) - 0.01 ? b : a;
    const pocaCarretera = r => r.carretera < base.carretera + 2000 && r.metros.trafico < base.metros.trafico + 1000;
    let mejor = base.cruces ? candidatas.filter(r => util(r) && pocaCarretera(r)).reduce(menos, base) : base, ultima = base, evitar = [], fallo = !base.cruces;
    for (let i = 0; i < 3 && !fallo && Riesgos.riesgo(mejor) && !(mejor !== base && !mejor.cruces.agua.length); i++) {
      const nuevos = Riesgos.nogos(ultima, sitios.map(p => [p.lat, p.lng])).filter(x => !evitar.some(y => Riesgos.metros(x.p, y.p) < 15));
      if (!nuevos.length) break;
      evitar = evitar.concat(nuevos).slice(0, 90);
      const res = await pedirRuta(sitios, m, base.nivel, control.signal, (base.extra || '') + '&profile:lluvia=1&nogos=' + evitar.map(x => `${x.p[1].toFixed(5)},${x.p[0].toFixed(5)},${x.radio},${x.peso}`).join('%7C'));
      if (mio !== turno) return;
      if (!res.ruta) { fallo = true; break; }
      ultima = res.ruta; ultima.nivel = base.nivel; ultima.guiada = true;
      await analizar(ultima);
      if (mio !== turno) return;
      if (!ultima.cruces) { fallo = true; break; }
      if (util(ultima) && pocaCarretera(ultima)) mejor = menos(mejor, ultima);
    }
    // Si no hay nada mejor sin añadir carretera, se ofrece lo que haya, diciendo cuánta tiene.
    if (mejor === base && base.cruces) mejor = [...candidatas, ultima].filter(util).reduce(menos, base);
    const masCarretera = pocaCarretera(mejor) ? '' : ` A cambio, tiene ${Ruta.distanciaTexto(mejor.carretera)} de carretera.`;
    buscandoLluvia = false;
    if (mejor !== base) {
      const visible = seleccion().rutas.find(x => x.ruta === mejor), q = mejor.cruces.agua.length;
      const cuantos = q ? q + (q === 1 ? ' posible cruce' : ' posibles cruces') + ' de riera' : 'sin cruces de riera conocidos';
      if (visible) { elegida = visible.clase; textoLluvia = `La ruta "${visible.nombre || NOMBRE[visible.clase]}" es la que menos agua cruza: ${cuantos}. La anterior tenía ${base.cruces.agua.length}.${masCarretera}`; }
      else { lluvia = mejor; elegida = 'lluvia'; textoLluvia = `He encontrado una ruta con menos agua: ${cuantos}. La anterior tenía ${base.cruces.agua.length}.${masCarretera}`; }
      encuadrar = true;
    } else if (fallo) textoLluvia = 'No he podido completar la búsqueda. Vuelve a probar en un momento.';
    else textoLluvia = Riesgos.riesgo(base) ? 'No he encontrado ninguna ruta con menos cruces de agua. Si ha llovido fuerte, mejor espera.' : 'Esta ruta no tiene cruces de riera sin puente ni zonas inundables conocidos.';
    pintar();
  }

  const hora = d => d.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
  function salidaElegida() { const d = new Date($('fecha').value + 'T' + ($('hora').value || '09:00')); return isNaN(d) ? null : d; }
  function luz(ruta) {
    const s = salidaElegida();
    return s && Sol.aviso(s, ruta.segundos, ...ruta.coords[ruta.coords.length - 1]);
  }

  const colocadas = () => puestos().map(p => { const q = p.m.getLatLng(); return { p: [q.lat, q.lng], texto: anonimo(p.texto) ? '' : p.texto, letra: letraDe(p), nombre: nombreDe(p).replace(/^la /, '').replace(/^./, c => c.toUpperCase()) }; });
  function tituloRuta(sinNombre) {
    const de = t => anonimo(t) ? '' : t, a = de(puntos[0].texto), b = de(puntos[puntos.length - 1].texto);
    return (circular ? `Ruta circular${a ? ' desde ' + a : ''}` : a && b ? `${a} - ${b}` : sinNombre) + (modo === 'bici' ? ' en bici' : ' a pie');
  }

  // El nombre que le haya puesto al guardarla, el que traía o el que sale de los puntos.
  const titulo = (sinNombre = 'Ruta') => dibujada && guia && guia.titulo(Seguir.clave(dibujada.coords, modo)) || (abierta ? abierta.titulo : '') || tituloRuta(sinNombre);
  const decir = (id, texto, mal) => { $(id).textContent = texto; $(id).classList.toggle('error', !!mal); };

  // ---------- Enlaces ----------
  function direccionEnlace() {
    const r = dibujada, puntosE = puestos().map(p => { const q = p.m.getLatLng(); return { p: [q.lat, q.lng], texto: anonimo(p.texto) ? '' : p.texto }; });
    const forma = r.guiada || circular && !r.vuelta ? { forma: 'guia' } : circular ? { forma: 'vuelta', ...r.vuelta } : { forma: 'puntos' };
    return location.href.split(/[?#]/)[0] + '#' + Enlace.crear({ modo, titulo: titulo(), nivel: r.nivel ?? 3, ...forma, metros: r.distancia, puntos: puntosE, guia: Enlace.guia(r.coords) });
  }
  async function copiarEnlace() {
    const url = direccionEnlace();
    try { await navigator.clipboard.writeText(url); decir('t-copiar', 'Enlace copiado. Pégalo donde quieras.'); }
    catch { decir('t-copiar', 'No he podido copiarlo. Cópialo tú de aquí:', true); $('enlace-a-mano').value = url; $('enlace-a-mano').hidden = false; $('enlace-a-mano').select(); }
  }
  async function enviarEnlace() {
    const r = dibujada;
    try { await navigator.share({ title: titulo(), text: `${titulo()}: ${Ruta.distanciaTexto(r.distancia)} y ${Math.round(r.subida)} m de subida.`, url: direccionEnlace() }); }
    catch (e) { if (e.name !== 'AbortError') copiarEnlace(); }
  }

  // Enseña una ruta concreta, guardada o recibida, con todo su detalle. Con "ruta" no hay que calcular nada.
  let pendiente = null;
  function abrir(nueva) {
    if (guia.activa()) { pendiente = nueva; return; } // mientras se sigue otra ruta, espera a que salga
    abierta = nueva;
    const { envio } = nueva;
    ponerModo(envio.modo);
    for (const p of [...puntos, ...guardados]) if (p.m) p.m.remove();
    ponerTipo(envio.puntos.length === 1);
    guardados = [];
    puntos = envio.puntos.map((x, i, l) => ({ id: !i ? 'A' : i === l.length - 1 ? 'B' : 'P' + (++serie) }));
    puntos.forEach((p, i) => colocar(p, ...envio.puntos[i].p, envio.puntos[i].texto));
    activar(null);
    reiniciar();
    if (nueva.ruta) { candidatas = [nueva.ruta]; pintar(); } else calcularAbierta();
  }
  async function calcularAbierta() {
    const mio = turno, una = abierta, { envio } = una, sitio = p => L.latLng(p[0], p[1]), extremos = envio.puntos.map(x => sitio(x.p));
    control = new AbortController();
    calculando = true;
    estado('Abriendo la ruta… puede tardar medio minuto.');
    const pide = async (sitios, extra = '') => { const res = await pedirRuta(sitios, modo, envio.nivel, control.signal, extra); if (res.ruta) Object.assign(res.ruta, { nivel: envio.nivel, extra }); return res; };
    const seCorta = res => !res.ruta && !/^sin-/.test(res.fallo.tipo || '');
    let res = {}, fallo = null;
    if (envio.forma !== 'guia') {
      res = await pide(extremos, envio.forma === 'vuelta' ? `&engineMode=4&roundTripDistance=${envio.radio}&roundTripStartDirection=${envio.rumbo}` : '');
      if (mio !== turno) return;
      if (res.ruta && envio.forma === 'vuelta') res.ruta.vuelta = { radio: envio.radio, rumbo: envio.rumbo };
      if (seCorta(res)) fallo = res.fallo;
    }
    // Si el mapa ha cambiado puede salir otra: entonces se rehace obligando a pasar por los puntos de guía.
    if (!fallo && !(res.ruta && Enlace.misma(res.ruta, envio))) {
      const otra = await pide([extremos[0], ...envio.guia.slice(1, -1).map(sitio), extremos[extremos.length - 1]]);
      if (mio !== turno) return;
      if (otra.ruta) { otra.ruta.guiada = true; una.cambiada = !Enlace.misma(otra.ruta, envio); res = otra; }
      else if (res.ruta) una.cambiada = true;
      else fallo = otra.fallo;
    }
    calculando = false;
    if (fallo) { estado('No he podido abrir la ruta. ' + fallo.texto, true); $('reintentar').hidden = false; return; }
    una.ruta = res.ruta;
    candidatas = [res.ruta];
    pintar();
  }
  // Devuelve si había un enlace de ruta en el texto.
  function abrirEnlace(texto, avisar) {
    const envio = Enlace.leer(texto);
    if (!envio) return false;
    if (envio.error) avisar(envio.error); else abrir({ envio, titulo: envio.titulo, origen: 'enlace' });
    return true;
  }
  const abrirDireccion = () => abrirEnlace(location.hash, t => estado(t, true));

  function verGuardada(r) {
    const envio = { modo: r.modo, titulo: r.titulo, nivel: 3, forma: 'guia', metros: r.distancia, puntos: r.puntos.map(x => ({ p: x.p, texto: x.texto || '' })), guia: Enlace.guia(r.coords) };
    // Las guardadas antes de poder volver a verlas no traen el detalle: se calculan otra vez.
    const { coords, alturas, tramos, distancia, subida, segundos, perfil, cruces, zonas, servicios, senderos } = r;
    const ruta = r.detalle && { coords, alturas, tramos, distancia, subida, segundos, perfil, ...r.detalle, cruces, zonas, servicios, senderos, analizada: !!(cruces && zonas) };
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    abrir({ envio, titulo: r.titulo, origen: 'guardada', ruta });
  }

  async function descargar() {
    const ruta = dibujada;
    if (!ruta) return;
    const marcas = colocadas();
    if (ruta.cruces) {
      for (const x of ruta.cruces.agua) marcas.push({ p: x.p, nombre: 'Posible cruce de agua' + (x.nombre ? ': ' + x.nombre : '') });
      for (const x of ruta.cruces.rapidas) marcas.push({ p: x.p, nombre: 'Posible cruce de carretera rápida' + (x.nombre ? ': ' + x.nombre : '') });
    }
    if (ruta.servicios) for (const x of [...ruta.servicios.agua, ...ruta.servicios.refugios]) marcas.push({ p: [x.punto[1], x.punto[2]], nombre: `${Servicios.nombre(x.punto)} (${Servicios.CLASES[x.punto[0]].detalle.split('.')[0].toLowerCase()})` });
    const nombre = titulo('Mapa de camins'), archivo = (nombre.normalize('NFD').replace(/[^\w -]/g, '').replace(/[ -]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'ruta') + '.gpx';
    return entregar(new File([Ruta.gpx(ruta, nombre, marcas, modo)], archivo, { type: 'application/gpx+xml' }));
  }
  async function entregar(contenido) {
    // En el iPhone el archivo se ofrece directamente a las demás aplicaciones, o para guardarlo en Archivos.
    if (esIphone && navigator.canShare && navigator.canShare({ files: [contenido] }))
      try { return await navigator.share({ files: [contenido] }); } catch (e) { if (e.name === 'AbortError') return; }
    const url = URL.createObjectURL(contenido);
    const e = Object.assign(document.createElement('a'), { href: url, download: contenido.name });
    document.body.append(e); e.click(); e.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  // ---------- Perfil de desnivel ----------
  const mayuscula = t => t.replace(/^./, c => c.toUpperCase());
  const porCien = c => Math.round(Math.abs(c) * 100) + '\u00a0%';
  const perfilDe = r => r.perfil === undefined ? r.perfil = Perfil.calcular(r, modo) : r.perfil;
  const sitiosDe = r => r.sitios ??= Perfil.situar(r.coords, r.distancia);
  const muestra = color => Object.assign(document.createElement('i'), { style: 'background:' + color });

  function mirarPerfil(d) {
    capaPunto.clearLayers();
    const caja = $('p-grafico'), p = dibujada && perfilDe(dibujada);
    let texto = 'Pasa el dedo o el ratón por el dibujo para ver cada punto, también en el mapa.';
    if (d != null && p) {
      const q = Perfil.en(p, d), c = Math.round(q.cuesta * 100);
      texto = `${enKm(d)} · ${Math.round(q.altura)} m de altura · ${c > 1 ? 'sube un ' + c + ' %' : c < -1 ? 'baja un ' + -c + ' %' : 'llano'}${q.firme ? ' · ' + Perfil.FIRMES[q.firme].nombre.toLowerCase() : ''}${q.tiempo >= 150 ? ' · a ' + Ruta.tiempoTexto(q.tiempo) + ' de la salida' : ''}`;
      L.circleMarker(sitiosDe(dibujada).punto(d), { radius: 8, color: '#111', weight: 2, fillColor: '#ffe14d', fillOpacity: 1, interactive: false }).addTo(capaPunto);
    }
    caja.setAttribute('aria-valuenow', ((d || 0) / 1000).toFixed(1));
    caja.setAttribute('aria-valuetext', d == null ? 'Usa las flechas para recorrer la ruta' : texto);
    $('p-lectura').textContent = texto;
    $('p-lectura').classList.toggle('activa', d != null);
  }

  function pintarPerfil(ruta) {
    const p = perfilDe(ruta), dist = Ruta.distanciaTexto;
    $('perfil').hidden = $('con-desnivel').hidden = !p;
    $('sin-desnivel').hidden = !!p;
    grafico.poner(p);
    if (!p) return;
    const { nombre } = Vuelta.dificultad(ruta, modo);
    $('p-grafico').setAttribute('aria-valuemax', (p.distancia / 1000).toFixed(1));
    $('p-resumen').textContent = `Dificultad ${nombre.toLowerCase()}. Sube ${Math.round(ruta.subida)} m y baja ${Math.round(Ruta.bajada(ruta))} m, entre ${Math.round(p.min)} y ${Math.round(p.max)} m de altura.`;
    const suma = (lista, v) => lista.reduce((a, x) => a + (x.valor === v ? x.hasta - x.desde : 0), 0);
    const cuestas = Perfil.porCuesta(p), firmes = Perfil.porFirme(p);
    const fila = (color, texto, m) => {
      const tr = document.createElement('tr'), a = document.createElement('td'), b = document.createElement('td');
      a.append(Object.assign(document.createElement('span'), { className: 'raya', style: 'background:' + color }), texto);
      b.textContent = dist(m); tr.append(a, b);
      return tr;
    };
    const filasC = Perfil.CUESTAS.map((c, i) => ({ ...c, m: suma(cuestas, i) })), filasF = Object.entries(Perfil.FIRMES).map(([k, f]) => ({ ...f, m: suma(firmes, k) })).filter(f => f.m);
    $('d-cuestas').replaceChildren(...filasC.map(c => fila(c.color, c.nombre, c.m)));
    $('d-firmes').replaceChildren(...filasF.map(f => fila(f.color, f.nombre, f.m)));
    const chapa = (color, texto) => { const s = document.createElement('span'); s.append(muestra(color), texto); return s; };
    const titulo = t => Object.assign(document.createElement('b'), { textContent: t });
    $('p-leyenda').replaceChildren(titulo('Cuesta'), ...filasC.map((c, i) => chapa(c.color, ['suave o bajada', '5-10 %', '10-15 %', 'más del 15 %'][i])), titulo('Firme (franja de abajo)'), ...filasF.map(f => chapa(f.color, f.nombre)));
    $('l-tramos').replaceChildren(...p.tramos.map(t => {
      const altibajos = t.sube >= 40 && t.baja >= 40;
      const que = t.clase === 'sube' ? `sube ${t.desnivel} m` : t.clase === 'baja' ? `baja ${-t.desnivel} m` : altibajos ? `altibajos: sube ${t.sube} m y baja ${t.baja} m` : 'casi llano';
      const cuesta = t.clase === 'llano' ? '' : ` · ${porCien(t.media)} de media${Math.abs(t.maxima) - Math.abs(t.media) >= 0.02 ? ', hasta un ' + porCien(t.maxima) : ''}`;
      const pisa = t.firmes.filter(([, m], i) => !i || m >= t.metros * 0.15).map(([k, m]) => `${Perfil.FIRMES[k].nombre.toLowerCase()}${t.firmes.length > 1 ? ' ' + dist(m) : ''}`).join(', ');
      const li = filaLista(`${enKm(t.inicio)} · ${que.replace(/ m\b/g, '\u00a0m')}`, `${dist(t.metros)} · ${Ruta.tiempoTexto(t.segundos)}${cuesta}. ${mayuscula(pisa)}.`, { inicio: t.inicio, metros: t.metros, puntos: sitiosDe(ruta).trozo(t.inicio, t.fin) }, 'desnivel');
      return li;
    }));
    $('d-criterio').textContent = `La dificultad (${nombre.toLowerCase()}) es una orientación propia, no oficial: cuenta la subida${modo === 'pie' ? ', la bajada' : ''} y el terreno, no lo larga que es la ruta.`;
  }

  const sitioEn = x => ({ inicio: x.km, metros: 0, puntos: [x.p, x.p] });
  function filaLista(titulo, detalle, zona, v) {
    const b = Object.assign(document.createElement('button'), { type: 'button' });
    b.append(Object.assign(document.createElement('strong'), { textContent: titulo }), Object.assign(document.createElement('small'), { textContent: detalle }));
    b.addEventListener('click', () => irA(zona, v));
    const li = document.createElement('li');
    li.append(b);
    return li;
  }
  function irA(zona, v) {
    foco = zona; vista = v;
    ponerFoto(v !== 'desnivel'); ponerVista();
    mapa.fitBounds(L.latLngBounds(zona.puntos), { maxZoom: 18, padding: [50, 50] });
  }
  const enKm = m => 'Km ' + (m / 1000).toFixed(1).replace('.', ',');

  function pintarAgua(ruta) {
    const c = ruta.cruces, z = ruta.zonas, listo = ruta.analizada, espera = 'Comprobando…', mal = 'No se ha podido comprobar ahora. No des por hecho que no hay.';
    const nada = 'No consta ninguno en los mapas. Puede haber alguno sin dibujar.';
    $('t-agua').textContent = !listo ? espera : !c ? mal : c.agua.length ? '' : nada;
    $('l-agua').replaceChildren(...(c ? c.agua : []).map(x => filaLista(`${enKm(x.km)} · ${x.nombre || 'Riera sin nombre'}`,
      x.vado ? (x.vado === 'stepping_stones' ? 'Se cruza por piedras.' : 'Vado: se cruza por el agua.') : 'Posible cruce sin puente en el mapa.', sitioEn(x), 'agua')));
    $('d-bajo').hidden = !(c && c.bajo.length);
    if (c) $('l-bajo').replaceChildren(...c.bajo.map(x => filaLista(`${enKm(x.km)} · ${x.nombre || 'Riera sin nombre'}`, 'Pasa por debajo, por un puente o un tubo.', sitioEn(x), 'agua')));
    $('t-zonas').textContent = !listo ? espera : !z ? mal : z.length ? '' : nada.replace('ninguno', 'ninguna').replace('alguno', 'alguna');
    $('l-zonas').replaceChildren(...(z || []).map(x => filaLista(`${enKm(x.inicio)} · ${Ruta.distanciaTexto(x.metros)}`,
      { 10: 'Se inunda con frecuencia (de media, cada 10 años).', 100: 'Se inunda alguna vez (de media, cada 100 años).', 500: 'Se inunda rara vez (de media, cada 500 años).' }[x.q], x, 'agua')));
    $('t-rapidas').textContent = !listo ? espera : !c ? mal : c.rapidas.length ? '' : 'No consta ninguno en el mapa.';
    $('l-rapidas').replaceChildren(...(c ? c.rapidas : []).map(x => filaLista(`${enKm(x.km)} · ${x.nombre || 'Carretera'}`, 'Posible cruce a nivel. Míralo en la foto.', sitioEn(x), 'carretera')));
    $('lluvia').hidden = circular && !ruta.extra; // sin saber cómo se pidió la vuelta no se le puede buscar alternativa
    $('lluvia').disabled = buscandoLluvia || calculando;
    $('t-lluvia').textContent = textoLluvia;
  }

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
      : vista === 'desnivel' && perfilDe(ruta) ? Perfil.porCuesta(perfilDe(ruta)).map(r => ({ puntos: sitiosDe(ruta).trozo(r.desde, r.hasta), color: Perfil.CUESTAS[r.valor].color, peso: 6 }))
      : vista === 'agua' ? [{ puntos: ruta.coords, color: '#4d5762', peso: 5 }, ...(ruta.zonas || []).map(x => ({ puntos: x.puntos, color: x.q === 10 ? '#005f9e' : '#0a9bd8', peso: 8 }))]
      : ruta.tramos.map(t => ({ puntos: t.puntos, color: COLOR[t.tipo], peso: t.tipo === 'trafico' ? 7 : 5 }));
    for (const l of lineas)
      L.polyline(l.puntos, { color: l.color, weight: foto ? 3 : l.peso, dashArray: l.dash, lineCap: l.dash ? 'butt' : 'round', interactive: false }).addTo(capa);
    const marca = (x, color) => L.circleMarker(x.p, { radius: 6, color: '#fff', weight: 2, fillColor: color, fillOpacity: 1, interactive: false }).addTo(capa);
    if (ruta.cruces && vista === 'agua') ruta.cruces.agua.forEach(x => marca(x, '#005f9e'));
    if (ruta.cruces && vista === 'carretera') ruta.cruces.rapidas.forEach(x => marca(x, '#b3001b'));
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
        const linea = Seguir.preparar(ruta.coords), t = senales.en(ruta, Seguir.ubicar(linea, [e.latlng.lat, e.latlng.lng]).avance * ruta.distancia / (linea.total || 1));
        if (t) caja.append(Object.assign(document.createElement('p'), { textContent: `Aquí vas por: ${[t.nombre, ...t.tambien.slice(0, 2)].join(', ')}.` }));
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
        irA(g, 'confianza');
      });
      const li = document.createElement('li');
      li.append(b);
      return li;
    }));
  }

  function ponerVista() {
    for (const v of ['carretera', 'confianza', 'agua', 'desnivel']) {
      $('vista-' + v).setAttribute('aria-pressed', String(v === vista));
      $('panel-' + v).hidden = v !== vista;
    }
    if (vista === 'agua') capaAgua.addTo(mapa); else capaAgua.remove();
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
    if (anonimo(q)) return;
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
          if (circular || !completos()) mapa.setView([+s.lat, +s.lon], 14);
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

  mapa.on('click', e => { if (activo && !guia.activa()) poner(activo, e.latlng.lat, e.latlng.lng); });
  $('reintentar').addEventListener('click', () => abierta ? abrir({ ...abierta, ruta: null, cambiada: false }) : circular ? calcularVueltas() : pedir());
  $('rodeo').addEventListener('input', () => { textoRodeo(); if (candidatas.length) pintar(); });
  for (const m of ['pie', 'bici']) $('modo-' + m).addEventListener('click', () => {
    if (modo === m) return;
    ponerModo(m);
    pedir();
  });
  function ponerModo(m) {
    modo = m;
    for (const x of ['pie', 'bici']) $('modo-' + x).setAttribute('aria-pressed', String(x === m));
    textoCuanto();
  }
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
  // Control de cuánto: horas o kilómetros, con topes que BRouter puede calcular.
  function textoCuanto() {
    const t = medida === 'tiempo', r = $('cuanto');
    [r.min, r.max, r.step] = t ? [1, 8, 0.5] : modo === 'bici' ? [10, 80, 5] : [3, 30, 1];
    r.value = t ? cuanto.tiempo : cuanto.km[modo];
    $('l-cuanto').textContent = t ? 'Tiempo que tengo, sin pausas' : 'Kilómetros que quiero hacer';
    $('t-cuanto').textContent = t ? Ruta.tiempoTexto(cuanto.tiempo * 3600) : cuanto.km[modo] + ' km';
    r.setAttribute('aria-valuetext', $('t-cuanto').textContent);
    for (const [id, si] of [['por-tiempo', t], ['por-km', !t]]) $(id).setAttribute('aria-pressed', String(si));
  }
  $('cuanto').addEventListener('input', () => {
    if (medida === 'tiempo') cuanto.tiempo = +$('cuanto').value; else cuanto.km[modo] = +$('cuanto').value;
    textoCuanto();
    if (hechas.length || calculando) pedir();
  });
  for (const [id, m] of [['por-tiempo', 'tiempo'], ['por-km', 'km']]) $(id).addEventListener('click', () => {
    if (medida === m) return;
    medida = m; textoCuanto(); pedir();
  });
  for (const [id, si] of [['tipo-ida', false], ['tipo-vuelta', true]]) $(id).addEventListener('click', () => {
    if (circular === si) return;
    circular = si;
    if (si) {
      guardados = puntos.slice(1);
      for (const p of guardados) if (p.m) p.m.remove();
      puntos = [puntos[0]];
    } else {
      puntos = [puntos[0], ...(guardados.length ? guardados : [{ id: 'B' }])];
      for (const p of puntos) if (p.m) p.m.addTo(mapa);
      guardados = [];
    }
    ponerTipo(si);
    activar(siguiente());
    pedir();
  });
  function ponerTipo(si) {
    circular = si;
    $('tipo-ida').setAttribute('aria-pressed', String(!si));
    $('tipo-vuelta').setAttribute('aria-pressed', String(si));
    $('medida').hidden = !si;
  }
  $('otras-opciones').addEventListener('click', pedir);
  $('enviar').hidden = !navigator.share;
  $('enviar').addEventListener('click', enviarEnlace);
  $('copiar').addEventListener('click', copiarEnlace);
  $('f-enlace').addEventListener('submit', e => {
    e.preventDefault();
    const t = $('enlace').value.trim();
    if (!t) return;
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    if (!abrirEnlace(t, x => decir('t-enlace', x, true))) return decir('t-enlace', 'Ahí no veo ningún enlace de ruta. Cópialo entero, desde https hasta el final.', true);
    if (abierta && !abierta.ruta) { $('enlace').value = ''; $('guardadas').open = false; }
  });
  $('buscar-vueltas').addEventListener('click', () => calcularVueltas());
  $('otras-vueltas').addEventListener('click', () => calcularVueltas(true));
  $('foto').addEventListener('click', () => ponerFoto(!foto));
  $('ampliar').addEventListener('click', () => ampliar(!document.body.classList.contains('mapa-completo')));
  $('iconos').addEventListener('click', () => menuIconos($('menu-iconos').hidden));
  mapa.on('popupopen', () => menuIconos(false));
  document.addEventListener('keydown', e => { if (e.key !== 'Escape') return; if (!$('menu-iconos').hidden) menuIconos(false); else ampliar(false); });
  const pintarCamas = () => { if (!iconosPropios) dormirEn.mostrarCamas($('ver-camas').checked && dibujada ? [dibujada] : [], modo, $('ver-agua').checked); };
  function iconosElegidos() {
    for (const cual of ['agua', 'nombres', 'dias']) {
      let oculto = false;
      try { oculto = !!localStorage.getItem('sin-' + cual); } catch { /* se ven */ }
      verIcono(cual, !oculto);
    }
    // Los alojamientos, al revés: solo salen si se piden.
    $('ver-camas').checked = false;
    try { $('ver-camas').checked = !!localStorage.getItem('con-camas'); } catch { /* escondidos */ }
  }
  iconosElegidos();
  for (const cual of ['agua', 'nombres', 'dias']) {
    $('ver-' + cual).addEventListener('change', e => { if (iconosPropios) return iconosPropios(); verIcono(cual, e.target.checked); if (cual === 'agua' && !e.target.checked) fuentes.mostrar(false); });
  }
  $('ver-agua').addEventListener('change', () => { if (!iconosPropios) pintarCamas(); });
  $('ver-camas').addEventListener('change', e => {
    if (iconosPropios) return iconosPropios();
    try { e.target.checked ? localStorage.setItem('con-camas', '1') : localStorage.removeItem('con-camas'); } catch { /* vale para esta vez */ }
    pintarCamas();
  });
  $('fuentes').addEventListener('change', e => { if (e.target.checked && !iconosPropios) verIcono('agua', true); });
  for (const v of ['carretera', 'confianza', 'agua', 'desnivel']) $('vista-' + v).addEventListener('click', () => { vista = v; ponerVista(); });
  $('borrar').addEventListener('click', () => {
    for (const p of puntos) if (p.m) p.m.remove();
    puntos = circular ? [{ id: 'A' }] : [{ id: 'A' }, { id: 'B' }];
    guardados = [];
    pedir();
    activar('A');
  });
  $('lluvia').addEventListener('click', buscarLluvia);
  $('gpx').addEventListener('click', descargar);
  const manana = new Date(Date.now() + 86400000);
  $('fecha').value = [manana.getFullYear(), manana.getMonth() + 1, manana.getDate()].map(n => String(n).padStart(2, '0')).join('-');
  for (const id of ['fecha', 'hora']) $(id).addEventListener('input', () => { if (candidatas.length) pintar(); });
  paradas = Paradas({
    mapa, poner, salida: salidaElegida,
    puntoDe(id) { const p = buscarPunto(id), q = p && p.m && p.m.getLatLng(); return q ? [q.lat, q.lng] : null; },
    actual: () => ({ circular, segundos: dibujada && dibujada.segundos }),
    alCargar() { if (dibujada) pintar(); }
  });
  // Añade una parada en el sitio del recorrido que le toca.
  function pasarPor(lat, lon, nombre) {
    const linea = dibujada && Seguir.preparar(dibujada.coords), km = p => Seguir.ubicar(linea, p).avance;
    let k = puntos.length - 1;
    if (linea) { const d = km([lat, lon]), j = puntos.findIndex((p, i) => i && i < k && p.m && km([p.m.getLatLng().lat, p.m.getLatLng().lng]) > d); if (j > 0) k = j; }
    const p = { id: 'P' + (++serie) };
    puntos.splice(k, 0, p);
    poner(p.id, lat, lon, nombre);
  }
  fuentes = Fuentes({
    mapa, actual: () => dibujada,
    // Qué se puede hacer con una fuente o un refugio según lo que ya hay puesto.
    usos() {
      if (circular) return [['Empezar y acabar aquí', (...x) => poner('A', ...x)]];
      if (completos()) return puntos.length - 2 < MAX_PARADAS ? [['Pasar por aquí', pasarPor]] : [];
      return [['Empezar aquí', (...x) => poner('A', ...x)], ['Acabar aquí', (...x) => poner('B', ...x)]];
    },
    alCargar() { if (dibujada) pintar(); }
  });
  const alPunto = id => (...x) => poner(id, ...x);
  posicion = Posicion({
    mapa, limites: CATALUNYA, esIphone, salirDesde: alPunto('A'),
    usos: () => circular ? [['Empezar y acabar aquí', alPunto('A')]]
      : [['Empezar aquí', alPunto('A')], ['Acabar aquí', alPunto('B')], ...(completos() && puntos.length - 2 < MAX_PARADAS ? [['Pasar por aquí', pasarPor]] : [])]
  });
  senales = Senales({
    mapa, actual: () => dibujada, modo: () => modo,
    mirar(t) {
      foco = { puntos: sitiosDe(dibujada).trozo(t.inicio, t.inicio + t.metros) };
      ponerFoto(false);
      mapa.fitBounds(L.latLngBounds(foco.puntos), { maxZoom: 17, padding: [50, 50] });
    },
    alCargar() { if (dibujada) pintar(); }
  });
  dormirEn = Dormir({
    mapa, actual: () => dibujada, modo: () => modo, situar: sitiosDe,
    tiempo: r => { const p = perfilDe(r); return p ? d => Perfil.en(p, d).tiempo : d => r.segundos * d / r.distancia; },
    alCargar() { if (dibujada) pintar(); }
  });
  guia = Guia({
    ver: verGuardada, repintar() { if (dibujada && !guia.activa()) pintar(); }, hayEnlace: () => { const e = Enlace.leer(location.hash); return !!e && !e.error; },
    mapa, fuentes, senales, colores: COLOR, pin: pinDe,
    // La ruta que se está mirando, con lo justo para guardarla.
    actual() {
      const r = dibujada;
      if (!r) return null;
      const { coords, alturas, tramos, distancia, subida, segundos } = r, datos = { titulo: titulo(), modo, perfil: perfilDe(r), puntos: colocadas(), coords, alturas, tramos, distancia, subida, segundos };
      const { metros, trechos, partes, confianza, desmontar, tunel, carretera, nivel, extra, vuelta, guiada } = r;
      datos.detalle = { metros, trechos, partes, confianza, desmontar, tunel, carretera, nivel, extra, vuelta, guiada };
      datos.completar = async () => { await Promise.all([analizar(r), fuentes.deRuta(r).catch(() => {}), senales.deRuta(r, datos.modo).catch(() => {})]); return { cruces: r.cruces, zonas: r.zonas, servicios: r.servicios, senderos: r.senderos }; };
      return datos;
    },
    // Quita o devuelve al mapa lo que se estaba planificando.
    apartar(si) {
      mapa.closePopup();
      const poner = x => si ? x.remove() : x.addTo(mapa);
      poner(capa); capaPunto.clearLayers(); puestos().forEach(p => poner(p.m)); poner(foto ? capaFoto : capaMapa);
      if (vista === 'agua') poner(capaAgua);
      posicion.ocultar(si); paradas.ocultar(si); fuentes.ocultar(si); senales.ocultar(si); dormirEn.ocultar(si);
      $('aviso-mapa').hidden = true;
      if (!si && pendiente) { const x = pendiente; pendiente = null; setTimeout(() => abrir(x)); }
    }
  });
  textoRodeo();
  textoCuanto();
  activar('A');
  /*CIRCULAR*/
  addEventListener('hashchange', abrirDireccion);
  if (!abrirDireccion()) subirPerfil(modo).catch(() => {});
})();
