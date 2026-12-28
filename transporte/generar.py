#!/usr/bin/env python3
"""Convierte los horarios oficiales (formato GTFS) en archivos pequeños para la web.

  python3 transporte/generar.py SALIDA municipios.json bus=carpeta renfe=cercanias+media_distancia fgc=carpeta

municipios.json: https://analisi.transparenciacatalunya.cat/resource/9aju-tpwc.json?$limit=2000&$select=codi,nom
Escribe SALIDA/paradas.json (paradas, líneas y días de servicio) y SALIDA/h/<celda>.json (horarios de cada zona).
"""
import csv, datetime as dt, html, json, math, os, re, shutil, sys
from collections import defaultdict

CELDA = 0.1           # grados
CAIXA = (40.45, 0.10, 42.95, 3.45)
LIBRE = 3             # código de la columna "prohibition" que no limita nada


def filas(carpeta, nombre):
    ruta = os.path.join(carpeta, nombre)
    if not os.path.exists(ruta):
        return
    with open(ruta, encoding='utf-8-sig', newline='') as f:
        lector = csv.reader(f)
        cab = [c.strip() for c in next(lector)]
        for x in lector:
            yield dict(zip(cab, (v.strip() for v in x)))


def minutos(t):
    h, m, *_ = t.split(':')
    return int(h) * 60 + int(m)


def dias_de_servicio(carpeta):
    dias = defaultdict(set)
    nombres = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']
    fecha = lambda s: dt.datetime.strptime(s, '%Y%m%d').date()
    for c in filas(carpeta, 'calendar.txt'):
        if not any(c[n] == '1' for n in nombres):
            continue
        d, fin = fecha(c['start_date']), fecha(c['end_date'])
        while d <= fin:
            if c[nombres[d.weekday()]] == '1':
                dias[c['service_id']].add(d)
            d += dt.timedelta(1)
    for c in filas(carpeta, 'calendar_dates.txt'):
        (dias[c['service_id']].add if c['exception_type'] == '1' else dias[c['service_id']].discard)(fecha(c['date']))
    return dias


def dentro(s):
    return CAIXA[0] <= float(s['stop_lat']) <= CAIXA[2] and CAIXA[1] <= float(s['stop_lon']) <= CAIXA[3]


def linea(r, bus):
    """[número que ve el viajero, nombre largo, clase]. Clase: 0 bus, 1 tren, 2 cremallera o funicular, 3 bus que sustituye al tren."""
    largo, corto = r.get('route_long_name', ''), r.get('route_short_name', '')
    if not bus:
        clase = {'3': 3, '7': 2}.get(r.get('route_type'), 1)
        return ('' if clase == 2 else corto, re.sub(r'\s+', ' ', largo), clase)
    # En los autobuses el número va entre paréntesis en el nombre largo; el corto es un código interno.
    largo = re.sub(r'\s*\((SC|SN|TAD)\)', '', largo)
    m = re.match(r'\(([^)]{1,9}|[\d ,/-]+)\)\s*(.+)', largo)
    return (m[1], m[2].strip(), 0) if m else ('', largo.strip(), 0)


