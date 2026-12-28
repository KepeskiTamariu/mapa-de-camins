const test = require('node:test'), assert = require('node:assert');
const Ruta = require('../src/ruta.js');
const cab = ['Longitude', 'Latitude', 'Distance', 'WayTags', 'NodeTags'];
const geo = filas => ({ features: [{
  geometry: { coordinates: [[2, 42, 0], [2.001, 42, 0], [2.002, 42, 0], [2.003, 42, 0]] },
  properties: { 'track-length': '250', 'filtered ascend': '10', 'total-time': '200', messages: [cab, ...filas] } }] });

test('separa camino y carretera, y suma los metros', () => {
  const r = Ruta.interpretar(geo([['2002000', '42000000', '160', 'highway=track', ''], ['2003000', '42000000', '90', 'highway=tertiary', '']]));
  assert.deepEqual(r.tramos.map(t => [t.tipo, t.puntos.length]), [['camino', 3], ['trafico', 2]]);
  assert.equal(r.carretera, 90);
  assert.equal(r.prohibida, false);
});
test('detecta tramos y puertas privados', () => {
  assert.ok(Ruta.interpretar(geo([['2003000', '42000000', '250', 'highway=track access=private', '']])).prohibida);
  assert.ok(Ruta.interpretar(geo([['2003000', '42000000', '250', 'highway=track', 'barrier=gate access=private']])).prohibida);
  assert.ok(!Ruta.prohibido({ access: 'private', foot: 'yes' }));
  assert.ok(Ruta.prohibido({ access: 'yes', foot: 'no' }));
});
test('clasifica las vías', () => {
  assert.equal(Ruta.tipo({ highway: 'unclassified' }), 'tranquila');
  assert.equal(Ruta.tipo({ highway: 'unclassified', surface: 'gravel' }), 'camino');
  assert.equal(Ruta.tipo({ highway: 'primary_link' }), 'trafico');
  assert.equal(Ruta.tipo({ highway: 'residential' }), 'calle');
});
test('textos', () => {
  assert.equal(Ruta.distanciaTexto(23911), '23,9 km');
  assert.equal(Ruta.tiempoTexto(20117), '5 h 35 min');
  assert.equal(Ruta.explicarError('target island detected for section 0').tipo, 'sin-ruta');
});

const ruta = (lat, seg, trafico, km = 10) => ({ coords: [[lat, 2], [lat, 2 + km / 83]], segundos: seg, distancia: km * 1000, prohibida: false,
  carretera: trafico, metros: { camino: 0, calle: 0, tranquila: 0, trafico }, partes: [] });
test('elige hasta tres rutas y respeta el rodeo', () => {
  const c = [ruta(42, 1000, 5000), ruta(42.01, 1200, 2500), ruta(42.02, 1900, 0)];
  assert.deepEqual(Ruta.elegir(c, 1).rutas.map(x => x.clase), ['rapida', 'equilibrada', 'sin']);
  const corto = Ruta.elegir(c, 0.3);
  assert.deepEqual(corto.rutas.map(x => x.ruta.segundos), [1000, 1200]);
  assert.equal(corto.fuera.segundos, 1900);
  assert.equal(Ruta.elegir(c, 0).rutas.length, 1);
});
test('enseña una sola si son casi iguales, y nunca una prohibida', () => {
  assert.equal(Ruta.elegir([ruta(42, 1000, 300), ruta(42, 1050, 200)], 1).rutas.length, 1);
  assert.equal(Ruta.elegir([{ ...ruta(42, 1000, 0), prohibida: true }], 1), null);
});
test('permisos de bici separados de los de a pie', () => {
  assert.ok(Ruta.prohibido({ bicycle: 'no' }, 'bici'));
  assert.ok(!Ruta.prohibido({ bicycle: 'no' }, 'pie'));
  assert.ok(!Ruta.prohibido({ foot: 'no' }, 'bici'));
  assert.ok(!Ruta.prohibido({ access: 'private', vehicle: 'no', bicycle: 'yes' }, 'bici'));
  assert.ok(Ruta.dudoso({ highway: 'path' }, 'bici'));
  assert.ok(!Ruta.dudoso({ highway: 'path', 'mtb:scale': '1' }, 'bici'));
});

