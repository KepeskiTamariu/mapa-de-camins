// node test/viaje.test.js
const assert = require('assert'), Viaje = require('../src/viaje.js'), Ruta = require('../src/ruta.js');
const { sitios } = require('../dormir/sitios.json'), VIC = [41.9304, 2.2545];
const recta = (a, b, vel = 5) => { const m = Ruta.metrosEntre(a, b) * 1.35, n = 20; return { coords: Array.from({ length: n + 1 }, (_, i) => [a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n]), distancia: m, segundos: m / vel / 1000 * 3600 * 1.3, subida: 0, carretera: 0, alturas: [] }; };
const pedir = async p => { const t = p.slice(1).map((q, i) => recta(p[i], q)); return { ruta: { ...t[0], coords: t.flatMap(x => x.coords), distancia: t.reduce((a, x) => a + x.distancia, 0), segundos: t.reduce((a, x) => a + x.segundos, 0) } }; };
(async () => {
  assert.equal(Viaje.diasEntre('2026-12-30', '2027-01-03'), 5);
  assert.equal(Viaje.dia('2027-03-27', 1), '2027-03-28'); // cambio de hora
  assert.equal(Viaje.diasEntre('2027-03-27', '2027-03-29'), 3);
  assert.equal(Viaje.diasPara(7.9 * 3600), 1); assert.equal(Viaje.diasPara(8.5 * 3600), 2); assert.equal(Viaje.diasPara(18.4 * 3600), 3);
  for (const dias of [2, 3, 5, 14, 30]) for (const [modo, limite] of [['pie', { tipo: 'tiempo', valor: 6 }], ['pie', { tipo: 'km', valor: 20 }], ['bici', { tipo: 'km', valor: 60 }]]) {
    const planes = Viaje.repartir({ sitios, origen: VIC, dias, limite, modo });
    assert(planes.length, 'sin plan');
    assert.equal(planes[0].noches.length, dias - 1);
    const { etapas, fallo } = await Viaje.calcular({ sitios, origen: VIC, plan: planes[0], limite, modo, pedir });
    assert(!fallo); assert.equal(etapas.length, dias);
    etapas.forEach((e, i) => { if (i) assert.strictEqual(e.desde, etapas[i - 1].fin); });
    assert.equal(etapas[dias - 1].fin, null);
    assert.equal(new Set(etapas.map(e => e.fin)).size, dias, 'repite noche');
    assert(etapas.filter(e => !Viaje.encaja(e.ruta, limite)).length <= dias * 0.15, `${dias} ${modo}: etapas fuera de medida`);
  }
  // Si el servicio se corta a mitad, se sigue desde donde estaba.
  const limite = { tipo: 'tiempo', valor: 6 }, plan = Viaje.repartir({ sitios, origen: VIC, dias: 6, limite, modo: 'pie' })[0];
  let n = 0, faltan = null;
  const r1 = await Viaje.calcular({ sitios, origen: VIC, plan, limite, modo: 'pie', pedir: async p => ++n > 3 ? { fallo: { tipo: 'otro' } } : pedir(p), alCambiar: (e, f) => { faltan = f; } });
  assert(r1.fallo && r1.etapas.length && r1.etapas.length < 6);
  const r2 = await Viaje.calcular({ sitios, origen: VIC, plan, hechas: r1.etapas, faltan, limite, modo: 'pie', pedir });
  assert(!r2.fallo); assert.equal(r2.etapas.length, 6);
  console.log('viaje: bien');
})().catch(e => { console.error(e); process.exit(1); });

// Alojamientos junto a una ruta: cuenta la distancia al camino, no a sus vértices.
{
  const c = [[41.9, 2.2], [41.9, 2.4]], junto = Viaje.camasCerca([[5, 'a', 41.905, 2.3], [5, 'b', 41.92, 2.3], [3, 'c', 41.901, 2.25]], c, 'pie');
  assert.deepEqual(junto.map(x => x.cama[1]), ['c', 'a']);
  assert.deepEqual(Viaje.camasCerca([[5, 'b', 41.915, 2.3]], c, 'bici').length, 1);
}
