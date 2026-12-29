// ---------- Pantalla de rutas circulares ----------
  // construir.js mete este trozo dentro de app.js: por eso usa sus variables y envuelve sus funciones.
  {
    const cuerpo = document.body.classList, PANTALLAS = ['inicio', 'simple', 'todo', 'viaje'];
    let alElegir = false, situando = false, olvidada = false; // buscar en cuanto haya salida; esperando la posición
    const crear = (tipo, datos, ...hijos) => { const e = Object.assign(document.createElement(tipo), datos); e.append(...hijos); return e; };
    const salida = () => puntos[0], escrito = () => (salida().texto || '').trim();
    // El texto se ha cambiado después de poner el punto: ese punto ya no es lo que pone.
    const listo = () => !!salida().m && !salida().cambiado && !situando;
    const avisar = (t, mal) => { $('e-aviso').textContent = t; $('e-aviso').classList.toggle('mal', !!mal); };

    const toque = crear('div', { className: 'e-toque' }, crear('span', { id: 'e-toque' }), crear('button', { id: 'e-cancelar', type: 'button', textContent: 'Cancelar' }));
    document.querySelector('.zona-mapa').append(toque);
    $('borrar').before(crear('button', { id: 'e-sencilla', type: 'button', className: 'texto', textContent: 'Vista sencilla' }));
    $('resultado').after(crear('button', { id: 'e-todo', type: 'button', className: 'ancho e-suave', textContent: 'Ver todas las opciones' }));
    // En los resultados de esta pantalla van primero las rutas y queda plegado lo menos usado. Fuera de ella, todo vuelve a su sitio.
    const hijos = [...$('resultado').children], v = hijos.findIndex(e => e.classList.contains('vistas')), e = hijos.findIndex(x => x.tagName === 'H2' && x.nextElementSibling.classList.contains('enviar'));
    const pliegues = [['Enviar o descargar', hijos.slice(e, v)], ['Carretera, confianza, agua y cuestas', hijos.slice(v)]].map(([titulo, nodos]) => ({ nodos, caja: crear('details', { className: 'caja' }, crear('summary', { textContent: titulo })) }));
    function ordenar(sencillo) {
      if (pliegues[0].caja.isConnected === sencillo) return;
      for (const { nodos, caja } of pliegues)
        if (sencillo) { caja.open = false; nodos[0].before(caja); caja.append(...nodos); } else { caja.after(...nodos); caja.remove(); }
      if (sencillo) $('otras-vueltas').after($('avisos')); else $('opciones').before($('avisos'));
      // La hora de salida solo hace falta para saber cuándo se llega: aquí va junto a ese dato.
      $(sencillo ? 't-llegada' : 'ayuda').before(document.querySelector('.salida'));
    }

    let marcarEntrada = () => {
      const h = $('e-horas'), texto = Ruta.tiempoTexto(cuanto.tiempo * 3600);
      h.setAttribute('aria-valuetext', texto);
      $('e-t-horas').textContent = texto;
      $('e-sencilla').hidden = !circular || !cuerpo.contains('todo');
      for (const m of ['pie', 'bici']) $('e-' + m).setAttribute('aria-pressed', String(m === modo));
      $('e-aqui').setAttribute('aria-pressed', String(listo() && salida().texto === Posicion.NOMBRE));
      if (cuerpo.contains('inicio') && $('texto-A')) $('texto-A').placeholder = 'O escribe un pueblo o lugar';
      const sitio = !anonimo(salida().texto) ? 'desde ' + salida().texto : salida().texto === Posicion.NOMBRE ? 'desde donde estás' : 'desde el punto del mapa';
      if (cuerpo.contains('viaje')) $('e-resumen').textContent = `${Viaje.cuantosDias(viaje.dias)} ${viaje.modo === 'bici' ? 'en bici' : 'a pie'} ${viaje.texto ? 'desde ' + viaje.texto : 'desde tu salida'}, hasta ${alDia(viaje.limite)} al día`;
      else $('e-resumen').textContent = `${medida === 'tiempo' ? Ruta.tiempoTexto(cuanto.tiempo * 3600) : cuanto.km[modo] + ' km'} ${modo === 'bici' ? 'en bici' : 'a pie'} ${sitio}`;
    };

    function pantalla(cual) {
      const antes = PANTALLAS.find(p => cuerpo.contains(p));
      alElegir = false;
      if (cual === 'todo' && situando) { situando = false; olvidada = true; }
      // En el viaje la salida la dibuja su propia capa, para que no se mueva sin querer.
      if (cual !== 'viaje' && antes === 'viaje') { if (viaje && viaje.calculando) { viaje.control.abort(); viaje.calculando = false; } if (salida().m) salida().m.addTo(mapa); }
      cuerpo.remove(...PANTALLAS, 'tocando', 'etapa');
      cuerpo.add(cual);
      if (cual === 'inicio') {
        ampliar(false);
        $('e-sitio').append($('puntos'));
        if (medida !== 'tiempo') $('por-tiempo').click();
        avisar('');
      } else $('anadir').before($('puntos'));
      if (cual === 'viaje') { if (salida().m) salida().m.remove(); capaViaje.addTo(mapa); } else capaViaje.remove();
      iconosViaje(cual === 'viaje');
      ordenar(cual !== 'todo');
      if (cual !== antes) document.querySelector('.panel').scrollTop = 0;
      pintarPuntos();
      mapa.invalidateSize({ animate: false });
    }

    function lanzar() {
      if (pasos.dias) return void lanzarViaje();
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
      if (!alElegir) return; // mientras buscaba se ha cerrado la pantalla o se ha escrito otra cosa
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
    pintarPuntos = envolver(pintarPuntos, () => marcarEntrada());
    colocar = envolver(colocar, p => { p.cambiado = false; });
    pedir = envolver(pedir, () => { cuerpo.add('sin-buscar'); marcarEntrada(); });
    calcularVueltas = envolver(calcularVueltas, () => cuerpo.remove('sin-buscar'));
    estado = envolver(estado, (t, mal) => { if (mal && cuerpo.contains('tocando')) { $('e-toque').textContent = t; toque.classList.add('mal'); } else if (mal && cuerpo.contains('inicio')) avisar(t, true); });
    const ponerBase = poner;
    poner = (id, lat, lon, nombre) => {
      // Si mientras llegaba la posición se ha escrito otro sitio o se está tocando el mapa, manda eso.
      if (nombre === Posicion.NOMBRE && !situando && cuerpo.contains('inicio') && (salida().cambiado || cuerpo.contains('tocando'))) return;
      // Tampoco cuenta la posición que se pidió en una pantalla que ya se ha cerrado.
      if (nombre === Posicion.NOMBRE && olvidada) { olvidada = false; return; }
      if (id === 'A') situando = false;
      ponerBase(id, lat, lon, nombre);
      if (id !== 'A' || !listo()) return;
      if (cuerpo.contains('viaje')) pantalla('inicio');
      if (!cuerpo.contains('inicio')) return;
      if (cuerpo.contains('tocando')) tocar(false);
      avisar('');
      if (alElegir) lanzar();
    };
    // La pantalla cambia antes de abrir la ruta, para que el mapa ya tenga su tamaño al encuadrarla.
    const abrirBase = abrir;
    abrir = x => { if (!guia.activa()) { cuerpo.remove('sin-buscar'); pantalla('todo'); } abrirBase(x); };

    $('puntos').addEventListener('input', x => { if (x.target.id === 'texto-A') { salida().cambiado = true; situando = alElegir = false; avisar(''); marcarEntrada(); } });
    $('salir-aqui').addEventListener('click', () => { olvidada = false; });
    $('e-aqui').addEventListener('click', () => { alElegir = false; situando = true; avisar(''); $('salir-aqui').click(); });
    $('e-mapa').addEventListener('click', () => { situando = alElegir = false; avisar(''); tocar(true); });
    $('e-cancelar').addEventListener('click', () => tocar(false));
    for (const m of ['pie', 'bici']) $('e-' + m).addEventListener('click', () => { $('modo-' + m).click(); marcarEntrada(); });
    $('e-buscar').addEventListener('click', pulsarBuscar);
    $('e-volver').addEventListener('click', () => pantalla('simple'));
    $('e-cambiar').addEventListener('click', () => pantalla('inicio'));
    $('e-sencilla').addEventListener('click', () => pantalla('inicio'));
    $('e-todo').addEventListener('click', () => pantalla('todo'));
    $('e-mas').addEventListener('click', () => pantalla('todo'));
    // Se abre al pulsar "Ruta circular"; al cerrarla se vuelve a ir de A a B, con los puntos que hubiera.
    $('tipo-vuelta').addEventListener('click', () => { pantalla('inicio'); $('e-titulo').focus({ preventScroll: true }); });
    for (const id of ['e-cerrar', 'e-cerrar-2']) $(id).addEventListener('click', () => { pantalla('todo'); $('tipo-ida').click(); $('tipo-vuelta').focus({ preventScroll: true }); });
    // En el móvil el mapa no se ve en esta pantalla: lo que dice de la posición se repite aquí.
    new MutationObserver(() => {
      const a = $('aviso-posicion'), mal = a.classList.contains('mal');
      if (!cuerpo.contains('inicio') || !situando) return;
      if (mal && !/Sigo intentándolo/.test(a.textContent)) situando = alElegir = false;
      if (!a.hidden) avisar(a.textContent, mal);
    }).observe($('aviso-posicion'), { childList: true, attributes: true });

    /*VIAJES*/

    cuerpo.add('todo');
    marcarEntrada();
  }