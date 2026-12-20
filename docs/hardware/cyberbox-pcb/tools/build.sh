#!/usr/bin/env bash
# Regenerates the Cyberbox carrier (schematic + PCB), runs ERC/DRC and exports
# fabrication + review files. Everything runs inside the official KiCad 8 image,
# nothing is installed on the host.
#   usage: docs/hardware/cyberbox-pcb/tools/build.sh [--sch-only]
set -euo pipefail
PROJ="$(cd "$(dirname "$0")/.." && pwd)"
IMG="${KICAD_IMAGE:-kicad/kicad:8.0}"
N=cyberbox-carrier

docker run --rm -u "$(id -u):$(id -g)" -e HOME=/tmp -v "$PROJ":/p -w /p "$IMG" bash -euo pipefail -c "
mkdir -p /tmp/.config/kicad/8.0 && cp /usr/share/kicad/template/sym-lib-table /usr/share/kicad/template/fp-lib-table /tmp/.config/kicad/8.0/
python3 tools/gen_cyberbox.py \"\$@\"
[ \"\${1:-}\" = --sch-only ] || python3 tools/gen_cyberbox.py --fill
mkdir -p out fab
kicad-cli sch erc --severity-all --exit-code-violations -o out/erc.rpt $N.kicad_sch || { cat out/erc.rpt; exit 1; }
kicad-cli sch export netlist -o out/$N.net $N.kicad_sch
kicad-cli sch export pdf -o out/$N-schematic.pdf $N.kicad_sch
kicad-cli sch export svg -o out $N.kicad_sch
python3 tools/check_netlist.py out/$N.net
if [ \"\${1:-}\" != --sch-only ]; then
  for i in 1 2 3 4 5 6 7 8; do
    kicad-cli pcb drc --severity-error -o out/drc.rpt $N.kicad_pcb >/dev/null
    grep -q 'unconnected_items' out/drc.rpt || break
    python3 tools/gen_cyberbox.py --gnd-fix out/drc.rpt && python3 tools/gen_cyberbox.py --fill
  done
  kicad-cli pcb drc --schematic-parity --severity-error --exit-code-violations -o out/drc.rpt $N.kicad_pcb || { grep -E '^\*\*|^\[' out/drc.rpt | sort | uniq -c | sort -rn | head -40; exit 1; }
  rm -rf fab/gerber && mkdir -p fab/gerber
  kicad-cli pcb export gerbers --layers F.Cu,B.Cu,F.Paste,B.Paste,F.Silkscreen,B.Silkscreen,F.Mask,B.Mask,Edge.Cuts --subtract-soldermask -o fab/gerber/ $N.kicad_pcb
  kicad-cli pcb export drill --format excellon --excellon-separate-th --generate-map --map-format pdf -o fab/gerber/ $N.kicad_pcb
  rm -f out/ripup.json
  (cd fab/gerber && rm -f ../$N-gerbers.zip && python3 -c \"import zipfile,glob;z=zipfile.ZipFile('../$N-gerbers.zip','w',zipfile.ZIP_DEFLATED);[z.write(f) for f in sorted(glob.glob('*'))]\")
  kicad-cli pcb export svg --layers F.Cu,F.Silkscreen,Edge.Cuts,User.Drawings --page-size-mode 2 --exclude-drawing-sheet -o out/$N-pcb-top.svg $N.kicad_pcb
  kicad-cli pcb export svg --layers B.Cu,B.Silkscreen,Edge.Cuts --mirror --page-size-mode 2 --exclude-drawing-sheet -o out/$N-pcb-bottom.svg $N.kicad_pcb
  kicad-cli pcb export svg --layers F.Silkscreen,F.Fab,Edge.Cuts --page-size-mode 2 --exclude-drawing-sheet -o out/$N-assembly.svg $N.kicad_pcb
  kicad-cli pcb export pdf --layers F.Silkscreen,F.Fab,Edge.Cuts -o out/$N-assembly-1to1.pdf $N.kicad_pcb
  kicad-cli pcb export pos --format csv --units mm -o fab/$N-positions.csv $N.kicad_pcb
  rm -rf fab/gerber
fi
" _ "$@"
echo "done -> $PROJ/out, $PROJ/fab"
