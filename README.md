# Mapa de camins

Web para planificar rutas a pie y en bici por Cataluña con la mínima carretera posible, de un sitio a otro o en ruta circular por tiempo o kilómetros. Versión de prueba.

- Se puede guardar una ruta con su mapa y seguirla sin cobertura (`src/guia.js`, `src/seguir.js`, `sw.js`). Lo guardado y la posición se quedan en el aparato. Envía los puntos a BRouter y las búsquedas a Nominatim; pide mapas de la zona al ICGC y al MITECO.
- Cada ruta enseña su perfil de desnivel, el tiempo y el firme de cada tramo y una dificultad orientativa (`src/perfil.js`, `src/grafico.js`).
- Las rutas son orientativas: compruébalas antes de salir.
- `node construir.js` genera `index.html` a partir de `src/`. Pruebas: `node --test test/ruta.test.js`.

Datos: mapa © ICGC (CC BY) · caminos © colaboradores de OpenStreetMap (ODbL) · zonas inundables © MITECO (CC BY) · rutas: BRouter · visor: Leaflet.
