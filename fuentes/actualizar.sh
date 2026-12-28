#!/usr/bin/env bash
# Baja el OpenStreetMap de Cataluña (Geofabrik) y rehace puntos.json. Si algo falla, no toca lo que había.
set -euo pipefail
aqui=$(cd "$(dirname "$0")" && pwd); tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
curl -fsSL --retry 6 --retry-delay 60 --retry-all-errors --connect-timeout 30 --max-time 900 -o "$tmp/cat.osm.pbf" https://download.geofabrik.de/europe/spain/cataluna-latest.osm.pbf
python3 "$aqui/generar.py" "$tmp/cat.osm.pbf" "$tmp/puntos.json"
# Un archivo a medias dejaría la web casi sin fuentes: se exige un mínimo y no perder más de una quinta parte.
python3 - "$tmp/puntos.json" "$aqui/puntos.json" <<'P'
import json, os, sys
def cuenta(f):
    p = [x[0] for x in json.load(open(f, encoding='utf-8'))['puntos']]
    return [sum(c <= 2 for c in p), sum(c > 2 for c in p)]
n = cuenta(sys.argv[1]); antes = cuenta(sys.argv[2]) if os.path.exists(sys.argv[2]) else [0, 0]
if min(n) < 100 or any(a < b * 0.8 for a, b in zip(n, antes)):
    sys.exit(f'Faltan puntos: {n}, antes {antes}. No se cambia nada.')
P
cp "$tmp/puntos.json" "$aqui/puntos.json"
