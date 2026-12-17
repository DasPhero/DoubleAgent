# DoubleAgent Cyberbox — Gehäuse- & STL-Konstruktionsspezifikation

Vollständiges mechanisches Lastenheft für das 3D-gedruckte Gehäuse (`.scad` / `.stl`) der **DoubleAgent Cyberbox** (ESP32-C6 + Raspberry Pi Pico + alle Funk-/Sensor-Module + Flipper-Style Außen-Header).

---

## 1. Grundmaße, Material & Druck-Parameter

| Parameter | Empfohlener Wert | Begründung |
|---|---|---|
| **Außenmaße (Richtwert)** | **150 × 98 × 40 mm** *(Innenraum ca. 144 × 92 × 34 mm)* | Genug Platz für 2 Boards, Funkmodule, Buck-Regler, USB-Hub, Pigtails & Antennenabstand |
| **Wandstärke** | **2,6 – 3,0 mm** *(an SMA-Löchern max. **2,8 mm**!)* | Stabil, aber dünn genug für das SMA-Bulkhead-Gewinde |
| **Deckel-Tasche über NFC / RFID** | Lokal auf **1,2 mm** ausgedünnt | Maximaler Leseabstand für PN532 (13,56 MHz) und RDM6300 (125 kHz) |
| **Material** | **PETG** oder **PLA+** *(kein Carbon-Filament, kein Metall!)* | Carbon-Filament ist leicht leitfähig und dämpft 125 kHz / 13,56 MHz / 2,4 GHz stark |
| **3D-Druck-Toleranz (Spiel)** | **+0,3 mm** auf Bohrungen / Ausschnitte | Ausgleich für FDM-Schrumpfung & Elefantenfuß |
| **Gehäuse-Verschluss** | 4× **M3 Einschmelzmuttern** (`Ø 4,6 mm × 5,5 mm` tief) + M3×8 Senkkopfschrauben | Lässt sich beliebig oft öffnen, ohne dass Kunststoffgewinde ausreißen |
| **Platinen-Standoffs** | 4× **M3 Standoffs** (`H = 5 mm`, `Ø außen 6,5 mm`) im Boden | Luft für Lötstellen auf der Unterseite der Lochrasterplatine |

---

## 2. Alles, was ins Gehäuse hinein muss (Platzbedarf & Montage)

