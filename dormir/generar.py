"""Saca de OpenStreetMap los sitios donde acabar una etapa y dormir: python3 generar.py cataluna.osm.pbf sitios.json camas.json

Cada sitio: [latitud, longitud, nombre, poblacion, cuantos, alojamientos].
poblacion: 0 = alojamiento aislado, 1 = pueblo, 2 = villa o ciudad. cuantos = alojamientos que constan (0 en un pueblo sin ninguno).
Cada alojamiento: [clase, nombre, latitud, longitud, datos], como mucho TOPE por sitio. En camas.json van todos, para el mapa.
Clases (las mismas que en src/viaje.js): 0 refugio guardado, 1 refugio libre, 2 albergue, 3 camping, 4 casa rural o pensión, 5 hotel.
"""
import collections, json, math, re, sys

import osmium

TURISMO = {'alpine_hut': 0, 'wilderness_hut': 1, 'hostel': 2, 'camp_site': 3, 'guest_house': 4, 'hotel': 5, 'motel': 5}
POBLACION = {'city': 2, 'town': 2, 'village': 1, 'hamlet': 1}
CERRADO = {'private', 'no', 'members'}
TOPE, JUNTO, AISLADO = 8, 1300, 600  # metros hasta el centro del pueblo; metros entre alojamientos aislados que cuentan como uno


def clase(t):
    if t.get('access') in CERRADO or t.get('group_only') == 'yes' or t.get('scout') == 'yes' or 'abandoned' in t or 'disused' in t:
        return None
    # Las casas de colonias son para grupos.
    if re.search(r'col[oò]nies|colonias', t.get('name', ''), re.I):
        return None
    if t.get('amenity') == 'shelter' and t.get('shelter_type') == 'basic_hut':
        return 1
    return TURISMO.get(t.get('tourism'))


def limpio(v, tope=80):
    return re.sub(r'\s+', ' ', v or '').strip()[:tope]


def datos(t):
    d = {}
    tel = limpio(t.get('contact:phone') or t.get('phone') or t.get('contact:mobile'))
    web = limpio(t.get('contact:website') or t.get('website') or t.get('url'), 200)
    if tel:
        d['tel'] = tel
    if re.match(r'https?://[^\s"<>]+$', web):
        d['web'] = web
    return d


def metros(a, b, c, d):
    return math.hypot((c - a) * 111195, (d - b) * 111195 * math.cos(math.radians(a)))


class Rejilla:
    """Para encontrar lo que hay cerca sin compararlo todo con todo."""
    def __init__(self):
        self.celdas = collections.defaultdict(list)

    def pon(self, lat, lon, x):
        self.celdas[int(lat * 50), int(lon * 50)].append((lat, lon, x))

    def cerca(self, lat, lon, radio):
        y, x = int(lat * 50), int(lon * 50)
        todo = ((metros(lat, lon, a, b), v) for i in (-1, 0, 1) for j in (-1, 0, 1) for a, b, v in self.celdas[y + i, x + j])
        return min((q for q in todo if q[0] <= radio), key=lambda q: q[0], default=None)


def cataluna(entrada):
    """El archivo trae también un borde de Francia, Andorra y Aragón: se corta con el límite oficial que hay en el mapa."""
    es = lambda t: t.get('ISO3166-2') == 'ES-CT'
    for o in osmium.FileProcessor(entrada).with_areas(osmium.filter.TagFilter(('ISO3166-2', 'ES-CT'))):
        if o.is_area() and es(dict(o.tags)):
            return [[(n.lat, n.lon) for n in anillo] for anillo in o.outer_rings()], [[(n.lat, n.lon) for n in x] for a in o.outer_rings() for x in o.inner_rings(a)]
    sys.exit('No encuentro el límite de Cataluña. No se cambia nada.')


def dentro(lat, lon, anillo):
    si, (a, b) = False, anillo[-1]
    for c, d in anillo:
        if (a > lat) != (c > lat) and lon < (d - b) * (lat - a) / (c - a) + b:
            si = not si
        a, b = c, d
    return si


