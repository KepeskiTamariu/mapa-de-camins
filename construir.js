// Junta todo en un solo archivo que se abre con doble clic: node construir.js
const fs = require('fs'), path = require('path');
const leer = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
const seguro = s => s.replace(/<\/script/gi, '<\\/script').replace(/\/\/# sourceMappingURL=.*/g, '');
const piezas = {
  LEAFLET_CSS: leer('vendor/leaflet.css').replace(/url\(images\/[^)]*\)/g, 'none'), ESTILO: leer('src/estilo.css'),
  PERFIL_PIE: leer('src/pie.brf'), PERFIL_BICI: leer('src/bici.brf'), LEAFLET_JS: seguro(leer('vendor/leaflet.js')), RUTA: seguro(leer('src/ruta.js')), VUELTA: seguro(leer('src/vuelta.js')), PERFIL: seguro(leer('src/perfil.js')), GRAFICO: seguro(leer('src/grafico.js')), RIESGOS: seguro(leer('src/riesgos.js')), SOL: seguro(leer('src/sol.js')), SEGUIR: seguro(leer('src/seguir.js')), TRANSPORTE: seguro(leer('src/transporte.js')), PARADAS: seguro(leer('src/paradas.js')), ENLACE: seguro(leer('src/enlace.js')), SERVICIOS: seguro(leer('src/servicios.js')), FUENTES: seguro(leer('src/fuentes.js')), SENDEROS: seguro(leer('src/senderos.js')), SENALES: seguro(leer('src/senales.js')), POSICION: seguro(leer('src/posicion.js')), GUIA: seguro(leer('src/guia.js')), APP: seguro(leer('src/app.js'))
};
const html = leer('src/index.html').replace(/\/\*([A-Z_]+)\*\//g, (t, n) => piezas[n] ?? t);
fs.writeFileSync(path.join(__dirname, 'index.html'), html);
console.log('index.html', html.length);

// Entrada más sencilla, en prueba: sale aparte, en sencilla.html, y no cambia index.html.
// Para descartarla: borrar sencilla.html, la carpeta prueba-entrada y este trozo.
const cambia = (texto, busca, pon) => { if (texto.split(busca).length !== 2) throw new Error('No encuentro una sola vez: ' + busca); return texto.replace(busca, () => pon); };
const ANCLA = "  addEventListener('hashchange', abrirDireccion);";
piezas.APP = seguro(cambia(leer('src/app.js'), ANCLA, leer('prueba-entrada/entrada.js') + ANCLA));
piezas.ESTILO += '\n' + leer('prueba-entrada/entrada.css');
let sencilla = cambia(leer('src/index.html'), '  <details id="instalar"', leer('prueba-entrada/entrada.html') + '  <details id="instalar"');
sencilla = cambia(sencilla, '<title>Mapa de camins</title>', '<title>Mapa de camins (entrada en prueba)</title>\n<meta name="robots" content="noindex">');
sencilla = cambia(sencilla, '  <div class="pie">', '  <div class="pie">\n    <p>Esta entrada está en prueba. <a href="./">Ir a la web de siempre</a></p>');
sencilla = sencilla.replace(/\/\*([A-Z_]+)\*\//g, (t, n) => piezas[n] ?? t);
fs.writeFileSync(path.join(__dirname, 'sencilla.html'), sencilla);
console.log('sencilla.html', sencilla.length);
