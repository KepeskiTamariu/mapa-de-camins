// ---------- Viajes de varios días ----------
    // Va dentro de circular.js. La línea de tiempo pasa de horas a días; con días se calculan etapas entre sitios donde dormir.
    const DIAS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 17, 21, 25, 30, 37, 45, 52, 60], LINEA = [...Array.from({ length: 15 }, (_, i) => ({ horas: 1 + i / 2 })), ...DIAS.map(d => ({ dias: d }))];
    const RITMO = { tiempo: { pie: [2, 10, 0.5], bici: [2, 10, 0.5] }, km: { pie: [6, 40, 1], bici: [15, 150, 5] } };
    const pasos = { dias: 0, medida: 'tiempo', tiempo: { pie: 6, bici: 6 }, km: { pie: 20, bici: 60 } }; // dias 0 = una vuelta de horas
    const FECHA = { weekday: 'short', day: 'numeric', month: 'short' }, enFecha = (f, o = FECHA) => new Date(f + 'T12:00').toLocaleDateString('es', o);
    const VIAJES = 'viajes-v1', dist = Ruta.distanciaTexto, COLORES = ['#1b5fc4', '#7a1fa2'];
    let viaje = null, capaViaje = L.layerGroup(), mirando = null, mesVisto = null, eligiendo = null, viajes = [];
    const limite = () => ({ tipo: pasos.medida, valor: pasos[pasos.medida][modo] });
    const alDia = l => l.tipo === 'tiempo' ? Ruta.tiempoTexto(l.valor * 3600) : l.valor + ' km';
    const casaDe = v => v.texto || 'la salida', sitioDe = (v, s) => s ? s[2] : casaDe(v);

    // ---------- La línea, el ritmo y el calendario ----------
    function marcarDias() {
      const n = pasos.dias, h = $('e-horas');
      let i = LINEA.findIndex(x => n ? x.dias >= n : x.horas >= cuanto.tiempo);
      if (i < 0) i = LINEA.length - 1;
      h.value = i;
      h.style.setProperty('--lleno', `calc(17px + (100% - 34px) * ${i / (LINEA.length - 1)})`);
      if (n) { $('e-t-horas').textContent = Viaje.cuantosDias(n); h.setAttribute('aria-valuetext', Viaje.cuantosDias(n)); }
      $('e-dias').hidden = !n;
      $('e-mas').hidden = !!n;
      $('e-buscar').textContent = n ? 'Preparar el viaje' : 'Buscar rutas';
      $('e-volver-viaje').hidden = !(viaje && viaje.etapas.length);
      if (!n) return;
      const [min, max, paso] = RITMO[pasos.medida][modo], v = pasos[pasos.medida][modo], r = $('e-ritmo');
      [r.min, r.max, r.step] = [min, max, paso];
      r.value = v;
      r.style.setProperty('--lleno', `calc(17px + (100% - 34px) * ${(v - min) / (max - min)})`);
      $('l-ritmo').textContent = modo === 'bici' ? '¿Cuánto pedaleas al día?' : '¿Cuánto caminas al día?';
      $('e-t-ritmo').textContent = alDia(limite());
      r.setAttribute('aria-valuetext', alDia(limite()));
      $('r-horas').setAttribute('aria-pressed', String(pasos.medida === 'tiempo'));
      $('r-km').setAttribute('aria-pressed', String(pasos.medida === 'km'));
      const f = $('fecha').value;
      $('e-calendario').textContent = f ? `Del ${enFecha(f)} al ${enFecha(Viaje.dia(f, n - 1))}` : 'Elegir las fechas';
      pintarMes();
    }
    marcarEntrada = envolver(marcarEntrada, marcarDias);
    $('e-horas').addEventListener('input', () => { eligiendo = null; const x = LINEA[+$('e-horas').value]; pasos.dias = x.dias || 0; if (x.horas) { cuanto.tiempo = x.horas; textoCuanto(); } if (hechas.length || calculando) pedir(); marcarEntrada(); });
    $('e-ritmo').addEventListener('input', () => { pasos[pasos.medida][modo] = +$('e-ritmo').value; marcarEntrada(); });
    for (const [id, t] of [['r-horas', 'tiempo'], ['r-km', 'km']]) $(id).addEventListener('click', () => { pasos.medida = t; marcarEntrada(); });
    $('e-calendario').addEventListener('click', () => {
      const abre = $('e-mes').hidden;
      $('e-mes').hidden = !abre;
      $('e-calendario').setAttribute('aria-expanded', String(abre));
      mesVisto = ($('fecha').value || Viaje.dia(new Date().toISOString().slice(0, 10), 1)).slice(0, 7);
      eligiendo = null;
      pintarMes();
    });
    const hoy = () => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(x => String(x).padStart(2, '0')).join('-'); };
    function pintarMes() {
      if ($('e-mes').hidden) return;
      const primero = mesVisto + '-01', hueco = (new Date(primero + 'T12:00').getDay() + 6) % 7, [a, m] = mesVisto.split('-').map(Number), largo = new Date(a, m, 0).getDate();
      const desde = eligiendo || $('fecha').value, hasta = eligiendo ? eligiendo : Viaje.dia(desde, pasos.dias - 1), foco = document.activeElement && document.activeElement.dataset.dia;
      const mover = (n, texto, etiqueta) => { const b = crear('button', { type: 'button', className: 'icono', textContent: texto }); b.setAttribute('aria-label', etiqueta); b.addEventListener('click', () => { const d = new Date(a, m - 1 + n, 1, 12); mesVisto = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; pintarMes(); }); return b; };
      const atras = mover(-1, '‹', 'Mes anterior'); atras.disabled = mesVisto <= hoy().slice(0, 7);
      const dias = Array.from({ length: largo }, (_, i) => {
        const f = `${mesVisto}-${String(i + 1).padStart(2, '0')}`, b = crear('button', { type: 'button', textContent: i + 1, className: f === desde || f === hasta ? 'punta' : f > desde && f < hasta ? 'medio' : '' });
        b.dataset.dia = f;
        b.setAttribute('aria-label', enFecha(f, { weekday: 'long', day: 'numeric', month: 'long' }));
        b.setAttribute('aria-pressed', String(f >= desde && f <= hasta));
        b.disabled = f < hoy() || !!eligiendo && f > Viaje.dia(eligiendo, Viaje.MAX_DIAS - 1);
        if (!i) b.style.gridColumnStart = hueco + 1;
        b.addEventListener('click', () => {
          if (!eligiendo || f <= eligiendo) { eligiendo = f; return pintarMes(); }
          $('fecha').value = eligiendo; pasos.dias = Viaje.diasEntre(eligiendo, f); eligiendo = null;
          marcarEntrada();
        });
        return b;
      });
      $('e-mes').replaceChildren(crear('p', { className: 'nota', textContent: eligiendo ? 'Ahora toca el día que vuelves.' : 'Toca el día que sales y luego el día que vuelves.' }),
        crear('div', { className: 'mes-cabeza' }, atras, crear('strong', { textContent: enFecha(primero, { month: 'long', year: 'numeric' }) }), mover(1, '›', 'Mes siguiente')),
        crear('div', { className: 'mes' }, ...'LMXJVSD'.split('').map(x => crear('span', { textContent: x })), ...dias));
      if (foco) { const b = $('e-mes').querySelector(`[data-dia="${foco}"]`); if (b) b.focus(); }
    }

    // ---------- Calcular ----------
    async function lanzarViaje(otra) {
      const q = salida().m.getLatLng();
      if (viaje && viaje.control) viaje.control.abort();
      const v = viaje = { dias: pasos.dias, limite: limite(), modo, origen: [q.lat, q.lng], texto: anonimo(salida().texto) ? '' : salida().texto, fecha: $('fecha').value || hoy(), etapas: [], faltan: null,
        tanda: otra ? otra.tanda + 1 : 0, planes: otra ? otra.planes : null };
      pantalla('viaje');
      mapa.setView(q, 11, { animate: false });
      pintarViaje();
      await seguirViaje(v);
    }
    async function seguirViaje(v) {
      v.control = new AbortController();
      const { signal } = v.control, vivo = () => viaje === v && !signal.aborted;
      v.calculando = true; v.error = '';
      pintarViaje();
      try {
        const { sitios } = await dormirEn.cargar();
        if (!v.planes) {
          await dormir(30); // que se vea el aviso antes de ponerse a repartir
          v.planes = Viaje.repartir({ sitios, origen: v.origen, dias: v.dias, limite: v.limite, modo: v.modo });
        }
        if (!vivo()) return;
        if (!v.planes.length) { v.error = 'No encuentro bastantes sitios donde dormir a esa distancia unos de otros desde aquí. Prueba con otras horas al día o con otra salida.'; v.sinArreglo = true; }
        else {
          const plan = v.planes[v.tanda % v.planes.length];
          v.previstos = plan.noches.length + 1;
          const pide = async pts => {
            const r = await pedirRuta(pts.map(p => ({ lat: p[0], lng: p[1] })), v.modo, 3, signal);
            if (r.ruta) Object.assign(r.ruta, { nivel: 3, extra: '' });
            if (!signal.aborted) await dormir(500); // sin apretar a un servicio gratuito
            return r;
          };
          const r = await Viaje.calcular({ sitios, origen: v.origen, plan, hechas: v.etapas, faltan: v.faltan, limite: v.limite, modo: v.modo, pedir: pide, seguir: vivo, alCambiar(etapas, faltan) { v.etapas = etapas.slice(); v.faltan = faltan; if (vivo()) pintarViaje(); } });
          if (!vivo()) return;
          v.etapas = r.etapas;
          if (r.fallo) v.error = /^sin-/.test(r.fallo.tipo || '') ? 'No encuentro paso para acabar esta vuelta. Prueba con otro viaje distinto.' : 'El servicio de rutas ha dejado de responder. Lo que ya está se queda: espera un minuto y pulsa "Seguir calculando".';
          if (r.fallo && /^sin-/.test(r.fallo.tipo || '')) v.sinArreglo = true;
        }
      } catch { if (vivo()) v.error = 'No he podido cargar los sitios donde dormir. Comprueba tu conexión y vuelve a probar.'; }
      if (viaje !== v) return;
      v.calculando = false;
      v.acabado = !v.error && !signal.aborted;
      pintarViaje();
    }

    // ---------- Ver el viaje ----------
    const nieve = (e, f) => { const alto = e.ruta.alturas.reduce((a, h) => h > a ? h : a, 0), mes = +f.slice(5, 7); return alto >= (mes === 11 || mes === 5 ? 2000 : 1500) && (mes >= 11 || mes <= 5) ? alto : 0; };
    function camino(e) { return `${sitioDe(viaje, e.desde[2] ? e.desde : null)} → ${sitioDe(viaje, e.fin)}`; }
    function pintarViaje() {
      const v = viaje;
      if (!v) return;
      const n = v.etapas.length, t = Viaje.totales(v.etapas), faltan = v.previstos && v.previstos < v.dias;
      $('v-estado').textContent = v.error || (v.calculando ? n ? `Calculando las etapas… ${n} de ${v.previstos}` : 'Buscando dónde dormir cada noche…' : v.acabado ? '' : 'Lo has parado a medias.');
      $('v-estado').classList.toggle('error', !!v.error);
      $('v-parar').hidden = !v.calculando;
      $('v-seguir').hidden = v.calculando || v.acabado || !!v.sinArreglo;
      $('v-seguir').textContent = n ? 'Seguir calculando' : 'Volver a probar';
      $('v-otra').hidden = v.calculando || !(v.planes && v.planes.length > 1);
      $('v-acabado').hidden = !v.acabado;
      $('v-total').textContent = n ? `${v.acabado ? 'En total' : 'De momento'}: ${dist(t.distancia)}, ${Math.round(t.subida)} m de subida y ${dist(t.carretera)} de carretera.` : '';
      const avisos = [], largas = v.etapas.map((e, i) => [e, i + 1]).filter(([e]) => Viaje.mide(e.ruta, v.limite) > v.limite.valor * 1.1).map(x => x[1]);
      const lista = l => (l.length === 1 ? 'el día ' : 'los días ') + l.join(', ').replace(/, (\d+)$/, ' y $1');
      if (faltan) avisos.push(`Desde aquí me salen ${v.previstos} días sin repetir zona, no ${v.dias}. Con menos ${v.limite.tipo === 'km' ? 'kilómetros' : 'horas'} al día salen más.`);
      if (largas.length) avisos.push(`Más de ${alDia(v.limite)} ${lista(largas)}: no he encontrado dónde parar antes.`);
      const sin = v.etapas.map((e, i) => e.fin && !e.fin[4] ? i + 1 : 0).filter(Boolean);
      if (sin.length) avisos.push(`No consta dónde dormir al acabar ${lista(sin)}.`);
      const frio = v.etapas.map((e, i) => nieve(e, Viaje.dia(v.fecha, i)) ? i + 1 : 0).filter(Boolean);
      if (frio.length) avisos.push(`Posible nieve o hielo ${lista(frio)}: en esas fechas pasas por encima de 1.500 m. Mira el tiempo y el parte de nieve antes de salir.`);
      $('v-avisos').replaceChildren(...avisos.map(x => crear('li', { textContent: x })));
      $('v-etapas').replaceChildren(...v.etapas.map((e, i) => {
        const r = e.ruta, ver = crear('button', { type: 'button', textContent: 'Ver etapa' });
        ver.setAttribute('aria-label', `Ver la etapa del día ${i + 1}`);
        ver.addEventListener('click', () => verEtapa(i));
        const li = crear('li', { id: 'v-dia-' + (i + 1) }, crear('div', { className: 'v-linea' }, crear('span', { className: 'v-num', textContent: `Día ${i + 1} · ${enFecha(Viaje.dia(v.fecha, i))}` }), ver),
          crear('strong', { textContent: camino(e) }),
          crear('small', { textContent: `${Ruta.tiempoTexto(r.segundos)} · ${dist(r.distancia)} · ${Math.round(r.subida)} m de subida · ${dist(r.carretera)} de carretera · dificultad ${Vuelta.dificultad(r, v.modo).nombre.toLowerCase()}` }));
        li.querySelector('.v-num').style.setProperty('--color', COLORES[i % 2]);
        if (e.fin) li.append(crear('details', {}, crear('summary', { textContent: e.fin[4] ? `Dónde dormir (${e.fin[4]})` : 'No consta dónde dormir' }), dormirEn.camas(e.fin)));
        return li;
      }));
      $('v-nota').textContent = v.guardado ? 'Guardado en este aparato, en "Mis rutas".' : '';
      $('v-guardar').hidden = !('caches' in window) || !!v.guardado;
      dibujarViaje();
    }
    // ---------- Iconos del viaje ----------
    // Agua y nombres empiezan escondidos: de un viaje largo salen cientos y taparían las etapas. Se recuerda en el aparato; lo de dónde dormir vale igual para las rutas y las etapas.
    const capaIconos = L.layerGroup(), ICONOS = { agua: false, nombres: false, dias: true, camas: false };
    let vez = 0;
    const casillas = () => Object.keys(ICONOS).filter(k => $('ver-' + k).checked);
    function iconosViaje(si) {
      if (si === !!iconosPropios) return;
      vez++;
      capaIconos.clearLayers();
      decirIconos('');
      if (!si) { iconosPropios = null; dormirEn.mostrarCamas([]); capaIconos.remove(); cuerpo.remove('con-viaje'); return iconosElegidos(); }
      cuerpo.remove('sin-agua', 'sin-nombres', 'sin-dias');
      for (const k in ICONOS) { let v = null; try { v = k === 'camas' ? localStorage.getItem('con-camas') : localStorage.getItem('viaje-' + k); } catch { /* lo de siempre */ } $('ver-' + k).checked = v ? v === '1' : ICONOS[k]; }
      capaIconos.addTo(mapa);
      iconosPropios = () => { for (const k in ICONOS) try { const si = $('ver-' + k).checked ? '1' : '0'; if (k !== 'camas') localStorage.setItem('viaje-' + k, si); else if (si === '1') localStorage.setItem('con-camas', si); else localStorage.removeItem('con-camas'); } catch { /* vale para esta vez */ } dibujarViaje(); };
    }
    const decirIconos = t => { $('aviso-viaje').textContent = t; $('aviso-viaje').hidden = !t; };
    async function pintarIconos() {
      const v = viaje, yo = ++vez, ver = casillas(), agua = ver.includes('agua'), nombres = ver.includes('nombres'), sirve = () => yo === vez && viaje === v && !!iconosPropios;
      dormirEn.mostrarCamas(ver.includes('camas') ? v.etapas.map(e => e.ruta) : [], v.modo, agua);
      if (!agua && !nombres) { capaIconos.clearLayers(); return decirIconos(''); }
      const etapas = v.etapas.slice(), faltan = etapas.filter(e => agua && !e.ruta.servicios || nombres && !e.ruta.senderos);
      let mal = false;
      if (faltan.length) decirIconos('Cargando los iconos…');
      for (const { ruta } of faltan) {
        const r = await Promise.allSettled([agua && fuentes.deRuta(ruta), nombres && senales.deRuta(ruta, v.modo)]);
        mal ||= r.some(x => x.status === 'rejected');
        await dormir(0); // para no dejar parado el mapa en los viajes largos
        if (!sirve()) return;
      }
      if (faltan.length && ver.includes('camas')) dormirEn.mostrarCamas(etapas.map(e => e.ruta), v.modo, agua); // ya se sabe qué refugios no repetir
      decirIconos(mal ? 'No he podido cargar todos los iconos. Desmarca y marca la casilla para volver a probar.' : '');
      // De lejos se taparían unos a otros: se enseñan los que caben, y más al acercar el mapa.
      capaIconos.clearLayers();
      const puestos = [], cabe = (p, x, y) => { const q = mapa.latLngToLayerPoint(p); if (puestos.some(w => Math.abs(w.x - q.x) < (w.a + x) / 2 && Math.abs(w.y - q.y) < (w.b + y) / 2)) return false; puestos.push({ x: q.x, y: q.y, a: x, b: y }); return true; };
      if (nombres) for (const { ruta } of etapas) if (ruta.senderos) { const g = L.layerGroup(); senales.rotulos(ruta, g); g.eachLayer(m => { if (cabe(m.getLatLng(), 120, 26)) m.addTo(capaIconos); }); }
      if (agua) {
        const todos = etapas.flatMap(({ ruta: { servicios: s } }) => s ? [...s.refugios, ...s.agua].map(x => x.punto) : []);
        for (const p of [3, 4, 0, 5, 1, 2].flatMap(c => todos.filter(q => q[0] === c))) if (cabe([p[1], p[2]], 28, 28))
          L.marker([p[1], p[2]], { title: Servicios.nombre(p), alt: Servicios.nombre(p), zIndexOffset: -1000, icon: fuentes.icono(p) }).bindPopup(() => fuentes.ficha(p), { maxWidth: 250, autoPanPaddingTopLeft: [12, 12], autoPanPaddingBottomRight: [60, 12] }).addTo(capaIconos);
      }
    }
    mapa.on('zoomend', () => { if (iconosPropios && viaje) pintarIconos(); });
    const enVistaRuta = enVista;
    enVista = () => cuerpo.contains('viaje') ? { coords: viaje.etapas.flatMap(e => e.ruta.coords), encajar: encuadrarViaje } : enVistaRuta();

    function dibujarViaje() {
      const v = viaje;
      capaViaje.clearLayers();
      if (!v || !cuerpo.contains('viaje')) return;
      const pin = (p, texto, clase, abre) => L.marker(p, { keyboard: false, title: texto, icon: L.divIcon({ className: 'pin ' + clase, html: `<span><b>${texto}</b></span>`, iconSize: [36, 44], iconAnchor: [18, 43], popupAnchor: [0, -38] }) }).bindPopup(abre, { maxWidth: 250, autoPanPaddingTopLeft: [12, 12], autoPanPaddingBottomRight: [60, 12] }).addTo(capaViaje);
      const ficha = i => () => {
        const e = v.etapas[i], b = crear('button', { type: 'button', textContent: 'Ver etapa' });
        b.addEventListener('click', () => verEtapa(i));
        return crear('div', {}, crear('strong', { textContent: `Día ${i + 1}: ${camino(e)}` }), crear('p', { textContent: `${Ruta.tiempoTexto(e.ruta.segundos)} · ${dist(e.ruta.distancia)}` }), crear('div', { className: 'pt-usar' }, b));
      };
      v.etapas.forEach((e, i) => L.polyline(e.ruta.coords, { color: '#fff', weight: 9, opacity: 0.9, interactive: false }).addTo(capaViaje));
      v.etapas.forEach((e, i) => L.polyline(e.ruta.coords, { color: COLORES[i % 2], weight: 5 }).bindPopup(ficha(i), { maxWidth: 250, autoPanPaddingTopLeft: [12, 12], autoPanPaddingBottomRight: [60, 12] }).addTo(capaViaje));
      cuerpo.toggle('con-viaje', !!v.etapas.length);
      if ($('ver-dias').checked) v.etapas.forEach((e, i) => { if (e.fin) pin([e.fin[0], e.fin[1]], i + 1, 'pin-noche', () => crear('div', { className: 'pt-ficha' }, crear('strong', { textContent: `Noche ${i + 1}: ${e.fin[2]}` }), dormirEn.camas(e.fin))); });
      pin(v.origen, 'A', '', () => crear('strong', { textContent: 'Salida y llegada' }));
      pintarIconos();
      if (v.etapas.length !== v.encuadradas) { v.encuadradas = v.etapas.length; if (v.etapas.length) encuadrarViaje(); }
    }
    const encuadrarViaje = () => mapa.invalidateSize({ animate: false }).fitBounds(L.latLngBounds(viaje.etapas.flatMap(e => [e.ruta.coords[0], ...e.ruta.coords.filter((_, k) => k % 20 === 0)]).concat([viaje.origen])), { paddingTopLeft: [30, 48], paddingBottomRight: [62, 86], animate: false });

    function verEtapa(i) {
      const v = viaje, e = v.etapas[i], r = e.ruta, sitio = (p, t) => ({ p: [p[0], p[1]], texto: t });
      if (v.calculando) v.control.abort();
      mapa.closePopup();
      mirando = i;
      const titulo = `Día ${i + 1}: ${camino(e)}`;
      $('fecha').value = Viaje.dia(v.fecha, i);
      abrir({ titulo, origen: 'etapa', ruta: r, envio: { modo: v.modo, titulo, nivel: 3, forma: 'puntos', metros: r.distancia, guia: Enlace.guia(r.coords),
        puntos: [sitio(e.desde, e.desde[2] || v.texto), ...(e.via ? [sitio(e.via, e.via[2])] : []), sitio(e.fin || v.origen, e.fin ? e.fin[2] : v.texto)] } });
      cuerpo.add('etapa');
      $('be-texto').textContent = `Día ${i + 1} de ${v.etapas.length} · ${enFecha(Viaje.dia(v.fecha, i))}`;
      $('be-antes').disabled = !i;
      $('be-luego').disabled = i >= v.etapas.length - 1;
      document.querySelector('.panel').scrollTop = 0;
    }
    function volverViaje() {
      const v = viaje;
      if (location.hash) history.replaceState(null, '', location.pathname + location.search);
      abierta = null;
      for (const p of [...puntos, ...guardados]) if (p.m) p.m.remove();
      guardados = []; puntos = [{ id: 'A' }];
      ponerModo(v.modo); ponerTipo(true);
      colocar(puntos[0], ...v.origen, v.texto);
      $('fecha').value = v.fecha;
      activar(null);
      reiniciar();
      v.encuadradas = -1;
      pantalla('viaje');
      pintarViaje();
      const li = mirando !== null && $('v-dia-' + (mirando + 1));
      if (li) li.scrollIntoView({ block: 'center' });
    }

    // ---------- Guardar y descargar ----------
    const direccionViaje = (id, que) => new URL(`viaje-guardado/${id}/${que}`, location.href.split(/[?#]/)[0]).href;
    async function leerViajes() {
      if (!('caches' in window)) return;
      const c = await caches.open(VIAJES), claves = (await c.keys()).filter(k => k.url.endsWith('/resumen'));
      viajes = (await Promise.all(claves.map(k => c.match(k).then(r => r.json()).catch(() => null)))).filter(Boolean).sort((a, b) => b.id - a.id);
      $('t-viajes').hidden = !viajes.length;
      $('l-viajes').replaceChildren(...viajes.map(x => {
        const ver = crear('button', { type: 'button', className: 'principal', textContent: 'Ver' }), borrar = crear('button', { type: 'button', textContent: 'Borrar' });
        ver.setAttribute('aria-label', 'Ver ' + x.titulo); borrar.setAttribute('aria-label', 'Borrar ' + x.titulo);
        ver.addEventListener('click', () => abrirViaje(x.id));
        borrar.addEventListener('click', async () => {
          if (!borrar.dataset.seguro) { borrar.dataset.seguro = 1; borrar.textContent = '¿Seguro?'; setTimeout(() => { delete borrar.dataset.seguro; borrar.textContent = 'Borrar'; }, 4000); return; }
          for (const q of ['resumen', 'todo']) await c.delete(direccionViaje(x.id, q));
          if (viaje && viaje.guardado === x.id) { viaje.guardado = null; pintarViaje(); }
          leerViajes();
        });
        return crear('li', {}, crear('strong', { textContent: x.titulo }), crear('small', { textContent: x.detalle }), crear('div', { className: 'g-botones' }, ver, borrar));
      }));
    }
    const tituloViaje = v => `${Viaje.cuantosDias(v.etapas.length)} ${v.modo === 'bici' ? 'en bici' : 'a pie'}${v.texto ? ' desde ' + v.texto : ''}`;
    async function guardarViaje() {
      const v = viaje;
      if (!$('instalar').hidden) { $('instalar').open = true; $('instalar').scrollIntoView({ block: 'start' }); return; } // iPhone fuera del icono
      const id = Date.now(), { dias, limite: l, modo: m, origen, texto, fecha, previstos } = v, json = x => new Response(JSON.stringify(x), { headers: { 'Content-Type': 'application/json' } });
      // Lo que se vuelve a calcular al mirarla no se guarda.
      const etapas = v.etapas.map(({ ruta: { analisis, sitios, ...ruta }, desde, fin, via }) => ({ ruta, desde, fin, via }));
      try {
        navigator.storage?.persist?.().catch(() => {});
        const c = await caches.open(VIAJES);
        await c.put(direccionViaje(id, 'todo'), json({ dias, limite: l, modo: m, origen, texto, fecha, previstos, etapas }));
        await c.put(direccionViaje(id, 'resumen'), json({ id, titulo: tituloViaje(v), detalle: `${dist(Viaje.totales(v.etapas).distancia)} · sale el ${enFecha(fecha, { day: 'numeric', month: 'long', year: 'numeric' })}` }));
        v.guardado = id;
        pintarViaje();
        await leerViajes();
      } catch { $('v-nota').textContent = 'No he podido guardarlo. Puede que no quede sitio en este aparato.'; }
    }
    async function abrirViaje(id) {
      try {
        const v = await (await (await caches.open(VIAJES)).match(direccionViaje(id, 'todo'))).json();
        if (viaje && viaje.control) viaje.control.abort();
        viaje = { ...v, guardado: id, acabado: true, tanda: 0, planes: null };
        Object.assign(pasos, { dias: v.dias, medida: v.limite.tipo }); pasos[v.limite.tipo][v.modo] = v.limite.valor;
        mirando = null;
        $('guardadas').open = false;
        volverViaje();
      } catch { estado('No he podido abrir ese viaje.', true); }
    }
    async function descargarViaje() {
      const v = viaje, nombre = tituloViaje(v), trozos = v.etapas.map((e, i) => Ruta.gpx(e.ruta, `Día ${i + 1}: ${camino(e)}`, e.fin ? [{ p: e.fin, nombre: `Noche ${i + 1}: ${e.fin[2]}` }] : [], v.modo));
      const saca = (t, x) => (t.match(new RegExp(`<${x}[ >][\\s\\S]*?</${x}>`, 'g')) || []).join('\n');
      const texto = trozos[0].slice(0, trozos[0].indexOf('<metadata>')) + saca(trozos[0], 'metadata').replace(/<name>.*?<\/name>/, `<name>${nombre.replace(/[<>&]/g, '')}</name>`) + '\n' + trozos.map(t => saca(t, 'wpt')).join('\n') + '\n' + trozos.map(t => saca(t, 'trk')).join('\n') + '\n</gpx>\n';
      entregar(new File([texto], nombre.normalize('NFD').replace(/[^\w -]/g, '').replace(/[ -]+/g, '-').toLowerCase() + '.gpx', { type: 'application/gpx+xml' }));
    }

    $('v-parar').addEventListener('click', () => { viaje.control.abort(); viaje.calculando = false; pintarViaje(); });
    $('v-seguir').addEventListener('click', () => seguirViaje(viaje));
    $('v-otra').addEventListener('click', () => lanzarViaje(viaje));
    $('v-guardar').addEventListener('click', guardarViaje);
    $('v-gpx').addEventListener('click', descargarViaje);
    $('e-volver-viaje').addEventListener('click', volverViaje);
    $('be-volver').addEventListener('click', volverViaje);
    $('be-antes').addEventListener('click', () => verEtapa(mirando - 1));
    $('be-luego').addEventListener('click', () => verEtapa(mirando + 1));
    leerViajes().catch(() => {});
