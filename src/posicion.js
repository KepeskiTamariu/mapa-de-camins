// El botón "Dónde estoy" y salir desde la posición. "app" trae lo que hace falta de la pantalla principal.
const Posicion = app => {
  const $ = id => document.getElementById(id), { mapa } = app, capa = L.layerGroup();
  const dist = Ruta.distanciaTexto;
  let vigila = null, ultima = null, centrar = false, esperando = null, reloj = null, encuadrada = false, propio = false;

  const control = L.control({ position: 'topright' });
  control.onAdd = () => {
    const b = Object.assign(document.createElement('button'), { id: 'donde', type: 'button', className: 'donde', title: 'Dónde estoy' });
    b.setAttribute('aria-label', 'Dónde estoy'); b.setAttribute('aria-pressed', 'false');
    b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="6.5"/><circle class="lleno" cx="12" cy="12" r="2.6"/><path d="M12 1.5v4M12 18.5v4M1.5 12h4M18.5 12h4"/></svg>';
    L.DomEvent.disableClickPropagation(b);
    b.addEventListener('click', pulsar);
    return b;
  };
  control.addTo(mapa);

  function decir(t, mal) { $('aviso-posicion').textContent = t; $('aviso-posicion').hidden = !t; $('aviso-posicion').classList.toggle('mal', !!mal); }

  // Primer toque: enseña dónde estás. Si has movido el mapa, vuelve a centrarlo. Si no, lo apaga.
  function pulsar() {
    if (vigila === null) { centrar = true; return empezar(); }
    if (ultima && !centrar) { centrar = true; return ir(); }
    parar();
  }

  function empezar() {
    if (!navigator.geolocation) { esperando = null; return decir('Este navegador no puede dar tu posición.', true); }
    if (vigila !== null) navigator.geolocation.clearWatch(vigila);
    capa.addTo(mapa);
    $('donde').setAttribute('aria-pressed', 'true');
    if (!ultima) decir('Buscando tu posición…');
    vigila = navigator.geolocation.watchPosition(situar, fallar, { enableHighAccuracy: true, maximumAge: 2000 });
  }

  function parar(texto = '') {
    if (vigila !== null) navigator.geolocation.clearWatch(vigila);
    clearTimeout(reloj);
    vigila = ultima = esperando = null; centrar = encuadrada = false;
    capa.clearLayers().remove();
    $('donde').setAttribute('aria-pressed', 'false');
    decir(texto, !!texto);
  }

  function fallar(e) {
    if (e.code === 1) return parar('No tengo permiso para ver tu posición. ' + (app.esIphone
      ? 'En el iPhone: Ajustes, Privacidad y seguridad, Localización. Actívala y permite que esta web la use.'
      : 'Permite la ubicación para esta web en los ajustes del navegador.'));
    if (!ultima) decir('No encuentro tu posición. Sigo intentándolo: al aire libre es más fácil.', true);
  }

  function situar(pos) {
    if (vigila === null) return;
    const { latitude, longitude, accuracy, heading, speed } = pos.coords, p = [latitude, longitude];
    if (!app.limites.contains(p)) return parar('Estás fuera de Cataluña, y este mapa no llega hasta ahí.');
    ultima = { p, accuracy };
    decir(accuracy > 150 ? `Posición poco precisa: el error puede ser de ${dist(accuracy)}.` : '');
    // Con la ficha abierta solo se mueve el punto: así no se cierra mientras se lee.
    if (capa.punto && capa.hasLayer(capa.punto)) { capa.punto.setLatLng(p).setIcon(Posicion.icono(heading, speed)); capa.circulo.setLatLng(p).setRadius(accuracy); }
    else {
      capa.circulo = L.circle(p, { radius: accuracy, color: '#0b6bff', weight: 1, fillOpacity: 0.12, interactive: false }).addTo(capa);
      capa.punto = L.marker(p, { keyboard: false, title: 'Estás aquí', zIndexOffset: -500, icon: Posicion.icono(heading, speed) }).bindPopup(ficha, { maxWidth: 240 }).addTo(capa);
    }
    if (centrar) ir();
    if (esperando && accuracy <= 60) usarSalida();
  }

  function ir() {
    const z = mapa.getZoom();
    propio = true;
    mapa.setView(ultima.p, encuadrada ? z : Math.max(z, ultima.accuracy > 1000 ? 12 : 15), { animate: false });
    propio = false;
    encuadrada = true;
  }

  function ficha() {
    const caja = document.createElement('div'), botones = Object.assign(document.createElement('div'), { className: 'pt-usar' });
    caja.append(Object.assign(document.createElement('strong'), { textContent: 'Estás aquí' }), botones);
    for (const [texto, usar] of app.usos()) {
      const b = Object.assign(document.createElement('button'), { type: 'button', textContent: texto });
      b.addEventListener('click', () => { mapa.closePopup(); if (ultima) usar(...ultima.p, Posicion.NOMBRE); });
      botones.append(b);
    }
    return caja;
  }

  // Espera unos segundos a que la posición sea buena; con un error de más de 500 m no sirve de salida.
  function usarSalida() {
    clearTimeout(reloj);
    esperando = null;
    const { p, accuracy } = ultima;
    if (accuracy > 500) return decir(`Tu posición tiene un error de ${dist(accuracy)}: demasiado para salir desde ahí. Toca el mapa para poner la salida.`, true);
    centrar = false; // la ruta que salga mandará en el mapa
    app.salirDesde(...p, Posicion.NOMBRE);
  }
  function salirDeAqui() {
    centrar = true; esperando = true; encuadrada = false;
    if (vigila === null) empezar(); else if (ultima) ir();
    if (vigila === null) return;
    if (ultima && ultima.accuracy <= 60) return usarSalida();
    clearTimeout(reloj);
    const mirar = () => { if (esperando) ultima ? usarSalida() : reloj = setTimeout(mirar, 2000); };
    reloj = setTimeout(mirar, 8000);
  }

  $('salir-aqui').addEventListener('click', salirDeAqui);
  // Si el mapa se va a otro sitio, por tu dedo o por enseñar una ruta, deja de seguirte hasta que lo pidas.
  mapa.on('dragstart', () => { centrar = false; });
  mapa.on('moveend', () => { if (!propio && ultima && mapa.latLngToContainerPoint(ultima.p).distanceTo(mapa.getSize().divideBy(2)) > 40) centrar = false; });
  // Al volver a encender la pantalla el iPhone deja la posición parada: se pide otra vez.
  document.addEventListener('visibilitychange', () => { if (vigila !== null && document.visibilityState === 'visible') empezar(); });

  return { ocultar(si) { if (si) parar(); $('donde').hidden = si; } };
};
Posicion.NOMBRE = 'Mi posición';
Posicion.icono = (rumbo, velocidad) => {
  const gira = rumbo != null && !isNaN(rumbo) && velocidad > 0.4;
  return L.divIcon({ className: 'yo', iconSize: [34, 34], html: `<svg viewBox="0 0 34 34" style="transform:rotate(${gira ? Math.round(rumbo) : 0}deg)">${gira ? '<path d="M17 0 24 10H10Z"/>' : ''}<circle cx="17" cy="17" r="9"/></svg>` });
};