test('confianza: sin datos es baja, y se explica', () => {
  const c = (t, n, m) => Ruta.confianza(t, n, m).nivel;
  assert.equal(c({ highway: 'track' }), 0);
  assert.equal(c({ highway: 'path' }), 0);
  assert.equal(c({}), 0);
  assert.equal(c({ highway: 'track', tracktype: 'grade2' }), 2);
  assert.equal(c({ highway: 'path', route_hiking_lwn: 'yes' }), 1);
  assert.equal(c({ highway: 'path', route_hiking_lwn: 'yes', surface: 'ground' }), 2);
  assert.equal(c({ highway: 'path', route_hiking_lwn: 'yes', surface: 'ground' }, {}, 'bici'), 0);
  assert.equal(c({ highway: 'track', tracktype: 'grade1' }, { barrier: 'gate' }), 1);
  assert.equal(c({ highway: 'track', tracktype: 'grade1' }, { barrier: 'gate', foot: 'yes' }), 2);
  assert.ok(Ruta.confianza({ highway: 'track' }).motivo);
});
test('agrupa los tramos por revisar', () => {
  const r = Ruta.interpretar(geo([['2001000', '42000000', '80', 'highway=track', ''], ['2002000', '42000000', '80', 'highway=path', ''], ['2003000', '42000000', '90', 'highway=residential', '']]));
  const g = Ruta.porRevisar(r, 0);
  assert.equal(g.length, 1);
  assert.equal(g[0].metros, 160);
  assert.equal(g[0].motivos.length, 2);
  assert.deepEqual(r.confianza, [160, 0, 90]);
});

test('una puerta solo rebaja el final del tramo', () => {
  const r = Ruta.interpretar(geo([['2003000', '42000000', '250', 'highway=track tracktype=grade1', 'barrier=gate']]));
  assert.deepEqual(r.partes.map(p => p.nivel), [2, 1]);
  assert.ok(r.confianza[1] < 100);
});

const Riesgos = require('../src/riesgos.js'), Sol = require('../src/sol.js');
const conRio = (via, brunnel) => Riesgos.cruces(Ruta.interpretar(geo([['2003000', '42000000', '250', via, '']])),
  [{ capa: 'waterway', p: { class: 'stream', name: 'Riera X', brunnel }, puntos: [[41.999, 2.0015], [42.001, 2.0015]] }]);
test('cruces de riera: sin puente, con puente y canalizada', () => {
  assert.equal(conRio('highway=track').agua[0].nombre, 'Riera X');
  assert.equal(conRio('highway=track bridge=yes').agua.length, 0);
  assert.deepEqual([conRio('highway=track', 'tunnel').agua.length, conRio('highway=track', 'tunnel').bajo.length], [0, 1]);
});
test('los vados cuentan aunque la riera no esté en el mapa', () => {
  assert.equal(Riesgos.cruces(Ruta.interpretar(geo([['2003000', '42000000', '250', 'highway=track', 'ford=yes']])), []).agua[0].vado, 'yes');
});
test('zonas inundables: suma los metros y salta los puentes', () => {
  const r = v => Ruta.interpretar(geo([['2003000', '42000000', '250', v, '']]));
  assert.ok(Math.abs(Riesgos.zonas(r('highway=track'), p => p[1] > 2.0015 ? 10 : 0)[0].metros - 124) < 12);
  assert.equal(Riesgos.zonas(r('highway=track bridge=yes'), () => 10).length, 0);
});
test('horas de sol y aviso de noche en Vic', () => {
  const s = Sol.horas(new Date('2026-12-28T09:00:00+01:00'), 41.93, 2.25), utc = d => d.getUTCHours() * 60 + d.getUTCMinutes();
  assert.ok(Math.abs(utc(s.pone) - (16 * 60 + 25)) < 6, s.pone.toISOString());
  assert.ok(Math.abs(utc(s.sale) - (7 * 60 + 15)) < 6, s.sale.toISOString());
  const a = (h, seg) => Sol.aviso(new Date(`2026-12-28T${h}:00+01:00`), seg, 41.93, 2.25).tipo;
  assert.deepEqual([a('09:00', 3600), a('15:00', 4 * 3600), a('15:00', 2 * 3600), a('05:00', 3600)], ['bien', 'noche', 'justo', 'madrugada']);
});
test('GPX con marcas y sin caracteres rotos', () => {
  const x = Ruta.gpx(Ruta.interpretar(geo([['2003000', '42000000', '250', 'highway=track', '']])), 'A & B', [{ p: [42, 2], nombre: 'Riera <X>' }]);
  assert.match(x, /A &amp; B/); assert.match(x, /Riera &lt;X&gt;/); assert.equal(x.match(/<trkpt/g).length, 4);
});
test('cada trecho conserva solo sus puntos', () => {
  const r = Ruta.interpretar(geo([['2001000', '42000000', '80', 'highway=track', ''], ['2002000', '42000000', '80', 'highway=path', ''], ['2003000', '42000000', '90', 'highway=track', '']]));
  assert.deepEqual(r.trechos.map(t => t.puntos.length), [2, 2, 2]);
});