| # | Komponente | Typische Maße (L × B × H) | Einbauort / Befestigung | Besonderheit |
|---|---|---|---|---|
| 1 | **Lochraster-Trägerplatine** *(oder 2 geteilte Platinen)* | `125 × 72 × 1,6 mm` | Auf 4× M3 Standoffs am Gehäuseboden | Trägt Buchsenleisten für ESP32-C6, Pico, Pull-Ups & Teiler |
| 2 | **ESP32-C6 DevKit** | `52 × 26 × 12 mm` | Linke Zone, **steckbar** auf Buchsenleisten | PCB-Antenne möglichst nah an Gehäusekante (frei von Kupfer!) |
| 3 | **Raspberry Pi Pico (RP2040)** | `51 × 21 × 10 mm` | Rechte Zone, **steckbar** auf Buchsenleisten | So positionieren, dass GP2..GP9 kurze Wege zu Header 1 haben |
| 4 | **CC1101 Modul** | `28 × 15 × 6 mm` | Links neben ESP32-C6 | Kurzes Koax-Pigtail zu **SMA #1** (links) |
| 5 | **LoRa SX1276 / RFM95** | `25 × 20 × 6 mm` | Links neben ESP32-C6 | Kurzes u.FL-Pigtail zu **SMA #2** (links) |
| 6 | **nRF24L01+ (mit PA/LNA)** | `41 × 15 × 12 mm` | Rechts neben Pi Pico | Räumlich weg vom ESP32-C6 → **SMA #3** (rechts) |
| 7 | **PN532 V3 NFC-Modul** | `43 × 40 × 5 mm` | **Unter den Deckel** (eigene Tasche, ≥ 15 mm Abstand zu anderen Platinen!) | DIP-Schalter auf I2C (`SEL0=1, SEL1=0`), Antenne zeigt nach oben |
| 8 | **RDM6300 Platine + 125 kHz Spule** | Platine `39 × 19 × 9 mm`, Spule `46 × 35 × 2 mm` | Platine auf Träger, **Spule flach unter den Deckel** neben PN532 | Abstand zwischen PN532-Antenne & 125 kHz Spule ≥ 10 mm |
| 9 | **3,3 V Buck-Regler (MP1584 / Pololu)** | `22 × 17 × 6 mm` | Mitte, nahe USB-Eingang | Kleine Belüftungsschlitze drüber + Elkos am Ausgang |
| 10 | **Mini USB-2.0 Hub (FE1.1s)** | `30 × 20 × 8 mm` | Mitte-Hinten | Verteilt 1× USB-C außen auf ESP32-C6 + Pi Pico intern |
| 11 | **MicroSD SPI Modul** *(optional)* | `24 × 18 × 5 mm` | Rechte Wand (bündig mit SD-Schlitz) | Karte von außen einsteck-/entnehmbar |
| 12 | **IR-Empfänger (TSOP4838/VS1838B) + 5 mm IR-LED** | je ~`7 × 7 × 10 mm` | Front-/Stirnwand nach außen gerichtet | Kleiner gedruckter **Licht-Trennsteg** zwischen LED und Empfänger! |
| 13 | **Kippschalter + 1–2× Taster** | `13 × 8 × 15 mm` | Stirnwand | Recorder Ein/Aus + Flash-Slot Trigger |
| 14 | **2× Flipper-Style Female Header (10-Pin & 12-Pin)** | `26 × 3 × 8,5 mm` & `31 × 3 × 8,5 mm` | **Oberseite / Deckelkante**, bündig eingeklebt/verschraubt | Außen zugänglich für Logic Probes, Wiegand, I2C, SPI, UART, 1-Wire |

---

## 3. Alle Gehäuse-Öffnungen & exakte STL-Ausschnittmaße

> Alle Maße enthalten bereits sinnvolle FDM-Drucktoleranzen (`+0,2–0,4 mm`).

### A) Linke Seitenwand — Sub-GHz & LoRa Antennen
| Öffnung | Form & Maß (STL) | Wandstärke | Zweck & Hinweis |
|---|---|---|---|
| **SMA #1 (CC1101)** | **D-Loch `Ø 6,5 mm`** *(Abflachung `5,8 mm` vom Boden)* | **≤ 2,8 mm** | SMA Female Bulkhead (`1/4"-36`-Gewinde); Abflachung verhindert Mitdrehen beim Antennenwechsel! |
| **SMA #2 (LoRa 868 MHz)** | **D-Loch `Ø 6,5 mm`** *(Abflachung `5,8 mm`)* | **≤ 2,8 mm** | **Mind. `24 mm` Mittenabstand** zu SMA #1, damit zwei dicke Antennen-Stecker nebeneinander passen |

### B) Rechte Seitenwand — 2,4 GHz Antenne & MicroSD
| Öffnung | Form & Maß (STL) | Wandstärke | Zweck & Hinweis |
|---|---|---|---|
| **SMA #3 (nRF24L01+)** | **D-Loch `Ø 6,5 mm`** *(Abflachung `5,8 mm`)* | **≤ 2,8 mm** | 2,4 GHz SMA Female Bulkhead |
| **MicroSD-Kartenschlitz** *(optional)* | **Rechteck `14,0 × 3,5 mm`** + äußere Fase `2 mm` | `2,6 mm` | Karte steht ~2 mm raus oder per Push-Push zugänglich |

