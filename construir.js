// Junta todo en un solo archivo que se abre con doble clic: node construir.js
const fs = require('fs'), path = require('path');
const leer = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
const seguro = s => s.replace(/<\/script/gi, '<\\/script').replace(/\/\/# sourceMappingURL=.*/g, '');
const piezas = {
  LEAFLET_CSS: leer('vendor/leaflet.css').replace(/url\(images\/[^)]*\)/g, 'none'), ESTILO: leer('src/estilo.css'),
  PERFIL_PIE: leer('src/pie.brf'), PERFIL_BICI: leer('src/bici.brf'), LEAFLET_JS: seguro(leer('vendor/leaflet.js')), RUTA: seguro(leer('src/ruta.js')), VUELTA: seguro(leer('src/vuelta.js')), PERFIL: seguro(leer('src/perfil.js')), GRAFICO: seguro(leer('src/grafico.js')), RIESGOS: seguro(leer('src/riesgos.js')), SOL: seguro(leer('src/sol.js')), SEGUIR: seguro(leer('src/seguir.js')), TRANSPORTE: seguro(leer('src/transporte.js')), PARADAS: seguro(leer('src/paradas.js')), ENLACE: seguro(leer('src/enlace.js')), SERVICIOS: seguro(leer('src/servicios.js')), FUENTES: seguro(leer('src/fuentes.js')), SENDEROS: seguro(leer('src/senderos.js')), SENALES: seguro(leer('src/senales.js')), POSICION: seguro(leer('src/posicion.js')), VIAJE: seguro(leer('src/viaje.js')), DORMIR: seguro(leer('src/dormir.js')), INSTALAR: seguro(leer('src/instalar.js')), GUIA: seguro(leer('src/guia.js')), APP: seguro(leer('src/app.js'))
};
// La pantalla de rutas circulares va dentro de app.js: usa sus variables.
piezas.APP = piezas.APP.replace('/*CIRCULAR*/', () => seguro(leer('src/circular.js').replace('/*VIAJES*/', () => leer('src/viajes.js'))));
const montar = () => leer('src/index.html').replace(/\/\*([A-Z_]+)\*\//g, (t, n) => piezas[n] ?? t);
const html = montar();
fs.writeFileSync(path.join(__dirname, 'index.html'), html);
console.log('index.html', html.length);

// movil.html: la misma web, pero las rutas las calcula el propio aparato. En prueba; index.html no cambia.
const cambiar = (t, a, b) => { if (t.split(a).length !== 2) throw new Error('No encuentro una sola vez: ' + a); return t.replace(a, () => b); };
piezas.APP = [
  ['if (idPerfil[m]) return;', 'if (MotorMovil.vale() || idPerfil[m]) return;'],
  ['await fetch(`${BROUTER}?', 'await MotorMovil.pedir(`${BROUTER}?'],
  ['AbortSignal.timeout(60000)]) });', 'AbortSignal.timeout(MotorMovil.vale() ? 240000 : 60000)]) }, m);'],
  ['await dormir(700);', 'await dormir(MotorMovil.vale() ? 0 : 700);'],
  ['await dormir(500);', 'await dormir(MotorMovil.vale() ? 0 : 500);']
].reduce((t, [a, b]) => cambiar(t, a, b), piezas.APP);
piezas.APP = seguro(leer('src/motor-movil.js')) + piezas.APP;
let movil = montar();
movil = cambiar(movil, '<link rel="manifest" href="manifest.webmanifest">\n', '<meta name="robots" content="noindex">\n');
movil = cambiar(movil, '<title>Mapa de camins</title>', '<title>Mapa de camins (prueba)</title>');
movil = cambiar(movil, '  <p id="sin-red"', '  <p class="nota" style="margin:0 0 12px;padding:8px 12px;background:#fffaea;border-left:4px solid #d9a400"><strong>Versión de prueba.</strong> <span id="motor-estado" role="status"></span></p>\n  <p id="sin-red"');
fs.writeFileSync(path.join(__dirname, 'movil.html'), movil);
console.log('movil.html', movil.length);