test('tiempo a pie con el método MIDE', () => {
  const g = geo([['2003000', '42000000', '4000', 'highway=path', '']]);
  g.features[0].properties['filtered ascend'] = '800';
  g.features[0].geometry.coordinates[3][2] = 800;
  assert.equal(Ruta.interpretar(g).segundos, 2.5 * 3600); // 2 h de subida y la mitad de 1 h de llano
  assert.equal(Ruta.interpretar(g, 'bici').segundos, 200);
});

test('admite una primera fila sin longitud en el punto de salida', () => {
  const r = Ruta.interpretar(geo([['2000000', '42000000', '0', 'highway=track', ''], ['2003000', '42000000', '250', 'highway=track', '']]));
  assert.equal(r.metros.camino, 250);
});

test('prefiere un camino fiable a uno dudoso aunque ninguno tenga carretera', () => {
  const r = (coord, segundos, nivel) => ({ coords: [[42, coord], [42.02, coord]], distancia: 6000, segundos, carretera: 0, prohibida: false,
    metros: { camino: 6000, calle: 0, tranquila: 0, trafico: 0 }, partes: [{ nivel, tipo: 'camino', metros: 6000 }] });
  const dudosa = r(2, 6000, 0), fiable = r(2.05, 7000, 2);
  assert.deepEqual(Ruta.elegir([dudosa, fiable], 0.5).rutas.map(x => x.ruta), [dudosa, fiable]);
});

test('suma los metros de túnel', () => {
  assert.equal(Ruta.interpretar(geo([['2003000', '42000000', '250', 'highway=cycleway tunnel=yes', '']]), 'bici').tunel, 250);
});