### C) Stirnseite / Rückwand — USB-C, IR-Optik, Schalter & Taster
| Öffnung | Form & Maß (STL) | Zweck & Hinweis |
|---|---|---|
| **USB-C Hauptbuchse (Panel-Mount)** | **Langloch `10,5 × 4,5 mm`** (`R = 2,0 mm`) + 2× M2/M3 Schraublöcher *(Abstand je nach gewähltem Panel-Mount-Stecker, typ. `16–18 mm`)* | Robust befestigt am Gehäuse — schont die kleinen SMD-Buchsen der Mikrocontroller! |
| **Optional: 2. USB-Port (Pico Solo-HID)** | **Langloch `10,5 × 4,5 mm`** | Nur nötig, falls Pico ohne Öffnen direkt als USB-HID-Stick genutzt werden soll |
| **IR-Empfänger (TSOP4838/VS1838B)** | **Bohrung `Ø 7,5 mm`** *(oder `8,0 × 8,0 mm`)* | Halbkugel-Linse des Sensors bündig bis 1 mm versenkt |
| **IR-Sender (940 nm 5-mm-LED)** | **Bohrung `Ø 5,3 mm`** *(mind. `14 mm` neben IR-RX + Trennwand innen)* | LED-Kuppel steht bündig nach außen für maximalen Abstrahlwinkel |
| **Status-LED-Bohrung** | **Bohrung `Ø 3,2 mm`** | Blick auf ESP32-C6 RGB-LED (oder kurzes Stück transparentes 3-mm-Acryl/Filament als Lichtleiter!) |
| **Recorder-Kippschalter** | **Rundloch `Ø 6,2 mm`** *(Mini-Kippschalter MTS-102)* **oder** **`9,5 × 4,5 mm`** *(Schiebeschalter)* | Umschaltung Live-Bridge ↔ Standalone Field Recorder |
| **Flash-Slot-Taster** | **Rundloch `Ø 7,2 mm`** *(Mini-Panel-Drucktaster PBS-110)* | Hardware-Trigger für gespeicherte Quickhack-Slots |

### D) Oberseite / Deckel — Flipper-Style Pin-Header, NFC/RFID & Lüftung
| Öffnung / Feature | Form & Maß (STL) | Zweck & Hinweis |
|---|---|---|
| **EXT HEADER 1 (`8-CH LOGIC / WIEGAND`)** | **Schlitz `26,5 × 3,2 mm`** *(innen kleiner Anschlag-Kragen `28 × 5 mm`)* | 10-Pin Female Header (`2,54 mm` Raster), **oben bündig**; Beschriftung einprägen: `GND D0 D1 C2 C3 C4 C5 C6 C7 GND` |
| **EXT HEADER 2 (`FLIPPER-STYLE BUS PORT`)** | **Schlitz `31,6 × 3,2 mm`** *(mind. `12 mm` Abstand zu Header 1)* | 12-Pin Female Header (`2,54 mm` Raster); Beschriftung einprägen: `3V3 5V GND SDA SCL TX RX SCK MO MI CS 1W` |
| **NFC-Auflegezone (Deckel innen)** | **Tasche `46 × 43 mm`, Restwandstärke `1,2 mm`** | Hält PN532 direkt unter dem Deckel; außen `0,4 mm` tief „NFC 13.56“ einprägen |
| **RFID-Auflegezone (Deckel innen)** | **Tasche `48 × 37 mm`, Restwandstärke `1,2 mm`** | Hält 125-kHz-Spule flach unter dem Deckel; außen „RFID 125k“ einprägen |
| **Lüftungsschlitze** | **4× Langloch `18,0 × 2,0 mm`** *(Abstand `4 mm`)* | Über dem 3,3 V Buck-Regler & USB-Hub |

---

## 4. Benötigte Adapter, Pigtails & Stecker (wichtig beim Bestellen!)

