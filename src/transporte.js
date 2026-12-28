// Horarios de autobuses y trenes. Sin mapa ni red, para poder probarlo aparte. Los archivos los hace transporte/generar.py.
const Transporte = (Ruta => {
  const CELDA = 0.1, LIBRE = 3, SUBE = 1, BAJA = 2;
  const CERCA = 1500; // metros en línea recta que se aceptan andar entre la parada y la ruta
  const celdaDe = (lat, lon) => Math.floor(lat / CELDA + 1e-9) + '_' + Math.floor(lon / CELDA + 1e-9);
  // En línea recta no se anda: se cuenta un tercio más de distancia, a 4,5 km/h.
  const andando = metros => Math.ceil(metros * 1.33 / 75);

  // Días desde el principio de los horarios. fecha: 'AAAA-MM-DD'.
  const numeroDia = (datos, fecha) => Math.round((Date.parse(fecha) - Date.parse(datos.inicio)) / 86400000);
  const circula = (datos, servicio, n) => n >= 0 && !!(parseInt(datos.servicios[servicio][n >> 2] || '0', 16) >> (n & 3) & 1);
  // Las paradas dicen de qué fuente salen. Cada fuente tiene horarios de unos días: Rodalies, solo de unas semanas.
  const cubre = (datos, fecha, fuente) => { const f = datos.fuentes[fuente]; return fecha >= f.desde && fecha <= f.hasta; };

  // Pasos por una parada en un día, incluidos los de la víspera que pasan de medianoche. En orden de hora.
  function pasos(datos, celda, i, n) {
    const lista = (celda && celda.p[i]) || [], out = [];
    for (let k = 0; k < lista.length; k += 3) {
      const v = celda.v[lista[k + 1]], min = lista[k], puede = lista[k + 2] >> 4, cod = lista[k + 2] & 15;
      for (const atras of [0, 1]) {
        const m = min - atras * 1440;
        if (m < 0 || m >= 1440 || !circula(datos, v[1], n - atras)) continue;
        out.push({ min: m, parada: i, linea: v[0], destino: v[2], origen: v[3], notas: v[4], viaje: v[0] + ':' + v[5] + ':' + (n - atras), orden: min, sube: !!(puede & SUBE), baja: !!(puede & BAJA), cod });
      }
    }
    return out.sort((a, b) => a.min - b.min);
  }

  // Paradas a menos de "radio" metros, de más cerca a más lejos: [{ i, metros }].
  function cerca(datos, p, radio = CERCA) {
    const alto = radio / 111000, ancho = alto / Math.cos(p[0] * Math.PI / 180), out = [];
    datos.paradas.forEach((s, i) => {
      if (Math.abs(s[2] - p[0]) > alto || Math.abs(s[3] - p[1]) > ancho) return;
      const metros = Ruta.metrosEntre(p, [s[2], s[3]]);
      if (metros <= radio) out.push({ i, metros });
    });
    return out.sort((a, b) => a.metros - b.metros);
  }

  // Un mismo viaje pasa por varias paradas cercanas: se queda con la que está más cerca.
  function porViaje(lista) {
    const m = new Map();
    for (const x of lista) { const y = m.get(x.viaje); if (!y || x.metros < y.metros) m.set(x.viaje, x); }
    const vistos = new Set();
    return [...m.values()].sort((a, b) => a.min - b.min).filter(x => {
      const k = [x.min, x.linea, x.destino, x.parada].join();
      return !vistos.has(k) && vistos.add(k);
    });
  }
  const todos = (datos, celdas, cercanas, n) => cercanas.flatMap(({ i, metros }) => {
    const s = datos.paradas[i];
    return pasos(datos, celdas[celdaDe(s[2], s[3])], i, n).map(x => ({ ...x, metros }));
  });

  // Para llegar: { antes, despues } de la hora de salida (minutos). "antes", empezando por el que llega más justo.
  function llegadas(datos, celdas, cercanas, n, hora, margen = 180) {
    const l = todos(datos, celdas, cercanas, n).filter(x => x.baja), listo = x => x.min + andando(x.metros);
    return { antes: porViaje(l.filter(x => listo(x) <= hora && listo(x) >= hora - margen)).reverse(), despues: porViaje(l.filter(x => listo(x) > hora)) };
  }
  // Para volver: { despues, antes } de la hora a la que se acaba. "antes" sirve para decir cuál era el último.
  function salidas(datos, celdas, cercanas, n, hora) {
    const l = todos(datos, celdas, cercanas, n).filter(x => x.sube), da = x => x.min >= hora + andando(x.metros);
    const despues = porViaje(l.filter(da)), van = new Set(despues.map(x => x.viaje));
    return { despues, antes: porViaje(l.filter(x => !da(x) && !van.has(x.viaje))) };
  }

  // Viajes sin transbordo de unas paradas a otras: [{ sube, baja }], en orden de salida.
  function directos(datos, celdas, desde, hasta, n, hora = 0) {
    const bajan = new Map();
    for (const y of todos(datos, celdas, hasta, n).concat(todos(datos, celdas, hasta, n + 1)))
      if (y.baja) bajan.set(y.viaje, [...(bajan.get(y.viaje) || []), y]);
    const mejor = new Map(), coste = x => x.sube.metros + x.baja.metros;
    for (const x of todos(datos, celdas, desde, n)) {
      if (!x.sube || x.min < hora + andando(x.metros)) continue;
      for (const y of bajan.get(x.viaje) || []) {
        // Con el mismo código (salvo el libre) no se puede subir en una y bajar en la otra.
        if (y.orden <= x.orden || (x.cod === y.cod && x.cod !== LIBRE)) continue;
        const z = { sube: x, baja: y }, previo = mejor.get(x.viaje);
        if (!previo || coste(z) < coste(previo)) mejor.set(x.viaje, z);
      }
    }
    return [...mejor.values()].sort((a, b) => a.sube.min - b.sube.min);
  }

  const hora = min => String(Math.floor(min / 60) % 24).padStart(2, '0') + ':' + String(min % 60).padStart(2, '0');
  // Nombre de una parada; el municipio solo si no se repite. "extremo" puede ser un nombre suelto si queda fuera de Cataluña.
  function nombre(datos, extremo) {
    if (typeof extremo === 'string') return extremo;
    const [n, muni] = datos.paradas[extremo], plano = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    return muni && !plano(n).includes(plano(muni)) ? `${n}, ${muni}` : n;
  }
  const linea = (datos, i) => {
    const [num, largo, clase] = datos.lineas[i];
    return clase === 2 ? largo : `${clase === 1 ? 'Tren' : 'Bus'} ${num || `(${largo})`}${clase === 3 ? ' (en lugar del tren)' : ''}`;
  };
  const reserva = (datos, x) => x.notas.some(k => /demanda|reserva/i.test(datos.notas[k]));

  return { CERCA, celdaDe, andando, numeroDia, circula, cubre, pasos, cerca, llegadas, salidas, directos, hora, nombre, linea, reserva };
})(typeof module !== 'undefined' ? require('./ruta.js') : Ruta);
if (typeof module !== 'undefined') module.exports = Transporte;
