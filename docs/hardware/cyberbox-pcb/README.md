# DoubleAgent Cyberbox Carrier PCB v1.0 (`F-50`)

Ein **100 × 80 mm 2-Lagen-THT-Carrier-Motherboard** (KiCad 8) für die DoubleAgent Cyberbox:
- **ESP32-C6-DevKitC-1** (offizielle 2×16-Pin-Leiste, `22,86 mm` Reihenabstand) + **Raspberry Pi Pico** (`2×20`-Pin-Leiste, `17,78 mm` Reihenabstand), beide mit **USB-Port nach unten** ausgerichtet.
- Alle Schutzschaltungen, Pull-Ups, Stützkondensatoren, IR-TX-NPN-Treiberstufe und beide **Flipper-Style External Pin Headers** (`EXT1` 10-Pin Logic/Wiegand & `EXT2` 12-Pin Bus) sitzen fest und sauber geroutet auf der Platine.
- Alle kleinen Funk-/Sensormodule (**CC1101, LoRa SX1276, nRF24L01+, MicroSD, PN532, RDM6300, IR-RX/TX**) werden über eindeutig beschriftete **2,54-mm-Stift-/Buchsenleisten** angeschlossen → passt für **jeden** Breakout-Klon ohne mechanische Überraschungen.

---

## Dateien in diesem Ordner

| Datei | Zweck |
|---|---|
| `cyberbox-carrier.kicad_pro` | KiCad-8-Projektdatei inkl. JLCPCB-kompatibler 2-Lagen-Design-Rules (`0,20 mm` Min-Clearance/Track) |
| `cyberbox-carrier.kicad_sch` | KiCad-8-Schaltplan mit allen 32 Bauteilen & 44 globalen Netzen |
| `cyberbox-carrier.kicad_pcb` | Komplett geroutetes 2-Lagen-PCB (`492` Leiterbahnen, `24` Vias, `B.Cu` `GND`-Massefläche, `0` offene Netze, `0` Kurzschlüsse, `≥ 0,27 mm` Pad-Abstand) |
| `cyberbox-pcb-preview.svg` | **Maßstabsgetreue 1:1-Vorschau (`100 × 80 mm`)** — im Browser ansehen oder bei **100 % Skalierung** auf Papier drucken, um ESP32-C6 & Pi Pico physisch aufzulegen! |

---

## Wichtige Hardware-Hinweise (vor dem Bestellen / Löten lesen!)

1. **ESP32-C6-DevKitC-1 `LORA_RST` liegt auf `GPIO 15` (J3 Pin 4):**
   - Auf dem offiziellen Espressif `ESP32-C6-DevKitC-1` ist `GPIO 14` **nicht** auf die Pinleisten herausgeführt, `GPIO 15` hingegen schon (`J3 Pin 4`).
   - Nach dem Flashen in DoubleAgent unter **`PINS`** einmal **`lora_rst = 15`** setzen und **`APPLY TO DECK`** klicken (wird dauerhaft im NVS-Flash gespeichert).
2. **`JP_SDCS` 3-Pin-Jumper (MicroSD Chip Select):**
   - Brücke auf **`IO23 — SDCS`** → passt direkt zum Standard-Firmware-Default (`sd_cs = 23`, empfohlen!).
   - Brücke auf **`SDCS — IO22`** → nutzt `GPIO 22` (falls du das ältere BOM-Mapping verwenden willst).
3. **Ausrichtung der beiden Mikrocontroller (beide USB-Ports nach UNTEN!):**
   - **`U1` (ESP32-C6-DevKitC-1):** Antenne nach **OBEN**, USB-C-Buchsen nach **UNTEN** (Pin 1 = `3V3` oben links).
   - **`U2` (Raspberry Pi Pico):** Micro-USB nach **UNTEN** (Pin 1 = `GP0` unten rechts, quadratisches Pad!).
4. **Spannungsversorgung (`J_PWR`):**
   - `5V` kommt von der externen USB-C-Buchse / Powerbank und speist den `3,3 V`-Buck-Regler, die `5V`-Schiene (RDM6300, IR-LED, Pico `VSYS`, ESP `5V`, `EXT2 Pin 2`).
   - `3V3` kommt vom **externen 3,3 V-Buck-Regler (≥ 1 A)** und speist CC1101, LoRa, nRF24, MicroSD, PN532, IR-RX und alle Pull-Ups sauber und stabil. **Vor dem Aufstecken der Boards exakt `3,30 V` mit dem Multimeter prüfen!**