> [!IMPORTANT]
> **SMA vs. RP-SMA nicht verwechseln!**
> Bestelle **alle 3 Bulkhead-Pigtails als Standard `SMA Female` (mit Innenloch)** und **alle 3 Antennen als Standard `SMA Male` (mit Mittelstift)** — dann kannst du jede Antenne ohne Adapter-Chaos frei tauschen!

| Adapter / Kabel | Menge | Typ / Spezifikation | Wofür genau? |
|---|---|---|---|
| **u.FL (IPEX) → SMA Female Bulkhead Pigtail** | **2×** *(10–15 cm, RG178)* | Mit Sechskantmutter, Zahnscheibe & D-Abflachung | Für **LoRa SX1276** und **nRF24L01+** (falls u.FL-Version; bei nRF24 mit fester SMA-Buchse ggf. SMA-Male→SMA-Female-Verlängerung `10 cm`) |
| **Offenes Koax (RG316/RG178) → SMA Female Bulkhead** *(oder u.FL)* | **1×** *(10–15 cm)* | Je nach deinem CC1101: Löt-Ende (Seele an `ANT`, Schirm an `GND`) oder SMA-Adapter | Für **CC1101** → Gehäusewand **SMA #1** |
| **433 MHz SMA Male Antenne** *(oder Dual-Band 433/868 MHz)* | **1×** | SMA Male (Stift innen), 50 Ω | Für **SMA #1 (CC1101)** |
| **868 MHz SMA Male Antenne** | **1×** | SMA Male (Stift innen), 50 Ω | Für **SMA #2 (LoRa)** — **Pflicht vor jedem TX!** |
| **2,4 GHz SMA Male Antenne** | **1×** | SMA Male (Stift innen), 50 Ω | Für **SMA #3 (nRF24L01+)** |
| **USB-C Female Panel-Mount Buchse (mit Breakout oder Pigtail)** | **1×** | 4-Pin (VBUS/D-/D+/GND) + 2× `5,1 kΩ` CC-Widerstände! | **Wichtig:** Achte auf eingebaute `5,1 kΩ` CC-Pull-Downs, sonst liefern USB-C-zu-USB-C-Kabel am Laptop keinen 5 V Strom! |
| **Kurze interne USB-Pigtails (10 cm, abgewinkelt)** | **2×** | 1× USB-C Male (ESP32-C6), 1× Micro-USB / USB-C Male (Pico) — oder direkt an Hub-Lötpads löten | Sparen massiv Platz im Gehäuse gegenüber normalen steifen USB-Kabeln |
| **2,54 mm Female Pin-Header (1× 10-Pin, 1× 12-Pin + Board-Sockel)** | **1 Set** | Standard 2,54 mm Raster | Für die beiden Flipper-Style Außen-Header + steckbare Montage von ESP32-C6 & Pico |
| **Logic-Analyzer Test-Haken (Mini-Grabber) auf Dupont Male** | **10er Set** | Farbcodiert | Direkt in **EXT HEADER 1 & 2** steckbar (Flipper-Workflow!) |

---

## 5. Reihenfolge für dein späteres STL (OpenSCAD / CAD)

1. **Erst alle Module bestellen & auf den Tisch legen** — bei China-Breakouts weichen Lochabstände & USB-C-Panel-Mounts oft um 1–2 mm ab.
2. **Mit Messschieber kurz 4 Maße notieren:**
   - Exakte Maße deiner Lochrasterplatine & USB-C-Panel-Mount-Buchse
   - Ob dein CC1101 & nRF24L01+ eine u.FL-Buchse, direkte SMA-Buchse oder Lötpads haben
   - Ob du den runden Kippschalter (`Ø 6,2 mm`) oder Schiebeschalter nutzt
3. **Dann generieren wir direkt das parametrische OpenSCAD-Skript (`.scad`) + druckfertiges Unterteil- & Deckel-`.stl`**, bei dem jedes Loch auf `0,1 mm` passt!