def leer(carpeta, bus=False, sirve=lambda r: True):
    """Lista de viajes que tocan Cataluña, las paradas y cuántos se descartan por horas imposibles."""
    dias = dias_de_servicio(carpeta)
    rutas = {r['route_id']: r for r in filas(carpeta, 'routes.txt') if sirve(r)}
    sitios = {s['stop_id']: s for s in filas(carpeta, 'stops.txt')}
    fichas = {t['trip_id']: t for t in filas(carpeta, 'trips.txt') if t['route_id'] in rutas and dias.get(t['service_id'])}
    aviso = defaultdict(list)
    for n in filas(carpeta, 'nota.txt'):
        t = html.unescape(n['nota']).strip()
        if t and t not in aviso[n['trip_id']]:
            aviso[n['trip_id']].append(t)
    pasos = defaultdict(list)
    for x in filas(carpeta, 'stop_times.txt'):
        if x['trip_id'] in fichas and x['departure_time']:
            s = sitios[x['stop_id']]
            pasos[x['trip_id']].append((int(x['stop_sequence']), minutos(x['departure_time']), s.get('parent_station') or x['stop_id'],
                                        int(x.get('prohibition') or LIBRE), x.get('pickup_type', ''), x.get('drop_off_type', '')))
    viajes, malos = [], 0
    for id_, lista in pasos.items():
        lista = sorted(lista)
        if not any(dentro(sitios[x[2]]) for x in lista):
            continue
        hs = [x[1] for x in lista]
        # Horas imposibles (saltos de medio día entre dos paradas): no se sabe cuál es la buena, se descarta el viaje.
        if len(lista) < 2 or any(b - a > 360 or b < a for a, b in zip(hs, hs[1:])):
            malos += 1
            continue
        t, notas = fichas[id_], list(aviso.get(id_, []))
        r = rutas[t['route_id']]
        demanda = '(TAD)' in r.get('route_long_name', '') or any(x[4] == '2' for x in lista)
        if demanda and not any(re.search('demanda|reserva', a, re.I) for a in notas):
            notas.insert(0, 'Servei a la demanda: cal reserva prèvia.')
        viajes.append({'linea': linea(r, bus), 'dias': set(dias[t['service_id']]), 'notas': tuple(notas),
                       'pasos': [(x[2], x[1], x[3], x[4] != '1', x[5] != '1') for x in lista]})
    return viajes, sitios, malos


def renfe(cercanias, media):
    """Rodalies y Regionales. Los regionales salen en los dos archivos, a veces con más paradas en uno: se queda el más completo."""
    a, sitios, m1 = leer(cercanias, sirve=lambda r: r['route_id'].startswith('51'))
    b, sitios2, m2 = leer(media, sirve=lambda r: r['route_short_name'].startswith('Regional'))
    todos = {d for v in a for d in v['dias']}
    primero, ultimo = min(todos), max(todos)
    en = defaultdict(list)
    for v in a:
        for d in v['dias']:
            for s, h, *_ in v['pasos']:
                en[d, s].append((h, v))
    extra = []
    for v in b:
        for d in sorted(x for x in v['dias'] if primero <= x <= ultimo):
            mias = {s for s, *_ in v['pasos'] if dentro(sitios2[s])}
            comunes = defaultdict(set)
            for s, h, *_ in v['pasos']:
                for h2, w in en[d, s]:
                    if abs(h - h2) <= 3:
                        comunes[id(w)].add(s)
            igual = max((w for s in mias for _, w in en[d, s]), key=lambda w: len(comunes[id(w)]), default=None)
            num = 'Regional'
            if igual and len(comunes[id(igual)]) >= 2 and len(comunes[id(igual)]) >= 0.6 * min(len(mias), len(igual['pasos'])):
                if len(igual['pasos']) >= len(v['pasos']):
                    continue
                igual['dias'].discard(d)
                num = igual['linea'][0]
            extra.append({**v, 'linea': (num, '', 1), 'dias': {d}})
    return [v for v in a if v['dias']] + extra, {**sitios2, **sitios}, m1 + m2


