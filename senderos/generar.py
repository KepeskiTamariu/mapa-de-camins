"""Saca de OpenStreetMap las rutas señalizadas: python3 generar.py cataluna.osm.pbf carpeta

Escribe carpeta/indice.json y carpeta/z/<zona>.json, con zonas de 0,1 grados (floor(lat*10)_floor(lon*10)).
Cada zona: {"rutas": [[tipo, red, siglas, nombre], ...], "lineas": [[[posiciones en rutas], trazado], ...]}.
tipo: 'pie', 'bici' o 'verde' (vía verde). red: i internacional, n nacional, r regional, l local, '' sin dato.
trazado: [lat, lon, dlat, dlon, ...] en cienmilésimas de grado; el primer punto entero y los demás como diferencia.
"""
import collections, json, math, os, re, sys

import osmium

PIE, BICI = {'hiking', 'foot', 'walking'}, {'bicycle', 'mtb'}
VERDE = re.compile(r'\bv[ií]a (verda|verde)\b|^(el|ruta del) carrilet\b', re.I)
SIN_USO = {'proposed', 'abandoned', 'disused', 'removed', 'razed', 'construction'}
TOLERANCIA = 3  # metros que puede apartarse el trazado simplificado
KY = 111195


def limpio(v, tope=80):
    return re.sub(r'\s+', ' ', v or '').strip()[:tope]


def descripcion(t):
    """[tipo, red, siglas, nombre] de una relación, o None si no es una ruta señalizada en uso."""
    clases = set(re.split(r'\s*;\s*', t.get('route') or t.get('superroute') or ''))
    if t.get('type') not in ('route', 'superroute') or t.get('state') in SIN_USO or not clases & (PIE | BICI):
        return None
    nombre = limpio(t.get('name:ca') or t.get('name'))
    # Los puertos del reto CIMA son subidas por carretera, no rutas con señales.
    if t.get('ref', '').startswith('CIMA'):
        return None
    tipo = 'verde' if VERDE.search(nombre) else 'pie' if clases & PIE else 'bici'
    red = re.fullmatch(r'([inrl])[wc]n', t.get('network', ''))
    return [tipo, red[1] if red else '', limpio(t.get('ref'), 30), nombre]


def simplificar(p):
    """Douglas-Peucker en metros, sin recursión."""
    kx = KY * math.cos(math.radians(p[0][0]))
    q = [(b * kx, a * KY) for a, b in p]
    vale, cola = {0, len(p) - 1}, [(0, len(p) - 1)]
    while cola:
        i, j = cola.pop()
        (ax, ay), (bx, by) = q[i], q[j]
        dx, dy = bx - ax, by - ay
        l2, peor, k = dx * dx + dy * dy, TOLERANCIA, None
        for n in range(i + 1, j):
            t = max(0, min(1, ((q[n][0] - ax) * dx + (q[n][1] - ay) * dy) / l2)) if l2 else 0
            d = math.hypot(q[n][0] - ax - t * dx, q[n][1] - ay - t * dy)
            if d > peor:
                peor, k = d, n
        if k is not None:
            vale.add(k)
            cola += [(i, k), (k, j)]
    return [p[i] for i in sorted(vale)]


def main(entrada, carpeta):
    rel, vias, hijas = {}, collections.defaultdict(set), collections.defaultdict(set)
    lector = osmium.FileProcessor(entrada, osmium.osm.RELATION)
    fecha = lector.header.get('osmosis_replication_timestamp', '')[:10]
    for r in lector:
        d = descripcion(dict(r.tags))
        if d is None:
            continue
        rel[r.id] = d
        for m in r.members:
            if m.type == 'w':
                vias[m.ref].add(r.id)
            elif m.type == 'r':
                hijas[r.id].add(m.ref)
    # Una etapa sin siglas ni nombre toma los de la ruta entera.
    for madre, hs in hijas.items():
        for h in hs & rel.keys():
            for i in (1, 2, 3):
                rel[h][i] = rel[h][i] or rel[madre][i]
            if rel[madre][0] == 'verde':
                rel[h][0] = 'verde'
    # Sin siglas ni nombre no hay nada que decir de ella.
    buenas = {k for k, d in rel.items() if d[2] or d[3]}
    zonas = collections.defaultdict(lambda: ({}, []))
    lineas = 0
    quiero = [k for k, rs in vias.items() if rs & buenas]
    for w in osmium.FileProcessor(entrada).with_locations().with_filter(osmium.filter.IdFilter(quiero)):
        if not w.is_way() or w.id not in vias:
            continue
        p = [(n.location.lat, n.location.lon) for n in w.nodes if n.location.valid()]
        if len(p) < 2:
            continue
        suyas = sorted({tuple(rel[r]) for r in vias[w.id] & buenas})
        p = simplificar(p)
        entero = [(round(a * 1e5), round(b * 1e5)) for a, b in p]
        plano = list(entero[0])
        for a, b in zip(entero, entero[1:]):
            plano += [b[0] - a[0], b[1] - a[1]]
        # Va en todas las zonas que toca su recuadro: así basta con pedir las zonas por las que pasa la ruta.
        la, lo = [x[0] for x in p], [x[1] for x in p]
        for i in range(math.floor(min(la) * 10), math.floor(max(la) * 10) + 1):
            for j in range(math.floor(min(lo) * 10), math.floor(max(lo) * 10) + 1):
                rutas, ls = zonas[f'{i}_{j}']
                ls.append([[rutas.setdefault(r, len(rutas)) for r in suyas], plano])
        lineas += 1
    os.makedirs(os.path.join(carpeta, 'z'), exist_ok=True)
    escribir = lambda f, x: json.dump(x, open(os.path.join(carpeta, f), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    for z, (rutas, ls) in zonas.items():
        escribir(f'z/{z}.json', {'rutas': [list(r) for r in rutas], 'lineas': ls})
    escribir('indice.json', {'fecha': fecha, 'lineas': lineas, 'zonas': sorted(zonas)})
    todas = {tuple(rel[k]) for k in buenas}
    print(f'{len(todas)} rutas {dict(collections.Counter(r[0] for r in todas))}, {lineas} líneas, {len(zonas)} zonas, fecha {fecha}')


if __name__ == '__main__':
    main(*sys.argv[1:])
