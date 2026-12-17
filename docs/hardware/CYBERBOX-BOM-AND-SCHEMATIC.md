# DoubleAgent Cyberbox — Einkaufsplan (BOM), Flipper-Style Pin-Header & Schaltplan

Dieses Dokument beschreibt den Bau einer kompakten **All-in-One Cyberbox** auf Basis von **1× ESP32-C6** + **1× Raspberry Pi Pico (RP2040)** mit dauerhaft verdrahteten Funk-, IR-, RFID/NFC- und Bus-Modulen sowie **zwei nach außen geführten Flipper-Style GPIO/Probe/Bus-Buchsenleisten**. Alle Pinbelegungen entsprechen **1:1 den DoubleAgent-Standardprofilen** (`PINS` im Cyberdeck).

> **3,3 V Logic-Regel:** Sowohl der **ESP32-C6**, der **Raspberry Pi Pico** als auch **CC1101, SX1276/SX1262 (LoRa) und nRF24L01+** sind **strikt 3,3 V** (nicht 5 V-tolerant). 5 V-Signale (z. B. RDM6300 TX oder 5 V-Wiegand-Leser) dürfen nur über einen Spannungsteiler (`1 kΩ / 2 kΩ`) an einen GPIO!

---

## 0. Verdrahtungsplan (Übersichts-Blueprint & Pin-exakter Vektor-Schaltplan)

- **Gehäuse- & Verdrahtungs-Übersicht:** [`cyberbox-wiring-overview.jpg`](cyberbox-wiring-overview.jpg)
- **Pin-exakter Vektor-Schaltplan (zoombar für exakte GPIO-Nummern beim Löten):** [`cyberbox-wiring-diagram.svg`](cyberbox-wiring-diagram.svg)

![DoubleAgent Cyberbox Wiring Overview](cyberbox-wiring-overview.jpg)

![DoubleAgent Cyberbox Pin-Exact Wiring Diagram](cyberbox-wiring-diagram.svg)

---

## 1. Einkaufsplan (BOM)

### A) Vorhandene Kern-Hardware (bereits vorhanden)
| Bauteil | Rolle in der Box | Hinweis |
|---|---|---|
| **ESP32-C6 DevKit** | Haupt-Funk-Controller (Wi-Fi 6, BLE 5.3, **802.15.4/Zigbee**, IR, CC1101, LoRa, NFC, RFID, MicroSD) | Alternativ klassischer ESP32 (falls Zigbee nicht gebraucht wird) |
| **Raspberry Pi Pico (RP2040)** | 8-Kanal Logic Analyzer (`BLIND PROBE`), Wiegand, I2C/SPI/UART/1-Wire Bus-Master, nRF24L01+ | Auf Buchsenleisten steckbar machen, falls er mal als Solo-HID genutzt werden soll |
| **CC1101 (433 MHz / 868 MHz Modul)** | Sub-GHz OOK / 2-FSK RX & TX (Keyfinder, CAME, NICE FLO, KeeLoq, Funksteckdosen) | **3,3 V only!** Antenne über SMA-Pigtail nach außen |
| **IR-Empfänger (VS1838B / TSOP4838)** | 38 kHz Infrarot-RX | Pinbelegung im Datenblatt prüfen (VS1838B ≠ TSOP4838!) |
| **RDM6300 (125 kHz EM4100 + Spule)** | 125 kHz LF-RFID Lesen | Braucht **5 V VCC**, TX zwingend über `1 kΩ / 2 kΩ`-Teiler an ESP RX! |
| **RTL-SDR + ALFA AWUS036ACHM** | Extern per USB am Laptop / Remote-Daemon (oder über internen USB-Hub) | Besser extern/ansteckbar halten (Wärme + HF-Abstand) |

