// Dibuja el perfil: altura coloreada por la cuesta y, debajo, una franja con el firme.
// alMirar(metros o null) avisa del punto señalado con el dedo, el ratón o las flechas. Sin él, es solo un dibujo.
const Grafico = (caja, { alto = 120, alMirar = null } = {}) => {
  const NS = 'http://www.w3.org/2000/svg', IZQ = 50, DER = 8, ARRIBA = 10, FRANJA = 9;
  let p = null, ancho = 0, sitio = null, cursor = null;
  const nodo = (tipo, datos, texto) => { const e = document.createElementNS(NS, tipo); for (const k in datos) e.setAttribute(k, datos[k]); if (texto != null) e.textContent = texto; return e; };
  const paso = (total, max, lista) => lista.find(x => total / x <= max) || lista[lista.length - 1];
  const x = d => IZQ + d / p.distancia * (ancho - IZQ - DER);
  let y = null;

  function dibujar() {
    ancho = caja.clientWidth;
    if (!p || ancho < 80) return;
    // Con poco desnivel no se estira el dibujo: un llano tiene que parecer llano.
    const falta = Math.max(0, 100 - (p.max - p.min)) / 2, min = p.min - falta, max = p.max + falta, suelo = ARRIBA + alto, base = min - (max - min) * 0.08;
    y = h => suelo - (h - base) / (max - base) * alto;
    const total = suelo + (p.firmes ? FRANJA + 5 : 0) + 18, svg = nodo('svg', { width: ancho, height: total, viewBox: `0 0 ${ancho} ${total}`, 'aria-hidden': 'true' });
    const sy = paso(max - base, 3.5, [20, 50, 100, 200, 500, 1000]);
    const pt = i => `${x(i * p.paso).toFixed(1)} ${y(p.z[i]).toFixed(1)}`;
    for (const r of Perfil.porCuesta(p)) {
      const a = Math.round(r.desde / p.paso), b = Math.round(r.hasta / p.paso), l = [];
      for (let i = a; i <= b; i++) l.push(pt(i));
      svg.append(nodo('path', { d: `M${x(r.desde).toFixed(1)} ${suelo}L${l.join('L')}L${x(r.hasta).toFixed(1)} ${suelo}Z`, fill: Perfil.CUESTAS[r.valor].color }));
    }
    for (let h = Math.ceil(base / sy) * sy; h <= max; h += sy) {
      svg.append(nodo('line', { x1: IZQ, x2: ancho - DER, y1: y(h), y2: y(h), class: 'p-guia' }), nodo('text', { x: IZQ - 6, y: y(h) + 4, 'text-anchor': 'end' }, h + ' m'));
    }
    svg.append(nodo('path', { d: 'M' + p.z.map((_, i) => pt(i)).join('L'), class: 'p-linea' }));
    if (p.firmes) for (const r of Perfil.porFirme(p)) svg.append(nodo('rect', { x: x(r.desde), width: Math.max(0.5, x(r.hasta) - x(r.desde)), y: suelo + 4, height: FRANJA, fill: Perfil.FIRMES[r.valor].color }));
    const km = p.distancia / 1000, sx = paso(km, ancho < 420 ? 5 : 8, [0.2, 0.5, 1, 2, 5, 10, 20, 50]);
    for (let k = 0; k <= km + 1e-6; k += sx) {
      const ult = k + sx > km + 1e-6;
      svg.append(nodo('text', { x: x(Math.min(p.distancia, k * 1000)), y: total - 4, 'text-anchor': k ? x(k * 1000) > ancho - 24 ? 'end' : 'middle' : 'start' }, (Math.round(k * 10) / 10).toString().replace('.', ',') + (ult ? ' km' : '')));
    }
    cursor = nodo('g', { class: 'p-cursor' });
    cursor.append(nodo('line', { y1: ARRIBA - 6, y2: total - 18 }), nodo('circle', { r: 5 }));
    svg.append(cursor);
    caja.replaceChildren(svg);
    colocar();
  }
  function colocar() {
    if (!cursor) return;
    cursor.style.display = sitio == null ? 'none' : '';
    if (sitio == null) return;
    const q = Perfil.en(p, sitio), l = cursor.firstChild, c = cursor.lastChild;
    l.setAttribute('x1', x(q.d)); l.setAttribute('x2', x(q.d)); c.setAttribute('cx', x(q.d)); c.setAttribute('cy', y(q.altura));
  }
  function mirar(d) {
    sitio = d == null || !p ? null : Math.max(0, Math.min(p.distancia, d));
    colocar();
    if (alMirar) alMirar(sitio);
  }
  if (alMirar) {
    const dedo = e => { if (p && ancho) mirar((e.clientX - caja.getBoundingClientRect().left - IZQ) / (ancho - IZQ - DER) * p.distancia); };
    caja.addEventListener('pointerdown', dedo);
    caja.addEventListener('pointermove', dedo);
    caja.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') mirar(null); });
    caja.addEventListener('keydown', e => {
      const n = p && { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 5, PageDown: -5 }[e.key];
      if (n) mirar(sitio == null ? 0 : sitio + n * p.distancia / 50);
      else if (e.key === 'Home') mirar(0); else if (e.key === 'End') mirar(p && p.distancia);
      else if (e.key === 'Escape') mirar(null); else return;
      e.preventDefault();
    });
  }
  new ResizeObserver(() => { if (caja.clientWidth !== ancho) dibujar(); }).observe(caja);
  return {
    // Solo se vuelve a dibujar si cambia la ruta.
    poner(nuevo) { if (nuevo === p) return; p = nuevo; sitio = null; cursor = null; caja.replaceChildren(); dibujar(); if (alMirar) alMirar(null); },
    marcar(d) { sitio = d; colocar(); }
  };
};
