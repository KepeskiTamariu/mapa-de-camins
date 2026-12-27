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
  metros: { camino: 0, calle: 0, tranquila: 0, trafico } });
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