### B) Empfohlene Ergänzungsmodule (noch besorgen)
| Bauteil | Zweck | Ca.-Preis | Worauf achten? |
|---|---|---|---|
| **PN532 NFC Modul (rot/blau, V3)** | 13,56 MHz NFC / NDEF / MIFARE Classic Dump & Magic-Write | ~5–8 € | DIP-Schalter auf **I2C** stellen (`SEL0=1, SEL1=0`), 3,3 V Betrieb |
| **LoRa Modul SX1276 / RFM95 (868 MHz)** *(oder SX1262)* | 868 MHz LoRa / LoRaWAN / Meshtastic RX & TX | ~6–10 € | **868 MHz EU-Variante** kaufen, **mit u.FL / SMA-Anschluss** |
| **nRF24L01+ Modul (2,4 GHz)** *(am besten mit PA/LNA + SMA)* | 2,4 GHz Enhanced ShockBurst (126-Kanal-Scan, ESB/HID) | ~2–5 € | **Zwingend 10 µF Elko + 100 nF Kerko** direkt an VCC/GND löten! |
| **MicroSD-Kartenmodul (SPI, 3,3 V)** *(optional für Field-Recorder)* | Standalone-Aufzeichnung am **ESP32-C6** (Wi-Fi/BLE/Zigbee/Sub-GHz/LoRa/RFID ohne Laptop). *(Weder ESP32-C6 noch Pi Pico haben einen eigenen SD-Slot — 1 Modul am ESP reicht!)* | ~1,50 € | Version für 3,3 V, `SD_CS = GPIO 22` + `10 kΩ` Pull-Up |
| **3,3 V Step-Down Buck-Regler (mind. 1,5 A, z. B. MP1584 / Pololu D24V10F3)** | Saubere, eigene 3,3 V-Versorgung für alle Funkmodule | ~2–4 € | **Vor dem Anlöten auf exakt 3,30 V messen/einstellen!** |
| **Mini 4-Port USB-2.0-Hub-Platine** *(z. B. FE1.1s Modul)* | 1× USB-C-Kabel nach außen für ESP32-C6 + Pi Pico gleichzeitig | ~3–5 € | Plus 2 kurze interne USB-Pigtails (USB-A auf USB-C / Micro-USB) |

### C) Kleinteile, Flipper-Style Header, Schutzbeschaltung & Gehäuse
| Bauteil | Menge | Ca.-Preis | Zweck |
|---|---|---|---|
| **940 nm IR-LED + NPN-Transistor (2N2222 / BC547)** | 1 Set | ~1 € | Kräftiger IR-Sender (`100 Ω` an 5 V + `1 kΩ` Basiswiderstand) |
| **Widerstands-Sortiment (`100 Ω`, `1 kΩ`, `2 kΩ`, `4,7 kΩ`, `10 kΩ`)** | 1 Set | ~3 € | `10 kΩ` SPI-CS Pull-Ups, `4,7 kΩ` 1-Wire Pull-Up, `1k/2k` 5V→3,3V Teiler, 8× `1 kΩ` Probe-Schutz |
| **Kondensatoren: `10 µF` Elko + `100 nF` Keramik** | je 5× | ~2 € | Entstörung direkt an VCC/GND von CC1101, LoRa & nRF24L01+ |
| **SMA-Buchsen-Pigtails (IPEX/u.FL → SMA) + 433/868/2400 MHz Antennen** | 2–3 Sets | ~8–12 € | Antennen sauber aus dem Gehäuse führen (**nie ohne Antenne senden!**) |
| **2,54 mm Female Pin-Header (1× 10-Pin + 1× 12-Pin) + Dupont/Krokoklemmen-Set** | 1 Set | ~5 € | **Flipper-Style Außen-Ports** für Logic/Wiegand Probes & I2C/SPI/UART/1-Wire |
| **Lochrasterplatine (z. B. 7×9 cm) + kompaktes Kunststoffgehäuse (ABS, kein Metall!)** | 1 Set | ~6–10 € | **Kein Metallgehäuse**, da interne PN532/RDM6300/ESP-Antennen sonst abgeschirmt werden |
| **Kippschalter + 2× Taster (Slot-Trigger / Recorder-Mode)** *(optional)* | 1 Set | ~2 € | Hardware-Trigger für Flash-Slots & Standalone-Recorder |

**Gesamtkosten Box-Innenleben (ohne bereits vorhandene Teile):** ca. **35–55 €**.

### D) Sinnvolle externe USB-Upgrades (separat ansteckbar — nicht fest in die Box löten)
| Bauteil | Zweck / Mehrwert | Ca.-Preis | Kauf-Hinweis |
|---|---|---|---|
| **Proxmark3 Easy (512 KB Flash)** | Profi-RFID & NFC (125 kHz + 13,56 MHz): MIFARE Classic Key-Recovery (Nested/Hardnested), T5577 Klonen, HID Prox, aktives Leser-Sniffing & Karten-Emulation | ~35–50 € | **Unbedingt 512 KB Flash-Version** für aktuelle **Iceman/RRG-Firmware** kaufen (nicht 256 KB!) |
| **TI CC2652P USB-Stick** *(z. B. Sonoff ZBDongle-P mit Sniffle-FW)* **oder Nordic nRF52840 Dongle** | Echtes **BLE 5.x Connection-Following & Extended Advertising** + **Zigbee / 802.15.4 PCAP-Sniffing** (Wireshark) — **klar besser & günstiger als Ubertooth One!** | ~12–25 € | CC2652P hat externe SMA-Antenne und läuft top mit *Sniffle* |
| **HackRF One** *(optionales Langzeit-Upgrade)* | Wideband SDR **RX & TX** (`1 MHz – 6 GHz`, Half-Duplex) für komplexe Modulationen, Replay & Spektrum-Forschung *(optional mit PortaPack H2/H4)* | ~120–280 € | Erst sinnvoll, wenn RTL-SDR (RX) + CC1101/LoRa nicht mehr reichen |

