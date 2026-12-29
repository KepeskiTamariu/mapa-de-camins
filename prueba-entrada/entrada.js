  // ---------- Entrada sencilla (en prueba) ----------
  // construir.js mete este trozo dentro de app.js solo en sencilla.html: por eso usa sus variables y envuelve sus funciones.
  {
    const cuerpo = document.body.classList, PANTALLAS = ['inicio', 'simple', 'todo'];
    let alElegir = false, situando = false; // buscar en cuanto haya salida; esperando la posición
    const crear = (tipo, datos, ...hijos) => { const e = Object.assign(document.createElement(tipo), datos); e.append(...hijos); return e; };
    const salida = () => puntos[0], escrito = () => (salida().texto || '').trim();
    // El texto se ha cambiado después de poner el punto: ese punto ya no es lo que pone.
    const listo = () => !!salida().m && !salida().cambiado && !situando;
    const avisar = (t, mal) => { $('e-aviso').textContent = t; $('e-aviso').classList.toggle('mal', !!mal); };

    const toque = crear('div', { className: 'e-toque' }, crear('span', { id: 'e-toque' }), crear('button', { id: 'e-cancelar', type: 'button', textContent: 'Cancelar' }));
    document.querySelector('.zona-mapa').append(toque);
    $('borrar').before(crear('button', { id: 'e-sencilla', type: 'button', className: 'texto', textContent: 'Entrada sencilla' }));
    $('resultado').after(crear('button', { id: 'e-todo', type: 'button', className: 'ancho e-suave', textContent: 'Ver todas las opciones' }));
    $('e-horas').append(...[1, 2, 3, 4, 5, 6, 7, 8].map(h => {
      const b = crear('button', { type: 'button', textContent: h + ' h' });
      b.dataset.horas = h;
      b.addEventListener('click', () => { cuanto.tiempo = h; textoCuanto(); if (hechas.length || calculando) pedir(); marcarEntrada(); });
      return b;
    }));

    // En los resultados, primero las rutas y lo menos usado plegado.
    $('otras-vueltas').after($('avisos'));
    const plegar = (titulo, nodos) => { const d = crear('details', { className: 'caja' }, crear('summary', { textContent: titulo })); nodos[0].before(d); d.append(...nodos); return d; };
    const hijos = [...$('resultado').children], v = hijos.findIndex(e => e.classList.contains('vistas')), e = hijos.findIndex(x => x.tagName === 'H2' && x.nextElementSibling.classList.contains('enviar'));
    const plegados = [plegar('Enviar o descargar', hijos.slice(e, v)), plegar('Carretera, confianza, agua y cuestas', hijos.slice(v))];

    function marcarEntrada() {
      for (const b of $('e-horas').children) b.setAttribute('aria-pressed', String(+b.dataset.horas === cuanto.tiempo));
      for (const m of ['pie', 'bici']) $('e-' + m).setAttribute('aria-pressed', String(m === modo));
      $('e-aqui').setAttribute('aria-pressed', String(listo() && salida().texto === Posicion.NOMBRE));
      if (cuerpo.contains('inicio') && $('texto-A')) $('texto-A').placeholder = 'O escribe un pueblo o lugar';
      const sitio = !anonimo(salida().texto) ? 'desde ' + salida().texto : salida().texto === Posicion.NOMBRE ? 'desde donde estás' : 'desde el punto del mapa';
      $('e-resumen').textContent = abierta ? abierta.titulo || 'Ruta' : `${medida === 'tiempo' ? cuanto.tiempo.toLocaleString('es') + ' h' : cuanto.km[modo] + ' km'} ${modo === 'bici' ? 'en bici' : 'a pie'} ${sitio}`;
      $('e-cambiar').textContent = abierta ? 'Nueva ruta' : 'Cambiar';
    }

    function pantalla(cual) {
      const antes = PANTALLAS.find(p => cuerpo.contains(p));
      alElegir = false;
      cuerpo.remove(...PANTALLAS, 'tocando');
      cuerpo.add(cual);
      if (cual === 'inicio') {
        ampliar(false);
        $('e-sitio').append($('puntos'));
        if (!circular) $('tipo-vuelta').click();
        if (medida !== 'tiempo') $('por-tiempo').click();
        if (!Number.isInteger(cuanto.tiempo)) { cuanto.tiempo = Math.floor(cuanto.tiempo); textoCuanto(); if (hechas.length || calculando) pedir(); }
        avisar('');
      } else $('anadir').before($('puntos'));
      // La hora de salida solo hace falta para saber cuándo se llega: aquí va junto a ese dato.
      (cual === 'todo' ? $('ayuda') : $('t-llegada')).before(document.querySelector('.salida'));
      if (cual !== antes) { for (const d of plegados) d.open = cual === 'todo'; document.querySelector('.panel').scrollTop = 0; }
      pintarPuntos();
      mapa.invalidateSize({ animate: false });
    }

    function lanzar() {
      pantalla('simple');
      mapa.setView(salida().m.getLatLng(), 13, { animate: false });
      calcularVueltas();
    }

    async function pulsarBuscar() {
      if (listo()) return lanzar();
      if (situando) { alElegir = true; return avisar('Busco tu posición y empiezo…'); }
      if (!escrito()) return avisar('Dime desde dónde sales: tu posición, un punto del mapa o el nombre de un sitio.', true);
      alElegir = true;
      avisar('');
      $('e-buscar').disabled = true;
      await buscar('A');
      $('e-buscar').disabled = false;
      const sitios = $('lista-A').querySelectorAll('button');
      if (!sitios.length) alElegir = false; // el motivo ya sale en la lista
      else if (sitios.length === 1) sitios[0].click();
      else avisar('Elige el sitio en la lista y empiezo a buscar.');
    }

    function tocar(si) {
      cuerpo.toggle('tocando', si);
      toque.classList.remove('mal');
      $('e-toque').textContent = 'Toca el mapa: ¿desde dónde sales?';
      activar(si ? 'A' : siguiente());
      mapa.invalidateSize({ animate: false });
    }

    // Se añade lo de esta pantalla a lo que ya hace cada función.
    const envolver = (base, despues) => function (...x) { const r = base.apply(this, x); despues(...x); return r; };
    pintarPuntos = envolver(pintarPuntos, marcarEntrada);
    colocar = envolver(colocar, p => { p.cambiado = false; });
    pedir = envolver(pedir, () => { cuerpo.add('sin-buscar'); marcarEntrada(); });
    calcularVueltas = envolver(calcularVueltas, () => cuerpo.remove('sin-buscar'));
    estado = envolver(estado, (t, mal) => { if (mal && cuerpo.contains('tocando')) { $('e-toque').textContent = t; toque.classList.add('mal'); } else if (mal && cuerpo.contains('inicio')) avisar(t, true); });
    const ponerBase = poner;
    poner = (id, lat, lon, nombre) => {
      // Si mientras llegaba la posición se ha escrito otro sitio o se está tocando el mapa, manda eso.
      if (nombre === Posicion.NOMBRE && cuerpo.contains('inicio') && (salida().cambiado || cuerpo.contains('tocando'))) return;
      if (id === 'A') situando = false;
      ponerBase(id, lat, lon, nombre);
      if (id !== 'A' || !listo()) return;
      if (!cuerpo.contains('inicio')) return;
      if (cuerpo.contains('tocando')) tocar(false);
      avisar('');
      if (alElegir) lanzar();
    };
    // La pantalla cambia antes de abrir la ruta, para que el mapa ya tenga su tamaño al encuadrarla.
    const abrirBase = abrir;
    abrir = x => { if (!guia.activa()) { cuerpo.remove('sin-buscar'); pantalla('simple'); } abrirBase(x); };
    // Los enlaces que se envían llevan a la web de siempre: seguirán valiendo aunque se descarte esta prueba.
    const enlaceBase = direccionEnlace;
    direccionEnlace = () => enlaceBase().replace('sencilla.html#', '#');

    $('puntos').addEventListener('input', x => { if (x.target.id === 'texto-A') { salida().cambiado = true; situando = alElegir = false; avisar(''); marcarEntrada(); } });
    $('e-aqui').addEventListener('click', () => { alElegir = false; situando = true; salida().cambiado = false; avisar(''); $('salir-aqui').click(); });
    $('e-mapa').addEventListener('click', () => { situando = alElegir = false; avisar(''); tocar(true); });
    $('e-cancelar').addEventListener('click', () => tocar(false));
    for (const m of ['pie', 'bici']) $('e-' + m).addEventListener('click', () => { $('modo-' + m).click(); marcarEntrada(); });
    $('e-buscar').addEventListener('click', pulsarBuscar);
    $('e-volver').addEventListener('click', () => pantalla('simple'));
    $('e-cambiar').addEventListener('click', () => pantalla('inicio'));
    $('e-sencilla').addEventListener('click', () => pantalla('inicio'));
    $('e-todo').addEventListener('click', () => pantalla('todo'));
    $('e-ida').addEventListener('click', () => { pantalla('todo'); $('tipo-ida').click(); });
    // En el móvil el mapa no se ve en esta pantalla: lo que dice de la posición se repite aquí.
    new MutationObserver(() => {
      const a = $('aviso-posicion'), mal = a.classList.contains('mal');
      if (!cuerpo.contains('inicio') || !situando) return;
      if (mal && !/Sigo intentándolo/.test(a.textContent)) situando = alElegir = false;
      if (!a.hidden) avisar(a.textContent, mal);
    }).observe($('aviso-posicion'), { childList: true, attributes: true });

    // Con un enlace de ruta en la dirección se va directo a esa ruta (preparar la vuelta borraría el enlace).
    const enlace = Enlace.leer(location.hash);
    pantalla(enlace && !enlace.error ? 'simple' : 'inicio');
  }
