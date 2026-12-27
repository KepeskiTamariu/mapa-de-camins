// Horas de sol calculadas en el propio navegador (fórmulas de la NOAA, error de uno o dos minutos).
const Sol = (() => {
  const R = Math.PI / 180, DIA = 86400000;
  // altura: -0.833 = puesta de sol; -6 = ya es de noche a efectos prácticos.
  function horas(fecha, lat, lon, altura = -0.833) {
    const medio = new Date(fecha); medio.setHours(12, 0, 0, 0);
    const n = Math.round(medio / DIA + 2440587.5 - 2451545 + lon / 360);
    const j = n - lon / 360;
    const M = (357.5291 + 0.98560028 * j) % 360;
    const C = 1.9148 * Math.sin(M * R) + 0.02 * Math.sin(2 * M * R) + 0.0003 * Math.sin(3 * M * R);
    const L = (M + C + 180 + 102.9372) % 360;
    const paso = 2451545 + j + 0.0053 * Math.sin(M * R) - 0.0069 * Math.sin(2 * L * R);
    const dec = Math.asin(Math.sin(L * R) * Math.sin(23.44 * R));
    const w = Math.acos((Math.sin(altura * R) - Math.sin(lat * R) * Math.sin(dec)) / (Math.cos(lat * R) * Math.cos(dec))) / R;
    const aFecha = jd => new Date((jd - 2440587.5) * DIA);
    return { sale: aFecha(paso - w / 360), pone: aFecha(paso + w / 360) };
  }

  // Compara un recorrido con la luz del día. Devuelve null si todo va con luz y margen.
  function aviso(salida, segundos, lat, lon) {
    const llegada = new Date(+salida + segundos * 1000);
    const hoy = horas(salida, lat, lon), oscuro = horas(salida, lat, lon, -6).pone, claro = horas(salida, lat, lon, -6).sale;
    if (llegada > oscuro) return { tipo: 'noche', llegada, pone: hoy.pone, parte: Math.min(1, (llegada - Math.max(+oscuro, +salida)) / (llegada - salida)) };
    if (salida < claro) return { tipo: 'madrugada', llegada, sale: hoy.sale };
    if (llegada > +hoy.pone - 45 * 60000) return { tipo: 'justo', llegada, pone: hoy.pone };
    return { tipo: 'bien', llegada, pone: hoy.pone };
  }
  return { horas, aviso };
})();
if (typeof module !== 'undefined') module.exports = Sol;
