// Solo en movil.html: las rutas las calcula este aparato. Si no puede, sigue el servicio de siempre.
const MotorMovil = (() => {
  // Estructuras de WebAssembly GC: iPhone con iOS 18.2 o posterior y Chrome o Firefox recientes.
  let puede = typeof Worker === 'function' && typeof WebAssembly === 'object' && WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 3, 1, 95, 0]));
  const leer = id => document.getElementById(id).textContent, REGLAS = { pie: leer('perfil-pie'), bici: leer('perfil-bici') };
  const mb = v => v < 0.05 ? 'sin descargar nada' : `${v.toFixed(1).replace('.', ',')} MB descargados`;
  const decir = t => { document.getElementById('motor-estado').textContent = t; };
  let obrero = null, arranque = null, espera = null, ultimo = 0, cuantas = 0, total = 0;

  function parar() { if (obrero) obrero.terminate(); obrero = arranque = null; }
  function renunciar(motivo) { puede = false; parar(); decir('Este aparato no puede calcular las rutas: las calcula el servicio de siempre. ' + motivo); }
  function arrancar() {
    return arranque ??= new Promise((si, no) => {
      obrero = new Worker('motor/obrero.js', { type: 'module' });
      obrero.onerror = e => { const x = new Error(e.message || 'obrero'); no(x); if (espera) espera.no(x); };
      obrero.onmessage = ({ data }) => {
        if (data.listo) si();
        else if (data.roto) no(new Error(data.roto));
        else if (espera && data.id === espera.id) espera.si(data);
      };
      obrero.postMessage({ reglas: REGLAS });
    });
  }

  async function pedir(url, { signal }, modo) {
    if (!puede) return fetch(url, { signal });
    decir('Calculando en este aparato…');
    try { await arrancar(); } catch (e) {
      parar();
      if (navigator.onLine) renunciar('(' + String(e.message).slice(0, 80) + ')'); else decir('Sin conexión: no se ha podido preparar el cálculo.');
      throw e;
    }
    signal.throwIfAborted();
    const consulta = url.slice(url.indexOf('?') + 1).replace(/&profile=[^&]*/, '&profile=' + modo), id = ++ultimo;
    let cortar;
    try {
      const r = await new Promise((si, no) => {
        espera = { id, si, no };
        // Un cálculo en marcha no se puede parar de otra forma que cerrándolo.
        cortar = () => { parar(); no(signal.reason); };
        signal.addEventListener('abort', cortar, { once: true });
        obrero.postMessage({ id, consulta });
      });
      total += r.mb;
      if (r.sinRed) { decir('Faltan caminos de esta zona y no se han podido descargar.'); throw new TypeError('sin red'); }
      decir(`${++cuantas} cálculos hechos en este aparato. El último, ${(r.ms / 1000).toFixed(1).replace('.', ',')} s. En total, ${mb(total)}.`);
      return new Response(r.texto, { status: r.texto[0] === '{' ? 200 : 400 });
    } catch (e) {
      if (!signal.aborted && e.message !== 'sin red') { parar(); decir('El cálculo ha fallado en este aparato: ' + String(e.message).slice(0, 80)); }
      else if (signal.aborted && e.name === 'TimeoutError') decir('El cálculo ha tardado demasiado en este aparato.');
      throw e;
    } finally { signal.removeEventListener('abort', cortar); espera = null; }
  }

  decir(puede ? 'Las rutas se calculan en este aparato.' : 'Este aparato no puede calcular las rutas: las calcula el servicio de siempre.');
  return { pedir, vale: () => puede };
})();
