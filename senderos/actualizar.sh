#!/usr/bin/env bash
# Baja el OpenStreetMap de Cataluña (Geofabrik) y rehace las rutas señalizadas. Si algo falla, no toca lo que había.
set -euo pipefail
aqui=$(cd "$(dirname "$0")" && pwd); tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
curl -fsSL --retry 6 --retry-delay 60 --retry-all-errors --connect-timeout 30 --max-time 900 -o "$tmp/cat.osm.pbf" https://download.geofabrik.de/europe/spain/cataluna-latest.osm.pbf
python3 "$aqui/generar.py" "$tmp/cat.osm.pbf" "$tmp/nuevo"
# Un archivo a medias dejaría la web casi sin senderos: se exige un mínimo y no perder más de una quinta parte.
python3 - "$tmp/nuevo/indice.json" "$aqui/indice.json" <<'P'
import json, os, sys
n, antes = (json.load(open(f))['lineas'] if os.path.exists(f) else 0 for f in sys.argv[1:])
if n < 5000 or n < antes * 0.8:
    sys.exit(f'Faltan senderos: {n}, antes {antes}. No se cambia nada.')
P
rm -rf "$aqui/z"
cp -r "$tmp/nuevo/z" "$tmp/nuevo/indice.json" "$aqui/"
