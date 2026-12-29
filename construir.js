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
const html = leer('src/index.html').replace(/\/\*([A-Z_]+)\*\//g, (t, n) => piezas[n] ?? t);
fs.writeFileSync(path.join(__dirname, 'index.html'), html);
console.log('index.html', html.length);
