# DoubleAgent Cyberbox — Einkaufs- & Bestückungs-Checkliste

Zum Abhaken. Was du schon hast, einfach ankreuzen. Erklärung zu jedem Teil:
[Bauteil-Übersicht](CYBERBOX-COMPONENT-GUIDE.md).

Gliederung:
- **A)** Boards & Module (werden auf das Carrier-PCB **gesteckt**) — hiervon hast du evtl. schon einiges.
- **B)** Bauteile, die auf das Carrier-PCB **gelötet** werden (das „Tütchen Kleinteile“).
- **C)** Steck-/Buchsenleisten.
- **D)** Antennen, Kabel, Gehäuse (Außenrum).

---

## A) Boards & Module (gesteckt) — „habe ich schon?“

| ✓ | Teil | Wofür | Hinweis beim Kauf |
|---|---|---|---|
| ☐ | **ESP32-C6-DevKitC-1** (U1) | Haupt-Funkcontroller | Original Espressif, Reihenabstand 22,86 mm |
| ☐ | **Raspberry Pi Pico** (U2) | Logic/Bus/HID/nRF24 | normale Variante reicht; Stiftleisten anlöten |
| ☐ | **CC1101-Modul** (an J2) | Sub-GHz 433/868 MHz | 3,3-V-Modul, Antenne per Pigtail |
| ☐ | **LoRa SX1276 / RFM95 Breakout** (an J3) | 868-MHz-LoRa | **868-MHz-EU-Variante**, mit u.FL/SMA |
| ☐ | **nRF24L01+ (PA/LNA, mit SMA)** (an J8) | 2,4 GHz | steckt direkt in die 2×4-Buchse |
| ☐ | **MicroSD-Modul 3,3 V** (an J4) | Collector-Speicher | **ohne** Pegelwandler (kein 74LVC125-Board) |
| ☐ | **PN532 V3** (an J5) | 13,56-MHz-NFC | DIP-Schalter auf **I²C** stellen |
| ☐ | **RDM6300 + 125-kHz-Spule** (an J6) | 125-kHz-RFID | Versorgung 5 V |
| ☐ | **IR-Empfänger** TSOP4838 oder VS1838B (an J7) | IR empfangen | Pinfolge OUT–GND–VS prüfen |
| ☐ | **940-nm-IR-LED (5 mm)** (an J7) | IR senden | normale IR-LED, kräftig |
| ☐ | **MicroSD-Karte** | FAT32 formatiert | 8–32 GB, Endurance-Karte ideal |

---

## B) PCB-Bauteile zum Löten (das Kleinteil-Tütchen)

Alles Durchsteckmontage (THT). Mengen exakt aus der [Stückliste](cyberbox-pcb/out/cyberbox-carrier-bom.csv).

### Widerstände (0,25 W, axial)
| ✓ | Menge | Wert | Refs | Zweck |
|---|---|---|---|---|
| ☐ | 5 | **10 kΩ** | R1 R2 R3 R4 R5 | SPI-Chip-Select-Pull-ups |
| ☐ | 10 | **1 kΩ** | R6 R8 + R15–R22 | RDM-Teiler (oben), IR-Basis, 8× EXT1-Schutz |
| ☐ | 1 | **2 kΩ** | R7 | RDM-Teiler (unten) |
| ☐ | 1 | **100 Ω** | R9 | IR-LED-Strombegrenzung |
| ☐ | 5 | **4,7 kΩ** | R10 R11 R12 R13 R14 | 1-Wire + I²C-Pull-ups (R13/R14 optional) |

### Kondensatoren
| ✓ | Menge | Wert | Refs | Zweck |
|---|---|---|---|---|
| ☐ | 4 | **100 nF** Keramik (RM 5 mm) | C1 C2 C3 C9 | schnelle Entstörung |
| ☐ | 4 | **10 µF / 16 V** Elko (Ø5, RM 2 mm) | C4 C5 C6 C7 | Stütz-Elkos an den Funkmodulen |
| ☐ | 1 | **22 µF / 10 V** Elko | C8 | Puffer am 3,3-V-Regler |

### Halbleiter / aktiv
| ✓ | Menge | Wert | Refs | Zweck |
|---|---|---|---|---|
| ☐ | 3 | **1N5819** Schottky | D1 D2 D3 | Strom-Oder-Schaltung |
| ☐ | 1 | **LM1117T-3.3** (TO-220) | U3 | 3,3-V-Regler |
| ☐ | 1 | **BC547** (TO-92) | Q1 | IR-LED-Treiber. *2N2222A? → um 180° gedreht einsetzen (andere Pinfolge!)* |
| ☐ | 1 | **Polyfuse Bourns MF-RHT050** (0,5 A) | F1 | 5-V-Sicherung |

### Taster
| ✓ | Menge | Typ | Refs | Zweck |
|---|---|---|---|---|
| ☐ | 2 | **6×6 mm THT-Taster** | SW1 SW2 | ESP- und Pico-Taster |

---

## C) Steck- & Buchsenleisten (alle 2,54 mm Raster)

