// Poner la web en el móvil como una app. Con "?instalar" en la dirección, las instrucciones salen abiertas: es el enlace para enviar.
const Instalar = (() => {
  const $ = id => document.getElementById(id), ua = navigator.userAgent;
  const iphone = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1), android = /Android/.test(ua);
  const puesta = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  const pedida = new URLSearchParams(location.search).has('instalar');
  // Navegador metido dentro de otra app (Facebook, Instagram...): desde ahí no se puede instalar.
  const dentro = android && /; wv\)/.test(ua);
  const navegador = /SamsungBrowser/.test(ua) ? 'samsung' : /Firefox/.test(ua) ? 'firefox' : 'chrome';
  let oferta = null;

  if (location.protocol === 'file:' || puesta || !(iphone || android || pedida)) return;
  $('instalar').hidden = false;
  if (pedida) $('instalar').open = true;
  $('i-iphone').hidden = android;
  $('i-android').hidden = iphone;
  $('i-ordenador').hidden = iphone || android;
  $('i-dentro').hidden = !dentro;
  $('i-pasos').hidden = dentro;
  $('i-' + navegador).hidden = false;
  $('i-abrir').href = `intent://${location.host}${location.pathname}?instalar#Intent;scheme=https;package=com.android.chrome;end`;

  if (!android) return;
  // Chrome avisa cuando ya deja instalar (tras tocar la web y medio minuto en ella). Hasta entonces valen los pasos a mano.
  addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    oferta = e;
    $('i-poner').hidden = false;
    $('i-pasos').hidden = true;
  });
  $('i-poner').addEventListener('click', async () => {
    if (!oferta) return;
    const o = oferta;
    oferta = null;
    $('i-poner').hidden = true;
    o.prompt();
    // Si dice que no, vuelven a verse los pasos.
    if ((await o.userChoice).outcome !== 'accepted') $('i-pasos').hidden = false;
  });
  addEventListener('appinstalled', () => {
    $('i-poner').hidden = $('i-pasos').hidden = true;
    $('i-lista').hidden = false;
  });
})();
