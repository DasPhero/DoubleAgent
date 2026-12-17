# DoubleAgent Cyberbox 3D Enclosure (`124 × 100 × 40 mm` · Bambu Lab A1 Mini Ready)

Fertige, wasserdicht geprüfte **`.stl`-Druckdateien** + parametrisches **OpenSCAD-Modell** (`.scad`), auf `0,01 mm` exakt zugeschnitten auf unser [100 × 80 mm Carrier-PCB](../cyberbox-pcb/README.md).

---

## Dateien in diesem Ordner

| Datei | Zweck | Geometrie-Prüfung |
|---|---|---|
| `cyberbox-bottom.stl` | **Gehäuse-Unterteil** (`124 × 100 × 37 mm`) — sofort druckfertig | `2212` Dreiecke · **`0` Non-Manifold-Kanten** |
| `cyberbox-lid.stl` | **Deckel** (`124 × 100 × 5,2 mm`) — **bereits überkopf für Bambu Studio gedreht (0 Supports!)** | `1152` Dreiecke · **`0` Non-Manifold-Kanten** |
| `cyberbox-enclosure.scad` | Parametrisches OpenSCAD-Modell *(inkl. optionaler Deckel-Prägung `EXT2 BUS`, `EXT1 LOGIC`, `NFC 13.56`, `RFID 125K`)* | `PART = "bottom" \| "lid" \| "assembly"` |
| `cyberbox-enclosure-blueprint.svg` | Mehrseiten-Bemaßungszeichnung aller Wände & Deckeltaschen | Im Browser direkt betrachtbar |

---

## Was genau verbaut / ausgeschnitten ist (exakt nach deinen Vorgaben)

- **1:1 passend zum 100 × 80 mm Carrier-PCB:** 4× M3-Standoffs (`H = 5,0 mm`, `Ø 2,9 mm` Bohrung) an den exakten PCB-Koordinaten.
- **Direkte USB-Öffnungen (kein interner USB-Hub nötig):**
  - **ESP32-C6-DevKitC-1:** `24 × 11 mm` Ausschnitt (beide USB-C-Buchsen direkt erreichbar; Powerbank dran → Collector Mode startet nach 3 s automatisch!).
  - **Raspberry Pi Pico:** `16 × 11 mm` Ausschnitt.
- **Keine extra Power-Buchse, kein Kippschalter:** Collector Mode startet per Software/Powerbank oder 3 s Druck auf den ESP-Panel-Taster.
- **Nordwand (IR & Taster):**
  - `IR-RX` (`Ø 7,6 mm`) + `IR-TX 5 mm LED` (`Ø 5,3 mm`) mit **fest gedrucktem internen Licht-Trennsteg** dazwischen.
  - Status-LED-Bohrung (`Ø 3,2 mm`).
  - **2× Panel-Taster (`Ø 7,2 mm`, PBS-110)** für `ESP_BTN` (Collector 3 s / Marker / Slot) und `PICO_BTN`.
- **Linke & Rechte Seitenwand:**
  - **3× SMA D-Löcher** (`Ø 6,5 mm`, `5,8 mm` Abflachung, `2,6 mm` Wandstärke): Links **CC1101 + LoRa 868 MHz** (`28 mm` Abstand), Rechts **nRF24L01+ 2,4 GHz**.
  - **MicroSD-Kartenschlitz** (`14,5 × 3,8 mm`) an der rechten Wand.
- **Deckel (oben):**
  - **2× Flipper-Style Pin-Header-Schlitze** exakt über `J_EXT2` (`12-Pin Bus`) und `J_EXT1` (`10-Pin Logic/Wiegand`) des PCBs.
  - **2× innen auf `1,2 mm` ausgedünnte HF-Taschen** für **PN532 NFC (`46 × 43 mm`)** und **RDM6300 125-kHz-Spule (`44 × 46 mm`)**.
  - **4× Lüftungsschlitze** über dem 3,3-V-Buck-Regler.
- **Deckel-Verschluss:** **4× M3 Einschmelzmuttern** (`Ø 4,6 mm × 6,5 mm` tief in den Ecken) + **4× M3×8 Schrauben** im Deckel.

---

## Empfohlene Bambu-Studio-Einstellungen (Bambu Lab A1 Mini · 180 × 180 mm)

| Einstellung | Empfehlung | Hinweis |
|---|---|---|
| **Filament** | **PETG** oder **PLA+** *(z. B. Matte Black / Dark Grey)* | **Kein Carbon-Filament (CF) und kein Metall-Filament!** Leitfähige Partikel dämpfen 125 kHz / 13,56 MHz / 2,4 GHz. |
| **Düse / Schichthöhe** | `0,4 mm` Düse · **`0,20 mm` Standard** | Feine Kurven bei SMA-D-Löchern und M3-Taschen |
| **Wände (Wall Loops)** | **`3`** *(oder `4` für extrastabile Einschmelzmuttern)* | Wichtig rund um die 4× M3-Einschmelz-Bosse |
| **Infill** | **`20 % Gyroid`** | Stabil, leicht, schnell |
| **Stützstruktur (Supports)** | **AUS (`None`)** | Beide Teile drucken **komplett ohne Supports**! Der Deckel liegt bereits kopfüber auf der PEI-Platte. |
| **Druckplatten** | Platte 1: `cyberbox-bottom.stl` · Platte 2: `cyberbox-lid.stl` | Beide passen mit je > 55 mm Reserve auf das `180 × 180 mm` A1-Mini-Bett |

> [!TIP]
> **Prägung im Deckel (optional):** Die fertigen `.stl`-Dateien sind bewusst mit glatter Deckeloberfläche generiert. Wenn du zusätzlich die eingelassenen Beschriftungen (`EXT2 BUS`, `EXT1 LOGIC`, `NFC 13.56`, `RFID 125K`) im Deckel haben willst, öffne einfach `cyberbox-enclosure.scad` im kostenlosen **OpenSCAD**, setze oben `PART = "lid";`, drücke **`F6`** (Render) → **Export as STL**.

---

## Montage-Reihenfolge

1. **4× M3 Einschmelzmuttern** (`M3 × 5,7 mm`, z. B. Ruthex) mit Lötkolben bei ca. `220 °C` (PLA+) bzw. `250 °C` (PETG) bündig in die 4 Ecken des Unterteils drücken.
2. **SMA-Bulkheads & Panel-Taster (`PBS-110`) + IR-RX/TX** zuerst in die Wände schrauben/stecken, solange der Innenraum noch leer ist.
3. **100 × 80 mm Carrier-PCB** mit `4× M3×6` Schrauben auf die 4 Boden-Standoffs schrauben → testen, ob USB-C (ESP32-C6) und Micro-USB (Pico) sauber erreichbar sind.
4. **PN532** und **RDM6300-Spule** mit etwas doppelseitigem Klebeband oder Heißkleber-Punkten in die beiden `1,2 mm` Deckeltaschen legen und kurze Dupont-Kabel an `J_PN532` / `J_RDM` stecken.
5. **Deckel** umdrehen (Flipper-Header-Schlitze exakt über `J_EXT1` & `J_EXT2` setzen) und mit **4× M3×8** verschrauben.
