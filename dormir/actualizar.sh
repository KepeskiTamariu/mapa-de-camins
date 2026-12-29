#!/usr/bin/env bash
# Baja el OpenStreetMap de Cataluña (Geofabrik) y rehace sitios.json. Si algo falla, no toca lo que había.
set -euo pipefail
aqui=$(cd "$(dirname "$0")" && pwd); tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
curl -fsSL --retry 6 --retry-delay 60 --retry-all-errors --connect-timeout 30 --max-time 900 -o "$tmp/cat.osm.pbf" https://download.geofabrik.de/europe/spain/cataluna-latest.osm.pbf
python3 "$aqui/generar.py" "$tmp/cat.osm.pbf" "$tmp/sitios.json" "$tmp/camas.json"
# Se exige un mínimo y no perder más de una quinta parte.
python3 - "$tmp/sitios.json" "$aqui/sitios.json" <<'P'
import json, os, sys
def cuenta(f):
    s = json.load(open(f, encoding='utf-8'))['sitios']
    return [len(s), sum(x[4] > 0 for x in s)]
n = cuenta(sys.argv[1]); antes = cuenta(sys.argv[2]) if os.path.exists(sys.argv[2]) else [0, 0]
if min(n) < 300 or any(a < b * 0.8 for a, b in zip(n, antes)):
    sys.exit(f'Faltan sitios: {n}, antes {antes}. No se cambia nada.')
P
cp "$tmp/sitios.json" "$tmp/camas.json" "$aqui/"