def main(entrada, salida, todas):
    fuera, huecos = cataluna(entrada)
    camas, pueblos = [], []
    lector = osmium.FileProcessor(entrada).with_locations().with_filter(osmium.filter.KeyFilter('tourism', 'amenity', 'place'))
    fecha = lector.header.get('osmosis_replication_timestamp', '')[:10]
    for o in lector:
        if o.is_relation():
            continue
        t = dict(o.tags)
        nombre = limpio(t.get('name:ca') or t.get('name'))
        if o.is_node() and t.get('place') in POBLACION and nombre:
            pueblos.append([o.location.lat, o.location.lon, nombre, POBLACION[t['place']], t['place'] == 'hamlet', []])
        c = clase(t)
        # Un hotel sin nombre no se puede buscar ni reservar: no se cuenta.
        if c is None or not nombre and c > 1:
            continue
        if o.is_node():
            lat, lon = o.location.lat, o.location.lon
        else:
            s = [n.location for n in o.nodes if n.location.valid()]
            if not s:
                continue
            lat, lon = (min(v) / 2 + max(v) / 2 for v in ([x.lat for x in s], [x.lon for x in s]))
        camas.append([c, nombre, round(lat, 5), round(lon, 5), datos(t)])

    # El mismo alojamiento puede estar como punto y como edificio.
    camas.sort(key=lambda p: (-len(p[4]), p[:4]))
    vistos, buenas = collections.defaultdict(list), []
    for p in camas:
        k = p[1].lower()
        if k and any(metros(p[2], p[3], q[2], q[3]) < 150 for q in vistos[k]):
            continue
        vistos[k].append(p)
        buenas.append(p)

    aqui = lambda lat, lon: any(dentro(lat, lon, a) for a in fuera) and not any(dentro(lat, lon, a) for a in huecos)
    buenas = [p for p in buenas if aqui(p[2], p[3])]
    centros, sueltas = Rejilla(), Rejilla()
    for p in pueblos:
        centros.pon(p[0], p[1], p)
    aislados = []
    for c in sorted(buenas, key=lambda x: x[0]):
        q = centros.cerca(c[2], c[3], JUNTO)
        if q:
            q[1][5].append((q[0], c))
            continue
        q = sueltas.cerca(c[2], c[3], AISLADO)
        if q:
            q[1][5].append((q[0], c))
        else:
            cerca = centros.cerca(c[2], c[3], 2000)
            nombre = c[1] or 'Refugio sin nombre'
            s = [c[2], c[3], f'{nombre} ({cerca[1][2]})' if cerca and cerca[1][2].lower() not in nombre.lower() else nombre, 0, False, [(0, c)]]
            aislados.append(s)
            sueltas.pon(c[2], c[3], s)

    out = []
    for lat, lon, nombre, tipo, caserio, l in pueblos + aislados:
        if not l and caserio:
            continue  # un caserío donde no consta dónde dormir no sirve de final de etapa
        if not aqui(lat, lon):
            continue
        # Se enseñan pocos y variados: primero lo sencillo, y de cada clase lo más céntrico.
        por = collections.defaultdict(list)
        for d, c in sorted(l, key=lambda x: (x[0], x[1][1])):
            por[c[0]].append(c)
        elegidos = []
        while len(elegidos) < min(TOPE, len(l)):
            for k in sorted(por):
                if por[k] and len(elegidos) < TOPE:
                    elegidos.append(por[k].pop(0))
        elegidos.sort(key=lambda c: c[0])
        out.append([round(lat, 5), round(lon, 5), nombre, tipo, len(l), [c if c[4] else c[:4] for c in elegidos]])
    out.sort(key=lambda p: (p[0], p[1]))
    with open(salida, 'w', encoding='utf-8') as f:
        json.dump({'fecha': fecha, 'sitios': out}, f, ensure_ascii=False, separators=(',', ':'))
    with open(todas, 'w', encoding='utf-8') as f:
        json.dump({'fecha': fecha, 'camas': sorted((c if c[4] else c[:4] for c in buenas), key=lambda c: (c[2], c[3]))}, f, ensure_ascii=False, separators=(',', ':'))
    print(f'{len(out)} sitios; {len(buenas)} alojamientos {dict(sorted(collections.Counter(c[0] for c in buenas).items()))}; pueblos sin ninguno: {sum(not s[4] for s in out)}; aislados: {len(aislados)}; fecha {fecha}')


if __name__ == '__main__':
    main(*sys.argv[1:])