---

## 2. Flipper-Style Außen-Header (für Probes, Busse & Sensoren)

Genau wie beim Flipper Zero werden **zwei versenkte 2,54 mm Female Pin-Header** sauber nach außen an die Gehäuseoberseite geführt und beschriftet — einfach Dupont-Kabel oder Logic-Analyzer-Clips einstecken:

### EXT HEADER 1 — `8-CH LOGIC & WIEGAND PROBE` (10-Pin, am Pi Pico)
| Header-Pin | Signal | Pico GPIO | Schutz / Verwendung |
|---|---|---|---|
| **Pin 1** | **GND** | `GND` | **Immer zuerst an Target-Masse klemmen!** |
| **Pin 2** | **CH0 / WIEGAND D0** | `GP2` | über `1 kΩ` Schutzwiderstand (`BLIND PROBE` / Wiegand D0) |
| **Pin 3** | **CH1 / WIEGAND D1** | `GP3` | über `1 kΩ` Schutzwiderstand (`BLIND PROBE` / Wiegand D1) |
| **Pin 4** | **CH2** | `GP4` | über `1 kΩ` Schutzwiderstand |
| **Pin 5** | **CH3** | `GP5` | über `1 kΩ` Schutzwiderstand |
| **Pin 6** | **CH4** | `GP6` | über `1 kΩ` Schutzwiderstand |
| **Pin 7** | **CH5** | `GP7` | über `1 kΩ` Schutzwiderstand |
| **Pin 8** | **CH6** | `GP8` | über `1 kΩ` Schutzwiderstand |
| **Pin 9** | **CH7** | `GP9` | über `1 kΩ` Schutzwiderstand |
| **Pin 10** | **GND** | `GND` | Zweite Referenzmasse |

### EXT HEADER 2 — `FLIPPER-STYLE BUS & EXPANSION PORT` (12-Pin, am Pi Pico)
| Header-Pin | Signal | Pico GPIO / Rail | Verwendung |
|---|---|---|---|
| **Pin 1** | **3.3V OUT** | `3.3V Buck` | Stromversorgung für externe 3,3 V Sensoren/EEPROMs (max. 300 mA) |
| **Pin 2** | **5V OUT** | `5V VBUS` | Nur Ausgang für 5 V Target-Module (niemals an GPIOs brücken!) |
| **Pin 3** | **GND** | `GND` | Gemeinsame Masse |
| **Pin 4** | **I2C SDA** | `GP26` *(in `PINS` setzen!)* | Komplett frei von CH0..CH7 — externe I2C-Sensoren / EEPROMs |
| **Pin 5** | **I2C SCL** | `GP27` *(in `PINS` setzen!)* | I2C Clock |
| **Pin 6** | **UART TX** | `GP0` | 3,3 V Debug-UART Ausgang (an Target RX) |
| **Pin 7** | **UART RX** | `GP1` | 3,3 V Debug-UART Eingang (an Target TX; bei 5 V Target `1k/2k` Teiler!) |
| **Pin 8** | **SPI SCK** | `GP18` | Externer SPI-Flash-Dump (W25Q32/64) — teilt sich SPI mit nRF24 |
| **Pin 9** | **SPI MOSI** | `GP19` | Externer SPI MOSI |
| **Pin 10** | **SPI MISO** | `GP16` | Externer SPI MISO |
| **Pin 11** | **SPI CS EXT** | `GP20` | Eigener Chip-Select für externe SPI-Chips (`10 kΩ` Pull-Up an 3,3 V) |
| **Pin 12** | **1-WIRE / iButton** | `GP14` | `4,7 kΩ` Pull-Up an 3,3 V (DS1990A iButton / DS18B20) |

---

## 3. Interne Pin-zu-Pin-Verdrahtung (Board A: ESP32-C6 & Board B: Pi Pico)

