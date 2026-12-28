#!/usr/bin/env bash
# Baja los horarios oficiales y rehace los archivos de esta carpeta. Si algo falla, no toca lo que había.
set -euo pipefail
aqui=$(cd "$(dirname "$0")" && pwd); tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
baja() { curl -fsSL --retry 5 --retry-delay 45 --retry-all-errors --connect-timeout 30 --max-time 300 -o "$tmp/$1" "$2"; }
baja bus.zip https://analisi.transparenciacatalunya.cat/download/bca2-b4i3
baja cer.zip https://ssl.renfe.com/ftransit/Fichero_CER_FOMENTO/fomento_transit.zip
baja md.zip https://ssl.renfe.com/gtransit/Fichero_AV_LD/google_transit.zip
baja fgc.zip https://www.fgc.cat/google/google_transit.zip
baja muni.json 'https://analisi.transparenciacatalunya.cat/resource/9aju-tpwc.json?$limit=2000&$select=codi,nom'
for x in bus cer md fgc; do unzip -oq "$tmp/$x.zip" -d "$tmp/$x"; done
mkdir "$tmp/salida"
python3 "$aqui/generar.py" "$tmp/salida" "$tmp/muni.json" bus="$tmp/bus" renfe="$tmp/cer+$tmp/md" fgc="$tmp/fgc"
# Un archivo oficial a medias dejaría la web casi sin paradas: se exige un mínimo de cada fuente.
python3 - "$tmp/salida/paradas.json" <<'P'
import collections, json, sys
n = collections.Counter(p[4] for p in json.load(open(sys.argv[1]))['paradas'])
if n[0] < 6000 or n[1] < 150 or n[2] < 70:
    sys.exit(f'Faltan paradas: {dict(n)}. No se cambia nada.')
P
rm -rf "$aqui/h"
cp -r "$tmp/salida/." "$aqui/"