const Vuelta = require('../src/vuelta.js');
// Vuelta cuadrada inventada: "km" de largo, hacia un rumbo, con su subida.
const cuadrada = (km, subida, rumbo = 0, mas = {}) => {
  const l = km / 4 / 111.2, k = Math.cos(42 * Math.PI / 180), g = rumbo * Math.PI / 180, giro = (y, x) => [42 + y * Math.cos(g) - x * Math.sin(g), 2 + (y * Math.sin(g) + x * Math.cos(g)) / k];
  return { coords: [giro(0, 0), giro(l, 0), giro(l, l), giro(0, l), giro(0, 0)], distancia: km * 1000, subida, segundos: km * 900 + subida * 5, prohibida: false,
    carretera: 0, metros: { camino: km * 1000, calle: 0, tranquila: 0, trafico: 0 }, partes: [], trechos: [], ...mas };
};
test('vuelta: mide lo que se repite, en los dos sentidos', () => {
  assert.equal(Vuelta.repetido(cuadrada(8, 0)), 0);
  const iv = { coords: [[42, 2], [42.01, 2], [42, 2]] };
  assert.ok(Math.abs(Vuelta.repetido(iv) - 1112) < 5);
});
test('vuelta: la dificultad depende de la cuesta y del terreno', () => {
  assert.deepEqual([50, 300, 600].map(s => Vuelta.dificultad(cuadrada(10, s)).nivel), [0, 1, 2]);
  assert.equal(Vuelta.dificultad(cuadrada(10, 50, 0, { trechos: [{ sac: 'mountain_hiking', metros: 2000 }] })).nivel, 1);
});
test('vuelta: enseña hasta tres, de más suave a más dura, y nunca una privada', () => {
  const h = [[600, 0], [50, 90], [300, 180], [40, 270, { prohibida: true }]].map(([s, rumbo, mas]) => ({ rumbo, radio: 1500, ruta: cuadrada(10, s, rumbo, mas) }));
  const e = Vuelta.elegir(h, { tipo: 'km', valor: 10 });
  assert.deepEqual(e.rutas.map(r => r.subida), [50, 300, 600]);
  assert.ok(e.exactas);
  assert.equal(Vuelta.elegir(h, { tipo: 'km', valor: 30 }).rutas.length, 0);
});
test('vuelta: con tiempo no se pasa de lo pedido', () => {
  const con = h => ({ rumbo: 0, radio: 1, ruta: { ...cuadrada(10, 50), segundos: h * 3600 } });
  assert.equal(Vuelta.elegir([con(3.3)], { tipo: 'tiempo', valor: 3 }).exactas, false);
  assert.equal(Vuelta.elegir([con(2.6)], { tipo: 'tiempo', valor: 3 }).exactas, true);
});
test('vuelta: corrige el tamaño hasta acertar y no pide sin fin', () => {
  // Terreno inventado: cada rumbo da una vuelta distinta de larga para el mismo radio.
  const objetivo = { tipo: 'km', valor: 12 }, factor = r => 5 + r / 40, hechas = [];
  for (let p; (p = Vuelta.siguiente(hechas, objetivo));) hechas.push({ ...p, ruta: cuadrada(p.radio * factor(p.rumbo) / 1000, 60, p.rumbo) });
  const { rutas, exactas } = Vuelta.elegir(hechas, objetivo);
  assert.ok(exactas); assert.equal(rutas.length, 3); assert.ok(hechas.length <= Vuelta.MAX_PETICIONES);
  const mal = [];
  for (let p; (p = Vuelta.siguiente(mal, objetivo));) mal.push({ ...p, ruta: null });
  assert.ok(mal.length <= Vuelta.MAX_PETICIONES);
});
test('vuelta: quita los ramales de ida y vuelta y descuenta sus metros', () => {
  const P = [[2, 42, 100], [2.01, 42, 100], [2.01, 42.01, 100], [2.02, 42.01, 160], [2.01, 42.01, 100], [2, 42.01, 100], [2, 42, 100]], via = ['track', 'track', 'path', 'path', 'track', 'track'];
  const filas = via.map((v, i) => [String(Math.round(P[i + 1][0] * 1e6)), String(Math.round(P[i + 1][1] * 1e6)), '1000', 'highway=' + v, i === 2 ? 'barrier=gate access=private' : '']);
  const g = { features: [{ geometry: { coordinates: P }, properties: { 'track-length': '6000', 'filtered ascend': '60', 'total-time': '600', messages: [cab, ...filas] } }] };
  assert.ok(Ruta.interpretar(g).prohibida);
  const r = Ruta.interpretar(Vuelta.recortar(g));
  assert.deepEqual([r.coords.length, Math.round(r.distancia), r.subida, r.prohibida], [5, 4000, 0, false]);
  assert.ok(r.trechos.every(t => t.via === 'track'));
  assert.equal(Vuelta.repetido(r), 0);
});

const Seguir = require('../src/seguir.js');
// Vuelta cuadrada de unos 4 km, con salida y llegada en el mismo sitio.
const cuadro = Seguir.preparar([[42, 2], [42.009, 2], [42.009, 2.0121], [42, 2.0121], [42, 2]]);
test('en una vuelta distingue la salida de la llegada', () => {
  assert.ok(Seguir.ubicar(cuadro, [42.0001, 2]).avance < 50);
  const fin = Seguir.ubicar(cuadro, [42, 2.0002], { avance: cuadro.total - 80, hora: 0 }, 5000);
  assert.ok(cuadro.total - fin.avance < 40);
  // Con la pantalla apagada toda la vuelta: ha dado tiempo a hacerla entera.
  const tarde = Seguir.ubicar(cuadro, [42, 2.0001], { avance: 600, hora: 0 }, 3 * 3600e3);
  assert.ok(cuadro.total - tarde.avance < 40);
});
test('en un camino de ida y vuelta sigue el avance y no salta', () => {
  const l = Seguir.preparar([[42, 2], [42.02, 2], [42, 2]]);
  let antes = null;
  const paso = 0.0001, ida = Array.from({ length: 201 }, (_, i) => 42 + i * paso), todo = [...ida, ...ida.slice(0, -1).reverse()];
  todo.forEach((lat, i) => {
    const u = Seguir.ubicar(l, [lat, 2.00005], antes, i * 9000);
    assert.ok(Math.abs(u.avance - i / 400 * l.total) < 60, `paso ${i}: ${u.avance}`);
    antes = { avance: u.avance, hora: i * 9000 };
  });
});
test('mide la distancia a la ruta y avisa según la precisión', () => {
  const u = Seguir.ubicar(cuadro, [42.0045, 1.999]);
  assert.ok(Math.abs(u.metros - 82.7) < 2);
  assert.equal(Seguir.situacion(82, 10), 'fuera');
  assert.equal(Seguir.situacion(82, 70), 'dentro');
  assert.equal(Seguir.situacion(5, 900), 'imprecisa');
  assert.equal(Seguir.situacion(9000, 10), 'lejos');
});
test('guarda el mapa de alrededor aunque los puntos estén separados', () => {
  const b = Seguir.baldosas([[42, 2], [42, 2.1]]), z16 = b.filter(k => k.startsWith('16/')).map(k => +k.split('/')[1]);
  const xs = [...new Set(z16)].sort((a, c) => a - c);
  assert.equal(xs.length, xs[xs.length - 1] - xs[0] + 1);
  assert.equal(new Set(b).size, b.length);
});
test('las flechas apuntan en el sentido de la marcha', () => {
  const f = Seguir.flechas(cuadro, cuadro.total / 4).map(x => (Math.round(x.giro) + 360) % 360);
  assert.deepEqual(f, [0, 90, 180, 270]);
});

