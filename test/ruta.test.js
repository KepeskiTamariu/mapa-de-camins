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
