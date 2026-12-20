# DoubleAgent Cyberbox Enclosure — Rev 1.1

Parametric OpenSCAD model plus print-ready STLs for the [carrier PCB Rev 1.1](../cyberbox-pcb/README.md).
Every cut-out is computed from PCB coordinates (`ex()` / `ey()` in the SCAD).

**Outer size: 141.2 × 86 × 39 mm** (bottom 36 mm + lid 3 mm) — fits the 180 × 180 mm bed of a Bambu Lab A1 mini.

| North wall: EXT sockets + IR | South wall: USB · east wall: SMA, SD, buttons |
|---|---|
| ![north](enclosure-north.png) | ![south](enclosure-south.png) |

## Files

| File | Content | Check |
|---|---|---|
| `cyberbox-bottom.stl` | bottom part (141.2 × 86 × 36 mm) | watertight, 0 non-manifold edges |
| `cyberbox-lid.stl` | lid, modelled **upside down** (no supports needed) | watertight, 0 non-manifold edges |
| `cyberbox-enclosure.scad` | source model: `PART = "bottom" \| "lid" \| "assembly"` | rendered with OpenSCAD 2021.01 |
| `enclosure-*.png` | previews | — |

Regenerate the STLs (no local install needed):
```bash
cd docs/hardware/cyberbox-enclosure
for p in bottom lid; do
  docker run --rm -u "$(id -u):$(id -g)" -v "$PWD":/w -w /w openscad/openscad:2021.01 \
    openscad -D "PART=\"$p\"" -o "cyberbox-$p.stl" cyberbox-enclosure.scad
done
```

## Layout

| Area | What | Size in the model |
|---|---|---|
| **Centre** | carrier PCB on 4 standoffs (H = 5 mm) with M3 heat-set inserts | hole Ø 4.0 × 6.5 mm |
| **South wall** | DevKit USB-C (UART **and** USB port) · Pico micro-USB — both connectors sit at the board edge | 27 × 11 mm · 14 × 10 mm |
| **North wall** | **EXT2** (12 pins) and **EXT1** (10 pins): slots that the Dupont housings slide into all the way onto the right-angle sockets; pin 1 marked "1" (leftmost from outside) | (N × 2.54 + 0.8) × 3.5 mm |
| North wall, centre | IR receiver Ø 7.6 · IR LED Ø 5.3 with a light baffle in between | height 30 mm (above the Dupont plugs on the radio headers) |
| **West bay** (18 mm) | CC1101 + LoRa standing against the wall (adhesive pad), SMA #1 + SMA #2 | SMA D-hole Ø 6.5 / 5.8 mm flat |
| **East bay** (18 mm) | nRF24 PA/LNA (Dupont to J8), SMA #3, microSD module at the card slot, 2× PBS-110 panel buttons (→ J11) | SD slot 14.5 × 3.8 mm, buttons Ø 7.2 mm |
| **Lid** | pockets with a 1.2 mm ceiling: **PN532** (44 × 41 mm, over the Pico half) and **125 kHz coil** (48 × 38 mm, over the ESP half, *not* over the antenna); vents above U3 between the pockets; 4× M3 counterbores | 11 mm between the pockets |

> [!NOTE]
> **Why the EXT sockets sit in the wall:** in Rev 1.0 they were vertical sockets on the PCB, ~19 mm below a lid slot —
> a 6 mm Dupont pin cannot reach them. Now they sit at the enclosure edge, like on the Flipper Zero.

## Print settings (Bambu Studio)

| Setting | Value |
|---|---|
| Material | PETG or PLA+ — **no** carbon or metal filament (attenuates 125 kHz / 13.56 MHz / 2.4 GHz) |
| Nozzle / layer | 0.4 mm / 0.2 mm |
| Walls | 3–4 (for the heat-set inserts) |
| Infill | 20 % gyroid |
| Supports | **none** — print the lid as it lies in the STL (outer face on the plate) |

## Assembly

1. Set 8× M3 heat-set inserts (4× PCB standoffs, 4× corner bosses) with a soldering iron at about 220 °C (PLA+) / 245 °C (PETG).
2. Fit SMA bulkheads, panel buttons and IR parts while the enclosure is still empty.
3. Screw the carrier PCB down with 4× M3 × 6; check that both USB plugs go in freely and the EXT sockets sit flush in their slots.
4. Stick the modules into the side bays and wire them; put the PN532 and the 125 kHz coil into the lid pockets with adhesive pads.
5. Close the lid with 4× M3 × 8.

## Measure before printing

Module sizes are typical values. Check with calipers: USB connector height above the PCB (depends on socket height,
8.5 mm in the model), SMA bulkhead type, PN532 board and 125 kHz coil size, position of the SD module.
All of them are parameters at the top of the SCAD.