const Perfil = require('../src/perfil.js');
// Camino recto hacia el norte con una altura cada 100 m.
const cuestaRuta = (alturas, trechos) => { const coords = alturas.map((_, i) => [42 + i * 100 / 111195, 2]), distancia = (alturas.length - 1) * 100; return { coords, alturas, distancia, segundos: 3600, trechos: trechos && trechos.map(t => ({ ritmo: 5, inicio: 0, metros: distancia, puntos: coords, etiquetas: {}, ...t })) }; };
const hasta = (n, f) => Array.from({ length: n + 1 }, (_, i) => f(i));
test('perfil: separa subida, llano y bajada, y el tiempo suma lo mismo', () => {
  const p = Perfil.calcular(cuestaRuta([...hasta(20, i => 500 + i * 10), ...hasta(19, () => 700), ...hasta(20, i => 700 - i * 8)], [{}]));
  assert.deepEqual(p.tramos.map(t => t.clase), ['sube', 'llano', 'baja']);
  assert.ok(Math.abs(p.tramos[0].media - 0.1) < 0.01); assert.ok(Math.abs(p.tramos[0].desnivel - 200) < 8);
  assert.ok(Math.abs(p.tramos.reduce((a, t) => a + t.segundos, 0) - 3600) < 3);
  assert.ok(Math.abs(p.tramos.reduce((a, t) => a + t.metros, 0) - p.distancia) < 1);
  assert.ok(p.tramos[0].segundos > p.tramos[1].segundos);
});
test('perfil: un puente no baja al fondo del valle', () => {
  const z = hasta(20, i => i > 8 && i < 12 ? 400 : 500);
  assert.ok(Perfil.calcular(cuestaRuta(z, [{ salva: true }])).min > 499);
  assert.ok(Perfil.calcular(cuestaRuta(z, [{}])).min < 450);
});
test('perfil: funciona sin datos de firme y dice que no hay si faltan las alturas', () => {
  const p = Perfil.calcular(cuestaRuta(hasta(30, i => 100 + i * 6)));
  assert.equal(p.firmes, null); assert.equal(p.tramos[0].clase, 'sube');
  assert.equal(Perfil.calcular(cuestaRuta(hasta(5, () => undefined))), null);
  const falta = hasta(30, i => i === 0 || i === 7 ? null : 100);
  assert.deepEqual([Perfil.calcular(cuestaRuta(falta)).min, Perfil.calcular(cuestaRuta(falta)).max], [100, 100]);
});
test('perfil: el firme no se inventa en los caminos', () => {
  const f = Perfil.firme;
  assert.deepEqual([f({ highway: 'path' }), f({ highway: 'track' }), f({ highway: 'tertiary' }), f({ highway: 'track', tracktype: 'grade4' }), f({ highway: 'track', surface: 'gravel' }), f({ highway: 'unclassified', surface: 'ground' }), f({ highway: 'service' })],
    ['sin', 'sin', 'duro', 'suelto', 'compacto', 'suelto', 'sin']);
});
test('bajar mucho a pie también cuenta para la dificultad', () => {
  const r = b => ({ ...cuadrada(10, 50), alturas: [b, 0] });
  assert.deepEqual([Vuelta.dificultad(r(0)).nivel, Vuelta.dificultad(r(900)).nivel, Vuelta.dificultad(r(900), 'bici').nivel], [0, 2, 0]);
});