---

## THT-Bestückungsliste (BOM für das Carrier-PCB)

| Ref | Wert | Menge | Bauform (THT) | Funktion |
|---|---|---|---|---|
| `R1, R2, R3, R4, R9` | `10 kΩ` (0,25 W) | 5 | Axial RM 7,62 mm | SPI-CS-Pull-Ups (CC1101, LoRa, MicroSD, nRF24, EXT SPI CS) |
| `R5, R7` | `1 kΩ` (0,25 W) | 2 | Axial RM 7,62 mm | RDM6300 5V→3,3V Teiler (oben) & IR-TX Basis-Vorwiderstand |
| `R6` | `2 kΩ` (0,25 W) | 1 | Axial RM 7,62 mm | RDM6300 5V→3,3V Teiler (gegen GND) |
| `R8` | `100 Ω` (0,25 W) | 1 | Axial RM 7,62 mm | Strombegrenzung 940 nm IR-LED an 5 V |
| `R10` | `4,7 kΩ` (0,25 W) | 1 | Axial RM 7,62 mm | 1-Wire / iButton Pull-Up (`EXT2 Pin 12` / `GP14`) |
| `Q1` | `BC547` (oder `2N2222` beachten!) | 1 | TO-92 Inline (1=C, 2=B, 3=E) | IR-TX-NPN-Treiber (> 8 m Reichweite; bei 2N2222 Pinfolge C/E prüfen!) |
| `C1, C2, C3` | `100 nF` Keramik | 3 | Radial RM 2,54 mm | HF-Abblockung direkt an CC1101, LoRa & nRF24 |
| `C4, C5, C6` | `10 µF / 16 V` Elko | 3 | Radial RM 2,54 mm | Puffer-Elkos direkt an CC1101, LoRa & nRF24 (**Pin 1 = `+`**, quadratisches Pad) |
| `SW1, SW2` | `6×6 mm` Taster | 2 | THT 2-Pin (5,08 mm) | `ESP_BTN` (Collector 3s / Slot) & `PICO_BTN` |
| Buchsenleisten | `2,54 mm` Female | 2×16 + 2×20 | Standard 2,54 mm | Sockel für ESP32-C6-DevKitC-1 (`U1`) & Pi Pico (`U2`) |
| Stift-/Buchsenleisten | `2,54 mm` 1-reihig | ca. 65 Pins | abbrechbar 2,54 mm | `J_EXT1` (10P), `J_EXT2` (12P), `J_PWR` (4P), `J_PN532` (4P), `J_RDM` (3P), `J_IR` (5P), `J_SD` (6P), `JP_SDCS` (3P), `J_CC1101` (7P), `J_LORA` (8P), `J_NRF24` (7P) |
| Jumper-Brücke | `2,54 mm` Shunt | 1 | Standard Jumper | `JP_SDCS` (`IO23` oder `IO22`) |

---

## Checkliste vor der Bestellung bei JLCPCB / PCBWay (~2 € für 5 Platinen)

1. **In KiCad 8 öffnen:** `cyberbox-carrier.kicad_pro` → PCB Editor öffnen.
2. **Massefläche füllen:** Taste **`B`** drücken (füllt die `B.Cu`-`GND`-Zone automatisch mit Thermal-Reliefs an alle `GND`-Pads).
3. **DRC laufen lassen:** **Inspect → Design Rules Checker → Run DRC** (prüfen, dass `0` Kurzschlüsse / ungeroutete Netze gemeldet werden).
4. **1:1-Papiertest:** `cyberbox-pcb-preview.svg` (oder KiCad Print bei exakt `100 %`) ausdrucken und ESP32-C6-DevKitC-1 + Pi Pico einmal physisch auf die Buchsenleisten legen (prüft `22,86 mm` / `17,78 mm` Reihenabstand deines realen Boards!).
5. **Gerber + Drill exportieren:**
   - **File → Fabrication Outputs → Gerbers (`.gbr`)**: Layer `F.Cu`, `B.Cu`, `F.SilkS`, `B.SilkS`, `F.Mask`, `B.Mask`, `Edge.Cuts` → Plot.
   - **Generate Drill Files (`.drl`)** im selben Ordner.
   - Ordner als `.zip` packen → bei **JLCPCB** hochladen (`2 Layers`, `100×80 mm`, `1.6 mm FR4`, `Matte Black` oder `Green`, `HASL lead-free`).