### Board A: ESP32-C6 (Wireless, Sub-GHz, LoRa, IR, NFC, RFID, SD)
| Funktion / Modul | Modul-Pin | ESP32-C6 GPIO | DoubleAgent Pin-Role | Schutz / Hinweis |
|---|---|---|---|---|
| **Shared SPI Bus** | `SCK / MOSI / MISO` | **GPIO 21 / 19 / 20** | `spi_sck` / `spi_mosi` / `spi_miso` | Geht an CC1101 + LoRa (+ opt. MicroSD) |
| **CC1101** | `CSN` / `GDO0` | **GPIO 18 / 10** | `cc1101_cs` / `cc1101_gdo0` | `10 kΩ` Pull-Up auf `CSN`, `10 µF + 100 nF` an 3,3 V |
| **LoRa SX1276** | `NSS` / `RST` / `DIO0` | **GPIO 11 / 15 / 1** | `lora_cs` / `lora_rst` / `lora_dio0` | `10 kΩ` Pull-Up auf `NSS`; **GPIO 15** nutzen (GPIO 14 fehlt auf DevKitC-1!); **nie ohne Antenne TX!** |
| **MicroSD (Opt.)** | `CS` | **GPIO 23** *(oder 22 via Jumper)* | `sd_cs` *(Field Recorder)* | `10 kΩ` Pull-Up auf `CS`, 3,3 V — Standard-FW nutzt `GPIO 23` |
| **PN532 (NFC)** | `SDA / SCL` | **GPIO 6 / 7** | `i2c_sda` / `i2c_scl` | DIP-Schalter auf **I2C** (`0x24`), 3,3 V |
| **RDM6300 (125 kHz)** | `TX (5 V!)` | **GPIO 4** | `rfid_rx` | **Zwingend `1 kΩ / 2 kΩ` Teiler!** VCC = 5 V |
| **IR-Empfänger** | `OUT` | **GPIO 2** | `ir_rx` | 3,3 V + GND |
| **IR-LED Sender** | `Basis (NPN)` | **GPIO 3** | `ir_tx` | `GP3 → 1 kΩ → BC547/2N2222 Basis`, `+5V → 100 Ω → IR-LED → Kollektor` |
| **Slot-Taster** | `Button` | **GPIO 9** | `button` | Gegen GND (interner Pull-Up) |

### Board B: Raspberry Pi Pico (Internes Funkmodul)
| Funktion / Modul | Modul-Pin | Pico GPIO | DoubleAgent Pin-Role | Schutz / Hinweis |
|---|---|---|---|---|
| **nRF24L01+ SPI** | `SCK / MOSI / MISO` | **GP18 / GP19 / GP16** | `spi_sck` / `spi_mosi` / `spi_miso` | **10 µF + 100 nF direkt am Modul!** |
| **nRF24L01+ Control** | `CE / CSN` | **GP13 / GP21** | `nrf24_ce` / `nrf24_csn` | `10 kΩ` Pull-Up auf `CSN` (`GP21`) |
| **Slot-Taster** | `Button` | **GP22** | `button` | Gegen GND |

---

## 4. Schutzschaltungen zum Nachlöten

### A) 5 V → 3,3 V Spannungsteiler (RDM6300 TX & 5 V Wiegand/UART Probes)
```text
5V Ausgang (z.B. RDM6300 TX) ──[ 1 kΩ ]──┬──> ESP/Pico GPIO (max. 3,33 V)
                                         │
                                      [ 2 kΩ ]
                                         │
                                        GND
```

### B) Kräftige IR-LED-Treiberstufe (> 8 m Reichweite)
```text
+5V ──[ 100 Ω ]──[ 940nm IR-LED (+ / -) ]──> Kollektor (BC547 / 2N2222)
                                              │
ESP GPIO 3 (IR_TX) ──[ 1 kΩ ]───────────────> Basis
                                              │
                                            Emitter ──> GND
```

---

## 5. Sichere Inbetriebnahme-Checkliste (vor dem ersten Einstecken!)

1. **Ohne Mikrocontroller & Funkmodule zuerst:** 3,3 V-Buck-Regler an 5 V anschließen und mit Multimeter exakt **`3,30 V`** messen/einstellen.
2. **Durchgangsprüfung:** Zwischen `5 V ↔ GND` und `3,3 V ↔ GND` prüfen, dass kein Kurzschluss besteht.
3. **Antennen aufschrauben:** SMA-Antennen auf CC1101, LoRa und nRF24L01+ aufschrauben, **bevor** Strom angelegt wird.
4. **Spannungsteiler testen:** RDM6300 TX im Ruhezustand messen → am GPIO-Pin dürfen max. **3,3 V** anliegen.
5. **In DoubleAgent testen:**
   - Pico per `FLASH FIRMWARE` (`da-deck-pico.uf2`) flashen → in `PINS` `i2c_sda = 26`, `i2c_scl = 27` setzen & als Profil `Cyberbox-Pico` speichern → `I2C SCAN` & `NRF24 SCAN` testen.
   - ESP32-C6 flashen → `PINS` Profil als `Cyberbox-ESP32C6` speichern → `IR`, `CC1101`, `PN532`, `LoRa` testen.