const Transporte = require('../src/transporte.js');
// Servicio 0: días 1 y 2; servicio 1: solo el día 1. Paradas 0 y 1 juntas, 2 a unos 11 km al este.
const pt = { inicio: '2026-12-27', servicios: ['6', '2'], lineas: [['488', 'Vic - Sau', 0]], notas: ['Servei a la demanda'], fuentes: [{ nombre: 'bus', desde: '2026-12-28', hasta: '2026-12-29' }],
  paradas: [['Plaça', 'Vic', 42.0012, 2.0012, 0], ['Vic (estació)', 'Vic', 42.0042, 2.0012, 0], ['Sau', 'Sau', 42.0012, 2.1312, 0]] };
const zonasPt = {
  '420_20': { v: [[0, 0, 2, 0, [], 7], [0, 1, 2, 0, [0], 8]], p: { 0: [600, 0, 16 + 0, 1430, 1, 16 + 3], 1: [605, 0, 16 + 0, 1450, 1, 48 + 3] } },
  '420_21': { v: [[0, 0, 2, 0, [], 7], [0, 1, 2, 0, [0], 8]], p: { 2: [640, 0, 32 + 3, 1480, 1, 32 + 3] } } };
test('horarios: días de servicio y viajes que pasan de medianoche', () => {
  assert.deepEqual([0, 1, 2, 3].map(n => Transporte.circula(pt, 0, n)), [false, true, true, false]);
  assert.equal(Transporte.numeroDia(pt, '2026-12-28'), 1);
  assert.ok(Transporte.cubre(pt, '2026-12-28', 0) && !Transporte.cubre(pt, '2026-12-30', 0) && !Transporte.cubre(pt, '2026-12-27', 0));
  assert.deepEqual(Transporte.pasos(pt, zonasPt['420_20'], 1, 1).map(x => x.min), [605]);
  assert.deepEqual(Transporte.pasos(pt, zonasPt['420_20'], 1, 2).map(x => x.min), [10, 605]);
});
test('horarios: llegar, volver y directos', () => {
  const vic = Transporte.cerca(pt, [42.0012, 2.0012]), sau = Transporte.cerca(pt, [42.0012, 2.1312]);
  assert.deepEqual(vic.map(x => x.i), [0, 1]);
  const v = Transporte.salidas(pt, zonasPt, vic, 1, 599);
  assert.deepEqual(v.despues.map(x => [x.min, x.parada]), [[600, 0], [1430, 0]]);
  assert.equal(Transporte.salidas(pt, zonasPt, vic, 2, 700).despues.length, 0);
  assert.deepEqual(Transporte.llegadas(pt, zonasPt, sau, 1, 645).antes.map(x => x.min), [640]);
  assert.equal(Transporte.llegadas(pt, zonasPt, sau, 1, 639).antes.length, 0);
  assert.deepEqual(Transporte.directos(pt, zonasPt, vic, sau, 1).map(x => [x.sube.min, x.baja.orden]), [[600, 640], [1430, 1480]]);
  assert.equal(Transporte.directos(pt, zonasPt, vic, vic, 1).filter(x => x.sube.min === 600).length, 0);
});
test('horarios: textos', () => {
  assert.equal(Transporte.nombre(pt, 0), 'Plaça, Vic');
  assert.equal(Transporte.nombre(pt, 1), 'Vic (estació)');
  assert.equal(Transporte.linea(pt, 0), 'Bus 488');
  assert.equal(Transporte.hora(1450), '00:10');
});

