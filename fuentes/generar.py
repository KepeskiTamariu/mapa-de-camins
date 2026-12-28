"""Saca de OpenStreetMap las fuentes y los refugios: python3 generar.py cataluna.osm.pbf puntos.json

Cada punto: [clase, latitud, longitud, nombre, datos]. Clases (las mismas que en src/servicios.js):
0 agua potable, 1 agua sin datos de si es potable, 2 agua no potable, 3 refugio guardado, 4 refugio libre, 5 cobijo.
"""
import collections, json, re, sys

import osmium

COBIJOS = {'basic_hut', 'lean_to', 'weather_shelter', 'rock_shelter', 'picnic_shelter', 'building', 'field_shelter'}
CERRADO = {'private', 'no'}


def clase(t):
    """Devuelve la clase del punto, o None si no interesa."""
    if t.get('access') in CERRADO:
        return None
    turismo, uso, nat, obra, bebe = (t.get(k) for k in ('tourism', 'amenity', 'natural', 'man_made', 'drinking_water'))
    if turismo == 'alpine_hut':
        return 3
    if turismo == 'wilderness_hut':
        return 4
    if uso == 'shelter':
        tipo = t.get('shelter_type')
        # Sin tipo puede ser cualquier techo: solo vale si no es una marquesina de autobús.
        if tipo == 'basic_hut':
            return 4
        parada = t.get('highway') == 'bus_stop' or 'public_transport' in t or t.get('bus') == 'yes'
        return 5 if tipo in COBIJOS or (tipo is None and not parada) else None
    if uso in ('drinking_water', 'water_point'):
        return 2 if bebe == 'no' else 0
    if nat == 'spring' or obra in ('water_tap', 'water_well') or uso == 'fountain':
        if bebe in ('yes', 'treated'):
            return 0
        if nat == 'spring':
            return 2 if bebe in ('no', 'untreated') else 1
        # Grifos, pozos y fuentes de adorno: sin decir que se puede beber, no se enseñan.
    return None


def datos(t, c):
    d = {}
    def pon(k, *claves, tope=80):
        for x in claves:
            v = re.sub(r'\s+', ' ', t.get(x, '')).strip()
            if v:
                d[k] = v[:tope]
                return
    if c <= 2:
        if t.get('seasonal', 'no') != 'no' or t.get('intermittent') == 'yes':
            d['seca'] = 1
        if c == 0 and t.get('drinking_water:legal') == 'no':
            d['legal'] = 0
        if t.get('natural') == 'spring':
            d['manantial'] = 1
    else:
        pon('tel', 'contact:phone', 'phone', 'contact:mobile')
        pon('web', 'contact:website', 'website', 'url', tope=200)
        if not re.match(r'https?://[^\s"<>]+$', d.get('web', '')):
            d.pop('web', None)
        pon('abre', 'opening_hours', tope=120)
        pon('plazas', 'capacity', 'capacity:persons', tope=10)
        pon('llave', 'access', tope=20)
        if d.get('llave') in ('yes', 'public', 'permissive'):
            del d['llave']
        if c == 5:
            pon('tipo', 'shelter_type', tope=20)
    return d


def main(entrada, salida):
    puntos, sin_sitio = [], 0
    filtro = osmium.filter.KeyFilter('tourism', 'amenity', 'natural', 'man_made')
    lector = osmium.FileProcessor(entrada).with_locations().with_filter(filtro)
    fecha = lector.header.get('osmosis_replication_timestamp', '')[:10]
    for o in lector:
        if o.is_relation():
            t = dict(o.tags)
            sin_sitio += clase(t) is not None
            continue
        t = dict(o.tags)
        c = clase(t)
        if c is None:
            continue
        if o.is_node():
            lat, lon = o.location.lat, o.location.lon
        else:
            sitios = [n.location for n in o.nodes if n.location.valid()]
            if not sitios:
                sin_sitio += 1
                continue
            lat, lon = (min(v) / 2 + max(v) / 2 for v in ([s.lat for s in sitios], [s.lon for s in sitios]))
        nombre = re.sub(r'\s+', ' ', t.get('name:ca') or t.get('name') or '').strip()[:80]
        puntos.append([c, round(lat, 5), round(lon, 5), nombre, datos(t, c)])
    # Un refugio puede estar como punto y como edificio: a menos de unos 100 m y con el mismo nombre, se queda uno, el que más datos trae.
    puntos.sort(key=lambda p: (-len(p[4]), p))
    vistos, buenos = collections.defaultdict(list), []
    for p in puntos:
        clave = (p[0], p[3].lower())
        if p[3] and any(abs(p[1] - q[1]) < 0.001 and abs(p[2] - q[2]) < 0.0013 for q in vistos[clave]):
            continue
        vistos[clave].append(p)
        buenos.append(p if p[4] else p[:4])
    buenos.sort(key=lambda p: (p[1], p[2]))
    cuenta = collections.Counter(p[0] for p in buenos)
    with open(salida, 'w', encoding='utf-8') as f:
        json.dump({'fecha': fecha, 'puntos': buenos}, f, ensure_ascii=False, separators=(',', ':'))
    print(f'{len(buenos)} puntos, por clase {dict(sorted(cuenta.items()))}; sin sitio: {sin_sitio}; fecha {fecha}')


if __name__ == '__main__':
    main(*sys.argv[1:])
