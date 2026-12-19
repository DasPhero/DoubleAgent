# DoubleAgent Cyberbox Carrier PCB — Rev 1.1 (`F-50`)

A **100 × 80 mm, 2-layer, 1.6 mm FR4, through-hole-only** carrier board. It takes the
**ESP32-C6-DevKitC-1** and the **Raspberry Pi Pico** as plug-in modules and carries all protection circuits, a
dedicated 3.3 V supply and two Flipper-style sockets on the north edge.
Pinout, BOM and rationale: [`../CYBERBOX-BOM-AND-SCHEMATIC.md`](../CYBERBOX-BOM-AND-SCHEMATIC.md).

| Top | Bottom (mirrored) |
|---|---|
| ![top](out/preview-pcb-top.png) | ![bottom](out/preview-pcb-bottom.png) |

![Assembly](out/preview-assembly.png)

## Verification (automatic on every build)

| Check | Result | Evidence |
|---|---|---|
| KiCad ERC (all severities) | **0 errors, 0 warnings** | [`out/erc.rpt`](out/erc.rpt) |
| Netlist ↔ generator netlist | **57 nets, 208 pins, identical** | `tools/check_netlist.py` |
| KiCad DRC incl. schematic parity | **0 violations, 0 unrouted, 0 parity issues** | [`out/drc.rpt`](out/drc.rpt) |

Rules (JLCPCB/PCBWay standard): 0.4 mm tracks, clearance ≥ 0.2 mm, via 0.8/0.4 mm, copper-to-edge ≥ 0.4 mm.
GND is poured on both layers and joined with stitching vias. A keep-out zone (no copper on either layer) sits
under the ESP module antenna.

## Files

| File | Content |
|---|---|
| `cyberbox-carrier.kicad_pro / .kicad_sch / .kicad_pcb / .kicad_dru` | KiCad 8 project (schematic, layout, extra rule for thermal spokes) |
| `cyberbox.kicad_sym`, `cyberbox.pretty/` | project libraries: symbols and socket footprints for DevKitC-1 and Pico (wired in via `sym-lib-table`/`fp-lib-table`) |
| `fab/cyberbox-carrier-gerbers.zip` | **ready to upload:** Gerbers + Excellon (PTH/NPTH) + drill map |
| `fab/cyberbox-carrier-positions.csv` | component positions |
| `out/cyberbox-carrier-schematic.pdf`, `out/cyberbox-carrier.svg` | schematic as PDF/SVG |
| `out/cyberbox-carrier-bom.csv` | grouped BOM |
| `out/cyberbox-carrier-assembly-1to1.pdf` | **1:1 assembly print** — print at 100 % and lay DevKit/Pico on it as a fit check |
| `out/*.svg`, `out/preview-*.png` | layer views |
| `tools/gen_cyberbox.py` | **single source of truth:** netlist, placement, router |
| `tools/build.sh` | regenerates and verifies everything (runs entirely inside the `kicad/kicad:8.0` Docker image) |

## Changing & regenerating

Schematic and PCB are **not edited by hand** — change the generator:

```bash
# edit a net or a placement in tools/gen_cyberbox.py (PARTS table), then:
docs/hardware/cyberbox-pcb/tools/build.sh              # schematic + PCB + routing + ERC/DRC + Gerbers
docs/hardware/cyberbox-pcb/tools/build.sh --sch-only   # schematic + ERC + netlist check only
```

Pipeline: netlist → schematic (library symbols, global labels) → ERC → netlist cross-check → PCB (stock KiCad
footprints) → A* router on a 0.635 mm grid (F.Cu horizontal, B.Cu vertical, rip-up/retry) → GND pours + stitching
vias → tie-in of GND pads the pours cannot reach (own connectivity analysis, rip-up if enclosed) → DRC with
schematic parity → Gerbers/drill files. The build fails if ERC or DRC fail. Two consecutive builds produce the same
board (only KiCad's random UUIDs differ).

If you prefer routing by hand: open the PCB in KiCad, delete the tracks and route again — the schematic stays
valid (parity), but the generator can no longer reproduce the result.

## Assembly notes

1. **Orientation:** both modules sit with their **USB connector at the south edge** (board edge); the DevKit
   overhangs by 0.07 mm so the USB-C plug seats freely. DevKit pin 1 (`3V3`) is top left (antenna to the north),
   Pico pin 1 (square pad) bottom right.
2. **Order:** horizontal resistors and diodes → vertical resistors → buttons, ceramic caps → male headers → female
   sockets (DevKit, Pico, J8, right-angle J9/J10) → electrolytics (polarity: `+` = square pad) → Q1 (flat side as
   printed) → U3 (metal tab towards the board centre).
3. **Right-angle EXT sockets** go flush against the north edge — their plastic bodies stick out 0.4 mm past the edge
   so they rest against the enclosure wall.
4. Work through the checklist in section 8 of the main document **before the first power-on**.

## Ordering (e.g. JLCPCB)

Upload `fab/cyberbox-carrier-gerbers.zip`: 2 layers · 100 × 80 mm · 1.6 mm · lead-free HASL · any solder-mask
colour. No SMD parts — hand assembly.

## Known limitations

- Tracks come from the automatic grid router: DRC-clean, but less elegant than hand routing. There are no RF-critical
  traces (antennas live on the modules / pigtails).
- Module headers J2–J7 are generic 1×n pin headers for Dupont cables — breakout clones use different pin orders.
  Only J8 (nRF24, standard 2×4) is directly pluggable.
- Diode isolation of the DevKitC-1 USB ports is unverified — see "do not use J1 together with ESP USB" in the main
  document.