const Servicios = require('../src/servicios.js');
// Una recta de unos 8,3 km hacia el este por el paralelo 42; "ida y vuelta" la recorre dos veces.
const recta = hasta(101, i => [42, 2 + i * 0.001]), servida = (puntos, coords = recta) => Servicios.enRuta(puntos, { coords, distancia: require('../src/seguir.js').preparar(coords).total });
test('fuentes: solo las que están cerca, en orden y con su kilómetro', () => {
  const r = servida([[0, 42.001, 2.08, 'B'], [0, 42, 2.02, 'A'], [0, 42.0025, 2.05, 'lejos'], [3, 42.004, 2.05, 'Refugi'], [3, 42.006, 2.05, 'lejos']]);
  assert.deepEqual(r.agua.map(x => x.punto[3]), ['A', 'B']); assert.deepEqual(r.refugios.map(x => x.punto[3]), ['Refugi']);
  assert.ok(Math.abs(r.agua[0].pasos[0].km - 1653) < 10); assert.ok(Math.abs(r.agua[1].pasos[0].metros - 111) < 2);
});
test('fuentes: el tramo sin agua solo cuenta la que consta como potable', () => {
  const r = servida([[0, 42, 2.02, ''], [1, 42, 2.06, ''], [2, 42, 2.08, '']]);
  assert.ok(Math.abs(r.seco.desde - 1653) < 10 && r.seco.hasta > 8200 && !r.seco.total);
  assert.ok(servida([[1, 42, 2.06, '']]).seco.total);
});
test('fuentes: las muy juntas salen como una, la potable primero', () => {
  const r = servida([[1, 42, 2.02, 'x'], [0, 42.001, 2.022, 'y'], [0, 42, 2.05, 'z']]);
  assert.deepEqual(r.agua.map(x => [x.punto[3], x.mas]), [['y', 1], ['z', 0]]);
});
test('fuentes: en una ida y vuelta se pasa dos veces, y al volver aún queda una', () => {
  const r = servida([[0, 42, 2.02, 'A']], [...recta, ...recta.slice(0, -1).reverse()]);
  assert.equal(r.agua[0].pasos.length, 2);
  assert.ok(Servicios.proximo(r.agua, 5000).km > 14000); assert.equal(Servicios.proximo(r.agua, 16000), null);
  assert.equal(Servicios.proximo(r.agua, 0, p => p[0] === 1), null);
});
test('fuentes: textos sin prometer de más', () => {
  assert.equal(Servicios.nombre([1, 0, 0, '', { manantial: 1 }]), 'Manantial sin nombre');
  assert.equal(Servicios.nombre([5, 0, 0, '', { tipo: 'rock_shelter' }]), 'Abrigo de roca');
  assert.equal(Servicios.nombre([5, 0, 0, '']), 'Cobijo');
  assert.deepEqual(Servicios.notas([0, 0, 0, 'font', { legal: 0, seca: 1 }]), ['Consta como potable', 'Sin control sanitario', 'Puede estar seca según la época']);
});

const Enlace = require('../src/enlace.js');
const paseo = Array.from({ length: 200 }, (_, i) => [41.95 + Math.sin(i / 20) * 0.01, 2.2 + i * 0.0006]);
const envioDe = (extra = {}) => ({ modo: 'pie', titulo: 'Vic - Tavertet a pie · ñ "ü"', nivel: 3, forma: 'puntos', metros: Seguir.preparar(paseo).total,
  puntos: [{ p: paseo[0], texto: 'Vic' }, { p: [41.951234, 2.25], texto: '' }, { p: paseo[199], texto: 'Tavertet' }], guia: Enlace.guia(paseo), ...extra });
test('enlace: ida y vuelta de los datos, corto y dentro de un mensaje', () => {
  const e = envioDe(), t = 'https://ejemplo.cat/mapa/#' + Enlace.crear(e), r = Enlace.leer(`Mira esta ruta:\n${t}\n¿Vamos?`);
  assert.ok(t.length < 500, t.length); assert.match(t, /[a-z0-9]$/);
  assert.equal(r.titulo, e.titulo); assert.equal(r.forma, 'puntos'); assert.deepEqual(r.puntos.map(x => x.texto), ['Vic', '', 'Tavertet']);
  assert.ok(r.puntos.every((x, i) => Seguir.distancia(x.p, e.puntos[i].p) < 0.2));
  assert.ok(r.guia.every((p, i) => Seguir.distancia(p, e.guia[i]) < 1.5));
  const v = Enlace.leer('#' + Enlace.crear(envioDe({ modo: 'bici', forma: 'vuelta', radio: 1800, rumbo: 90, puntos: [{ p: paseo[0], texto: 'Vic' }] })));
  assert.deepEqual([v.modo, v.forma, v.radio, v.rumbo], ['bici', 'vuelta', 1800, 90]);
});
test('enlace: los cortados, cambiados o raros no se abren', () => {
  const t = '#' + Enlace.crear(envioDe());
  assert.equal(Enlace.leer('hola'), null); assert.equal(Enlace.leer(''), null);
  for (const malo of [t.slice(0, -1), t.slice(0, 80), t.replace('1.W', '1.X'), '#r=1.', '#r=1.a.b.c']) assert.ok(Enlace.leer(malo).error, malo);
  assert.match(Enlace.leer(t.replace('r=1.', 'r=2.')).error, /más nueva/);
  assert.ok(Enlace.leer('#' + Enlace.crear(envioDe({ puntos: [{ p: [48.8, 2.3], texto: 'París' }, { p: paseo[0], texto: '' }] }))).error);
});
test('enlace: reconoce si la ruta calculada es la enviada', () => {
  const e = envioDe(), ruta = coords => ({ coords, distancia: Seguir.preparar(coords).total });
  assert.ok(Enlace.misma(ruta(paseo), e));
  assert.ok(!Enlace.misma(ruta(paseo.slice().reverse()), e));
  assert.ok(!Enlace.misma(ruta(paseo.map(([a, b], i) => [i > 90 && i < 120 ? a + 0.002 : a, b])), e));
  const doble = [...paseo, ...paseo.slice(0, -1).reverse()];
  assert.ok(Enlace.misma(ruta(doble), { metros: Seguir.preparar(doble).total, guia: Enlace.guia(doble) }));
});
test('GPX: dice si es a pie o en bici', () => {
  assert.match(Ruta.gpx({ coords: [[42, 2]], alturas: [100] }, 'x', [], 'bici'), /<name>x<\/name><type>cycling<\/type><trkseg>/);
});

