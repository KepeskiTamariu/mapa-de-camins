# Mapa de camins

Web para planificar rutas a pie y en bici por Cataluña con la mínima carretera posible, de un sitio a otro o en ruta circular por tiempo o kilómetros. Versión de prueba.

- Se puede guardar una ruta con su mapa y seguirla sin cobertura (`src/guia.js`, `src/seguir.js`, `sw.js`). Lo guardado y la posición se quedan en el aparato. Envía los puntos a BRouter y las búsquedas a Nominatim; pide mapas de la zona al ICGC y al MITECO.
- Cada ruta enseña su perfil de desnivel, el tiempo y el firme de cada tramo y una dificultad orientativa (`src/perfil.js`, `src/grafico.js`).
- Enseña paradas de bus y estaciones de tren, deja empezar o acabar en ellas y dice cómo llegar y volver ese día (`src/paradas.js`, `src/transporte.js`). Los horarios se rehacen solos dos veces por semana (`transporte/`, `.github/workflows/horarios.yml`).
- Enseña fuentes y refugios en el mapa, dice cuáles quedan en el camino y el tramo más largo sin agua potable que conste (`src/servicios.js`, `src/fuentes.js`). Los datos se rehacen solos una vez al mes a partir de OpenStreetMap (`fuentes/`, `.github/workflows/fuentes.yml`).
- Entre caminos parecidos prefiere los señalizados (GR, PR, vías verdes...), sin darles ventaja cuando van por carretera, y dice por cuál va cada tramo (`src/senderos.js`, `src/senales.js`). Los datos se rehacen solos una vez al mes a partir de OpenStreetMap (`senderos/`, `.github/workflows/senderos.yml`).
- Se pueden guardar rutas con nombre, enviarlas con un enlace y descargarlas en GPX (`src/enlace.js`). El recorrido va en el propio enlace, detrás de "#": no se guarda en ningún servidor.
- Con una ruta hecha, el mapa se puede ampliar a toda la pantalla, y desde "Iconos" se elige qué se dibuja encima: agua y refugios, nombres de senderos y paradas.
- Se abre para ir de A a B. "Ruta circular" abre una pantalla propia con tres preguntas (tiempo, salida, a pie o en bici), que se puede cerrar (`src/circular.js`).
- Se puede instalar en Android y iPhone como una app (`src/instalar.js`). La dirección acabada en `?instalar` abre las instrucciones.
- Las rutas son orientativas: compruébalas antes de salir.
- `node construir.js` genera `index.html` a partir de `src/`. Pruebas: `node --test test/ruta.test.js`.

Datos: mapa © ICGC (CC BY) · caminos, senderos señalizados, fuentes y refugios © colaboradores de OpenStreetMap (ODbL) · zonas inundables © MITECO (CC BY) · rutas: BRouter · horarios: Generalitat de Catalunya, Renfe (CC BY) y FGC · visor: Leaflet.

## Prueba: calcular en el propio aparato
`movil.html` es la misma web, pero las rutas las calcula el aparato de quien la usa (`src/motor-movil.js`, `motor/`) con los caminos de `caminos/`, que baja por zonas. Licencias en `motor/LICENCIAS.md`.
