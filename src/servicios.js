// Fuentes y refugios junto a una ruta. Sin mapa ni red, para poder probarlo aparte. El archivo lo hace fuentes/generar.py.
const Servicios = (Seguir => {
  // Cada punto: [clase, latitud, longitud, nombre, datos].
  const CLASES = [
    { tipo: 'agua', nombre: 'Fuente', detalle: 'Consta como potable' },
    { tipo: 'agua', nombre: 'Fuente', detalle: 'No consta si es potable' },
    { tipo: 'agua', nombre: 'Fuente no potable', detalle: 'Consta como no potable' },
    { tipo: 'refugio', nombre: 'Refugio guardado', detalle: 'Refugio guardado. Llama antes: puede estar cerrado o lleno' },
    { tipo: 'refugio', nombre: 'Refugio libre', detalle: 'Refugio sin guarda. No consta en qué estado está' },
    { tipo: 'refugio', nombre: 'Cobijo', detalle: 'Techo o cobijo sencillo, no para dormir' }
  ];
  const COBIJOS = { lean_to: 'Cobertizo abierto', picnic_shelter: 'Techo de área de pícnic', rock_shelter: 'Abrigo de roca', weather_shelter: 'Cobijo para el mal tiempo' };
  const CERCA = { agua: 200, refugio: 500 }; // metros en línea recta a los que se considera "en el camino"
  const JUNTAS = 400; // fuentes a menos de estos metros de ruta se enseñan como una

  const datosDe = p => p[4] || {};
  const tipo = p => CLASES[p[0]].tipo;
  const nombre = p => p[3] ? p[3].replace(/^./, c => c.toUpperCase()) : p[0] === 5 && COBIJOS[datosDe(p).tipo] || (p[0] === 1 && datosDe(p).manantial ? 'Manantial' : CLASES[p[0]].nombre) + (p[0] === 5 ? '' : ' sin nombre');
  // Lo que se sabe del punto, en frases sueltas.
  function notas(p) {
    const d = datosDe(p), out = [CLASES[p[0]].detalle];
    if (d.legal === 0) out.push('Sin control sanitario');
    if (d.seca) out.push('Puede estar seca según la época');
    if (p[0] === 5 && p[3] && COBIJOS[d.tipo]) out.push(COBIJOS[d.tipo]);
    if (/^\d+$/.test(d.plazas || '')) out.push(d.plazas === '1' ? '1 plaza' : d.plazas + ' plazas');
    if (d.llave) out.push('Puede tener el acceso limitado');
    return out;
  }

  // Veces que la ruta pasa cerca de un punto: [{ km, metros }]. En una ida y vuelta son dos.
  function pasadas(linea, p, radio) {
    const kx = Math.cos(p[1] * Math.PI / 180) * 111195, ky = 111195, out = [];
    let cur = null;
    for (let i = 1; i < linea.coords.length; i++) {
      const a = linea.coords[i - 1], b = linea.coords[i];
      const ax = (a[1] - p[2]) * kx, ay = (a[0] - p[1]) * ky, dx = (b[1] - a[1]) * kx, dy = (b[0] - a[0]) * ky, l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0, metros = Math.hypot(ax + t * dx, ay + t * dy);
      if (metros > radio) continue;
      const km = linea.km[i - 1] + t * (linea.km[i] - linea.km[i - 1]);
      if (cur && linea.km[i - 1] - cur.fin < 500) { cur.fin = linea.km[i]; if (metros < cur.metros) { cur.km = km; cur.metros = metros; } }
      else out.push(cur = { km, metros, fin: linea.km[i] });
    }
    return out.map(({ km, metros }) => ({ km, metros }));
  }

  // { agua, refugios, seco }. Cada elemento: { punto, pasos: [{ km, metros }], mas }. "mas" = otras fuentes al lado que no se repiten.
  // seco = el tramo más largo sin agua que conste como potable: { desde, hasta, total }.
  function enRuta(puntos, ruta) {
    const linea = Seguir.preparar(ruta.coords), escala = linea.total ? ruta.distancia / linea.total : 1;
    let s = 90, n = -90, o = 180, e = -180;
    for (const [lat, lon] of ruta.coords) { s = Math.min(s, lat); n = Math.max(n, lat); o = Math.min(o, lon); e = Math.max(e, lon); }
    const cerca = puntos.filter(p => p[1] > s - 0.006 && p[1] < n + 0.006 && p[2] > o - 0.008 && p[2] < e + 0.008)
      .map(punto => ({ punto, mas: 0, pasos: pasadas(linea, punto, CERCA[tipo(punto)]).map(x => ({ km: x.km * escala, metros: x.metros })) }))
      .filter(x => x.pasos.length).sort((a, b) => a.pasos[0].km - b.pasos[0].km);
    const agua = [];
    let grupo = null;
    for (const x of cerca) {
      if (tipo(x.punto) !== 'agua') continue;
      if (!grupo || x.pasos[0].km - grupo.desde > JUNTAS) { grupo = { desde: x.pasos[0].km, x: [] }; agua.push(grupo); }
      grupo.x.push(x);
    }
    const potables = cerca.filter(x => x.punto[0] === 0).flatMap(x => x.pasos.map(q => q.km)).sort((a, b) => a - b);
    const hitos = [0, ...potables, ruta.distancia];
    let seco = { desde: 0, hasta: 0 };
    for (let i = 1; i < hitos.length; i++) if (hitos[i] - hitos[i - 1] > seco.hasta - seco.desde) seco = { desde: hitos[i - 1], hasta: hitos[i] };
    return {
      agua: agua.map(({ x }) => ({ ...x.reduce((a, b) => b.punto[0] < a.punto[0] || b.punto[0] === a.punto[0] && b.pasos[0].metros < a.pasos[0].metros ? b : a), mas: x.length - 1 })),
      refugios: cerca.filter(x => tipo(x.punto) === 'refugio'),
      seco: { ...seco, total: !potables.length }
    };
  }

  // Lo próximo que queda por delante: { punto, km, metros }, o null.
  function proximo(lista, avance, vale = () => true) {
    let mejor = null;
    for (const x of lista) if (vale(x.punto)) for (const q of x.pasos) if (q.km > avance && (!mejor || q.km < mejor.km)) mejor = { punto: x.punto, ...q };
    return mejor;
  }

  return { CLASES, CERCA, tipo, datosDe, nombre, notas, enRuta, proximo };
})(typeof module !== 'undefined' ? require('./seguir.js') : Seguir);
if (typeof module !== 'undefined') module.exports = Servicios;