const Senderos = require('../src/senderos.js');
// Recorrido recto hacia el este; 0,001 grados de longitud son unos 83 m a esta latitud.
const linea = (a, b, lat = 4200000) => [lat, 200000 + a, 0, b - a];
const paseoRecto = (tipo = 'camino', n = 40) => { const puntos = Array.from({ length: n + 1 }, (_, i) => [42, 2 + i * 0.001]); return { coords: puntos, trechos: [{ puntos, metros: Seguir.preparar(puntos).total, tipo }] }; };
const GR = ['pie', 'n', 'GR-3', 'Sender Central'], PR = ['pie', 'r', 'PR C-40', 'x'], VV = ['verde', 'r', '1', 'Via Verda'], BI = ['bici', 'l', '5', 'Sant Grau'];
test('senderos: siglas claras, y el nombre cuando el número no dice nada', () => {
  assert.deepEqual([GR, PR, VV, ['pie', 'l', 'SL-C 51', 'y'], ['pie', 'n', 'GR 151', '']].map(r => Senderos.describir(r).corto), ['GR 3', 'PR-C 40', 'Via Verda', 'SL-C 51', 'GR 151']);
});
test('senderos: dice por cuál se va, salta huecos cortos y deja los cruces', () => {
  const datos = [{ rutas: [GR, PR], lineas: [[[0], linea(0, 1000)], [[0], linea(1100, 2000)], [[1], linea(1500, 3500)], [[1], [4199900, 200500, 200, 0]]] }];
  const { tramos } = Senderos.enRuta(datos, paseoRecto());
  assert.deepEqual(tramos.map(t => [t.nombre, Math.round(t.inicio / 100), Math.round(t.metros / 100)]), [['GR 3', 0, 17], ['PR-C 40', 17, 12]]);
  assert.equal(Senderos.en({ tramos }, 100).nombre, 'GR 3'); assert.equal(Senderos.proximo({ tramos }, 100).nombre, 'PR-C 40'); assert.equal(Senderos.en({ tramos }, 3200), null);
});
test('senderos: uno paralelo a 30 m no cuenta, y las rutas de bici por carretera no salen a pie', () => {
  assert.deepEqual(Senderos.enRuta([{ rutas: [GR], lineas: [[[0], linea(0, 4000, 4200027)]] }], paseoRecto()).tramos, []);
  const bici = [{ rutas: [BI], lineas: [[[0], linea(0, 4000)]] }];
  assert.equal(Senderos.enRuta(bici, paseoRecto('trafico')).tramos.length, 0);
  assert.equal(Senderos.enRuta(bici, paseoRecto('trafico'), 'bici').tramos.length, 1);
  assert.deepEqual(Senderos.enRuta([{ rutas: [GR], lineas: [[[0], linea(0, 4000)]] }], paseoRecto(), 'bici'), { tramos: [], otras: ['GR 3'] });
});
test('senderos: la carretera no cuenta como camino señalizado', () => {
  const t = (tipo, etiquetas) => ({ tipo, metros: 100, etiquetas });
  const r = { trechos: [t('camino', { route_hiking_nwn: 'yes' }), t('trafico', { route_hiking_nwn: 'yes' }), t('camino', { route_bicycle_rcn: 'yes' }), t('camino', {})] };
  assert.equal(Ruta.senalizados(r), 200); assert.equal(Ruta.senalizados(r, 'bici'), 100);
});