**Begriffe:** *Buchse* = weiblich (Aufnahme), *Stift* = männlich (Pins). *gerade* = senkrecht,
*abgewinkelt* = 90° zur Kante. Faustregel hier: **Buchse, wo etwas eingesteckt wird; Stift, wo ein Dupont-Kabel hingeht.**

| ✓ | Menge | Genau was | Refs | Zweck / Suchbegriff |
|---|---|---|---|---|
| ☐ | 2 | **Buchsenleiste 1×16, gerade** (weiblich) | U1 | ESP-Sockel · „Buchsenleiste 2,54mm 16-polig gerade“ |
| ☐ | 2 | **Buchsenleiste 1×20, gerade** | U2 | Pico-Sockel · „…20-polig gerade“ |
| ☐ | 1 | **Buchsenleiste 2×4, gerade** (zweireihig) | J8 | nRF24-Sockel · „Buchsenleiste 2x4 2,54mm“ |
| ☐ | 1 | **Buchsenleiste 1×10, abgewinkelt** (90°) | J9 | EXT1 Logic-Port (Kante) · „…10-polig gewinkelt“ |
| ☐ | 1 | **Buchsenleiste 1×12, abgewinkelt** (90°) | J10 | EXT2 Bus-Port (Kante) · „…12-polig gewinkelt“ |
| ☐ | — | **Stiftleisten 1×3 … 1×8, gerade** (männlich) | J2–J7, J1, J11, J12 | Modul-/Reserve-Header · „Stiftleiste 2,54mm gerade“ |

> **Einkaufstrick:** Die geraden einreihigen Leisten als lange **1×40-Abbrechleiste** kaufen (je ein Satz Stift *und* Buchse) und auf Länge knipsen. Nur die **abgewinkelten** EXT-Buchsen separat besorgen (1×10 + 1×12, oder länger und kürzen).
>
> **Board-Seite nicht vergessen:** Der Pico braucht angelötete **Stiftleisten**, damit er in die Buchsen passt; der ESP32-C6-DevKitC-1 kommt meist schon mit Stiften.

---

## D) Antennen, Kabel, Gehäuse (Außenrum)

Details & genaue Typen: [Haupt-Doku, Abschnitt 2D](CYBERBOX-BOM-AND-SCHEMATIC.md). Kurzfassung:

| ✓ | Teil | Menge | Hinweis |
|---|---|---|---|
| ☐ | **SMA-Female-Bulkhead → u.FL-Pigtail** | 3 | Standard-SMA (nicht RP-SMA) |
| ☐ | **SMA-Antennen 433 / 868 / 2400 MHz** | je 1 | SMA-Male |
| ☐ | **Dupont-Kabel F-F, 10–15 cm** | ~30 | Module ↔ Header |
| ☐ | **PBS-110 Panel-Taster (Ø 7 mm)** | 2 | an J11 (optional) |
| ☐ | **M3 Einschmelzmuttern + Schrauben** | 8 + 8 | Gehäuse/PCB |
| ☐ | **Gehäuse drucken** (PETG/PLA+) | 1 | [STL-Dateien](cyberbox-enclosure/README.md), **kein** Carbon-Filament |

---

## E) Die Platine selbst

| ✓ | Teil | Hinweis |
|---|---|---|
| ☐ | **Carrier-PCB bestellen** | `cyberbox-pcb/fab/cyberbox-carrier-gerbers.zip` bei JLCPCB/PCBWay: 2 Lagen, 100×80 mm, 1,6 mm FR4 |

---

## F) Optionales Zubehör (kein Pflichtteil der Box, steckbar)

| ✓ | Teil | Wofür | Hinweis / Suchbegriff |
|---|---|---|---|
| ☐ | **TXS0108E Level-Shifter-Modul** (8-Kanal, bidirektional) | 5-V-Logik/-Bus an EXT1/EXT2 **lesen *und* treiben** (I²C/SPI/UART) | fertiges Breakout ~1–2 €; „TXS0108E 8 channel level converter“. A-Seite = 3,3 V (VA an EXT2-3V3), B-Seite = 5 V (VB an EXT2-5V oder Target), OE auf 3,3 V. Auto-Richtung. |
| ☐ | **Passiver 5V→3,3V-Teiler** (1k/2k pro Kanal) | nur 5-V-Logik **mitlesen** an EXT1 | einfacher als der Shifter, wenn du nur sniffst (einseitig). Selbst bauen oder kleine Adapterplatine. |

> Für reines Mitlesen reicht der **Teiler**; sobald du aktiv treibst oder I²C machst, brauchst du den **TXS0108**.

---

### Reihenfolge beim Löten (grob)
Flache Teile zuerst: liegende Widerstände & Dioden → stehende Widerstände → Taster & Keramik-C → Stiftleisten → Buchsenleisten → Elkos (Polung: `+` = eckiges Pad) → Q1 (flache Seite wie im Aufdruck) → U3 (Metallfahne zur Platinenmitte). Dann die Checkliste in [Haupt-Doku, Abschnitt 8](CYBERBOX-BOM-AND-SCHEMATIC.md) abarbeiten, **bevor** du Module einsteckst.