def main():
    args = sys.argv[1:]
    hoy = dt.date.today()
    salida, munis, *fuentes = args
    # "Hostalets de Pierola, els" -> "els Hostalets de Pierola"
    derecho = lambda n: re.sub(r"^(.+), (el|la|els|les|l'|es|sa)$", lambda m: m[2] + ('' if m[2] == "l'" else ' ') + m[1], n)
    municipios = {m['codi'][:5]: derecho(m['nom']) for m in json.load(open(munis, encoding='utf-8'))}
    # Un día de margen: los servicios de la víspera pueden pasar de medianoche.
    inicio = hoy - dt.timedelta(1)

    paradas, lineas, servicios, notas, info = [], [], [], [], []
    n_linea, n_serv, n_nota = {}, {}, {}
    celdas = defaultdict(lambda: {'v': [], 'p': defaultdict(list)})
    numero = 0

    def indice(tabla, lista, clave):
        if clave not in tabla:
            tabla[clave] = len(lista)
            lista.append(clave)
        return tabla[clave]

    for tipo, fuente in enumerate(fuentes):
        nombre, donde = fuente.split('=', 1)
        carpetas = donde.split('+')
        viajes, sitios, malos = renfe(*carpetas) if nombre == 'renfe' else leer(carpetas[0], bus=nombre == 'bus')
        # El mismo viaje en días distintos viene repetido: se junta.
        juntos = {}
        for v in viajes:
            ds = {d for d in v['dias'] if d >= inicio}
            if ds:
                juntos.setdefault((v['linea'], v['notas'], tuple(v['pasos'])), set()).update(ds)
        if not juntos:
            sys.exit(f'Sin horarios vigentes en {nombre}: no se escribe nada.')
        n_parada = {}

        def parada(id_):
            s = sitios[id_]
            if not dentro(s):
                return s['stop_name']
            if id_ not in n_parada:
                # En los autobuses, el código de la parada empieza por el del municipio (INE).
                muni = municipios.get(id_[2:7], '') if nombre == 'bus' else ''
                texto = re.sub(r'\s*\([AD]\)(?=\s|$)|\s+MB\d+|\s+parada bus$', '', s['stop_name']).strip()
                n_parada[id_] = len(paradas)
                paradas.append([texto, muni, round(float(s['stop_lat']), 5), round(float(s['stop_lon']), 5), tipo])
            return n_parada[id_]

        for (lin, avisos, lista), ds in juntos.items():
            cab = [indice(n_linea, lineas, lin), indice(n_serv, servicios, frozenset(ds)), parada(lista[-1][0]), parada(lista[0][0]),
                   [indice(n_nota, notas, a) for a in avisos], numero]
            numero += 1
            une = lambda i, j: lista[i][2] != lista[j][2] or lista[i][2] == LIBRE
            puestos = {}
            for i, (id_, h, cod, sube, baja) in enumerate(lista):
                s = sitios[id_]
                if not dentro(s):
                    continue
                # Las paradas con el mismo código no se pueden combinar entre ellas (p. ej., no se viaja dentro de Barcelona).
                puede = (1 if sube and any(lista[j][4] and une(i, j) for j in range(i + 1, len(lista))) else 0) \
                    + (2 if baja and any(lista[j][3] and une(j, i) for j in range(i)) else 0)
                if not puede:
                    continue
                celda = f"{math.floor(float(s['stop_lat']) / CELDA + 1e-9)}_{math.floor(float(s['stop_lon']) / CELDA + 1e-9)}"
                c = celdas[celda]
                if celda not in puestos:
                    puestos[celda] = len(c['v'])
                    c['v'].append(cab)
                c['p'][parada(id_)] += [h, puestos[celda], puede * 16 + cod]
        # La fecha de los archivos originales dice de cuándo son los horarios (descomprimir con unzip, que la conserva).
        publicado = dt.date.fromtimestamp(os.path.getmtime(os.path.join(carpetas[0], 'stop_times.txt'))).isoformat()
        dias = set().union(*juntos.values())
        info.append({'nombre': nombre, 'publicado': publicado, 'desde': max(min(dias), hoy).isoformat(), 'hasta': max(dias).isoformat()})
        print(nombre, len(juntos), 'viajes;', malos, 'descartados;', len(n_parada), 'paradas; hasta', max(dias))

    def mascara(ds):
        n = 0
        for d in ds:
            n |= 1 << (d - inicio).days
        # Cada cifra son cuatro días, el primero en el bit más bajo.
        return format(n, 'x')[::-1]

    shutil.rmtree(os.path.join(salida, 'h'), ignore_errors=True)
    os.makedirs(os.path.join(salida, 'h'))

    def escribe(n, o):
        with open(os.path.join(salida, n), 'w', encoding='utf-8') as f:
            json.dump(o, f, ensure_ascii=False, separators=(',', ':'))
    escribe('paradas.json', {'version': dt.datetime.now().strftime('%Y%m%d%H%M'), 'inicio': inicio.isoformat(), 'fuentes': info,
            'servicios': [mascara(s) for s in servicios], 'lineas': lineas, 'notas': notas, 'paradas': paradas})
    for k, c in celdas.items():
        escribe(f'h/{k}.json', c)
    print(len(paradas), 'paradas,', len(celdas), 'zonas')


if __name__ == '__main__':
    main()
