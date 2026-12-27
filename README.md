# Mapa de camins

Web para planificar rutas a pie y en bici por Cataluña con la mínima carretera posible. Versión de prueba.

- No guarda ubicaciones. Envía los puntos a BRouter y las búsquedas a Nominatim (OpenStreetMap).
- Las rutas son orientativas: compruébalas antes de salir.
- `node construir.js` genera `index.html` a partir de `src/`. Pruebas: `node --test test/ruta.test.js`.

Datos: mapa © ICGC (CC BY) · caminos © colaboradores de OpenStreetMap (ODbL) · rutas: BRouter · visor: Leaflet.
