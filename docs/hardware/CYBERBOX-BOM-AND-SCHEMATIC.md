# DoubleAgent Cyberbox — Bill of Materials, Pinout & Schematic (Rev 1.1)

The Cyberbox is a compact all-in-one hardware unit for the Cyberdeck (`F-50`):
**1× ESP32-C6-DevKitC-1** (radio side: Wi-Fi 6, BLE, 802.15.4, Sub-GHz, LoRa, IR, NFC, RFID, microSD) and
**1× Raspberry Pi Pico** (8-channel logic analyzer, Wiegand, I²C/SPI/UART/1-Wire, nRF24L01+) on a shared
**100 × 80 mm carrier PCB** with two **Flipper-style sockets** at the enclosure edge.

| What | Where | Status |
|---|---|---|
| Schematic (KiCad 8, real symbols) | [`cyberbox-pcb/cyberbox-carrier.kicad_sch`](cyberbox-pcb/cyberbox-carrier.kicad_sch) · [PDF](cyberbox-pcb/out/cyberbox-carrier-schematic.pdf) | ERC: 0 errors / 0 warnings |
| PCB (2 layers, THT) + Gerbers | [`cyberbox-pcb/`](cyberbox-pcb/README.md) | DRC: 0 violations, 0 unrouted nets, schematic parity OK |
| Enclosure (OpenSCAD + STL) | [`cyberbox-enclosure/`](cyberbox-enclosure/README.md) | STLs watertight (0 non-manifold edges) |
| BOM (CSV, generated from the netlist) | [`cyberbox-pcb/out/cyberbox-carrier-bom.csv`](cyberbox-pcb/out/cyberbox-carrier-bom.csv) | — |

![Schematic](cyberbox-pcb/out/preview-schematic.png)

> [!WARNING]
> **3.3 V logic rule.** ESP32-C6, RP2040, CC1101, SX1276/SX1262 and nRF24L01+ are **not 5 V tolerant**.
> Feed 5 V signals (RDM6300 TX, 5 V Wiegand readers, 5 V UART targets) into a GPIO only through a voltage divider
> (`1 kΩ / 2 kΩ`) or the `1 kΩ` series resistors on EXT1. The series resistors only limit the current when
> something is miswired; they are **not** a level shifter for a permanent 5 V signal.

---

## 1. Architecture & power

```text
 ESP USB (DevKit 5V pin) ──────────────────────┬──────────── +5V rail ── RDM6300, IR LED, F1 → EXT2 5V
 Pico USB (VBUS) ──[D2 1N5819]──────────────────┤                  │
 J1 external 5 V ──[D3 1N5819]──────────────────┘                  ├─[D1 1N5819]── Pico VSYS
                                                                   └─[U3 LM1117T-3.3]── +3V3 rail
                                                                        CC1101 · LoRa · nRF24 · SD · PN532 · IR RX · pull-ups · EXT2 3V3
```

- **Diode-OR:** any of the three sources can power the whole box. With only the Pico plugged in, the ESP and all
  modules still run (via D2 → DevKit 5V pin).
- **Dedicated 3.3 V rail (U3):** all radios run from the LM1117 (800 mA max, low noise, THT).
  The **DevKit's 3V3 pin is deliberately left unconnected.** Two regulators on the same net (DevKit LDO + box
  regulator) fight each other; Rev 1.0 had exactly this bug.
- **Alternative to the LDO:** leave U3 out and feed a 3.3 V buck module (set to exactly 3.30 V first) into
  `J1-3 (3V3)` / `J1-4 (GND)`.
- **Polyfuse F1 (0.5 A):** protects the USB port if the EXT2 5 V pin is shorted.

> [!CAUTION]
> **Still to verify (DevKit schematic):** whether the two USB-C ports of the ESP32-C6-DevKitC-1 are diode-isolated
> from its 5V pin has not been checked. Until it is: **do not use J1 (external 5 V) while an ESP USB cable is
> plugged in.** Laptop USB on both ESP and Pico at the same time is fine (same source, ~5 V).

---

## 2. Shopping list

### A) Core hardware (already available)
| Part | Role | Note |
|---|---|---|
| **ESP32-C6-DevKitC-1** (v1.2 or later) | main radio controller | row pitch **22.86 mm**, plugs into 2× 1×16 female sockets |
| **Raspberry Pi Pico** (RP2040) | logic analyzer, bus master, nRF24, HID | solder male headers, plug into 2× 1×20 sockets (17.78 mm) |
| **CC1101 module** (433 or 868 MHz) | Sub-GHz OOK/2-FSK RX/TX | 3.3 V; antenna via pigtail to SMA #1 |
| **IR receiver** TSOP4838 or VS1838B | 38 kHz IR RX | both are **OUT–GND–VS** (check the datasheet; KY-022 modules and TSOP17xx differ!) |
| **RDM6300** + 125 kHz coil | read EM4100 | VCC = **5 V**; TX goes through the 1k/2k divider on the PCB |
| RTL-SDR, ALFA AWUS036ACHM | external via USB | do not build into the box (heat, RF separation) |

### B) Add-on modules
| Part | Purpose | approx. | What to look for |
|---|---|---|---|
| **PN532 V3** (Elechouse layout) | 13.56 MHz NFC / MIFARE | €5–8 | DIP switches to **I²C: SEL0 = ON, SEL1 = OFF** (address `0x24`); I²C header order GND VCC SDA SCL = J5 |
| **LoRa SX1276/RFM95 breakout**, 868 MHz | LoRa / Meshtastic RX/TX | €6–10 | EU-868 variant with u.FL/SMA; a bare RFM95 has 2 mm pitch and needs a breakout |
| **nRF24L01+ PA/LNA** with SMA | 2.4 GHz ESB | €3–5 | plugs straight into J8 (standard 2×4 pinout); 10 µF + 100 nF are on the PCB |
| **3.3 V microSD module *without* level shifter** | Collector Mode | ~€2 | Modules with a 74LVC125/AMS1117 (the common 5 V "Catalex" boards) **do not release MISO** and block the shared SPI bus (CC1101/LoRa). Use directly wired 3.3 V modules only |

### C) Carrier PCB parts (THT)
The complete grouped list with footprints is
[`cyberbox-carrier-bom.csv`](cyberbox-pcb/out/cyberbox-carrier-bom.csv). Summary:

| Qty | Part | References |
|---|---|---|
| 1 | LM1117T-3.3 (TO-220) | U3 |
| 3 | 1N5819 Schottky | D1 D2 D3 |
| 1 | Polyfuse Bourns MF-RHT050 (0.5 A hold) | F1 |
| 1 | BC547 (TO-92, C-B-E) | Q1; a 2N2222A is **E-B-C** and must be inserted rotated by 180° |
| 10 | 1 kΩ | R6 R8, R15–R22 (EXT1 protection) |
| 1 | 2 kΩ | R7 |
| 1 | 100 Ω | R9 (IR LED, ≈ 35 mA) |
| 5 | 10 kΩ | R1–R5 (SPI CS pull-ups) |
| 5 | 4.7 kΩ | R10 (1-Wire), R11/R12 (Pico I²C), R13/R14 (ESP I²C; optional if the PN532 board already has pull-ups) |
| 4 | 100 nF ceramic (5 mm pitch) | C1 C2 C3 C9 |
| 4 | 10 µF / 16 V electrolytic (Ø 5 mm, 2 mm pitch) | C4 C5 C6 C7 |
| 1 | 22 µF / 10 V electrolytic | C8 |
| 2 | 6 × 6 mm THT push button | SW1 SW2 |
| 2+2 | female header 1×16 + 1×20 (2.54 mm) | sockets for DevKit and Pico |
| 2 | **right-angle** female header 1×12 and 1×10 | J10 EXT2, J9 EXT1 |
| 1 | female header 2×4 | J8 nRF24 |
| — | male headers 1×3 … 1×8 | J1–J7, J11, J12 |

### D) Enclosure & wiring
| Part | Qty | Note |
|---|---|---|
| M3 × 5.7 heat-set inserts (e.g. Ruthex) | 8 | 4× lid, 4× PCB standoffs; hole in the model **Ø 4.0 mm** (Ø 4.6 mm is the insert's outer diameter!) |
| M3 × 8 countersunk + M3 × 6 cap screws | 4 each | lid / PCB |
| SMA female bulkhead → u.FL pigtail (RG178, 10–15 cm) | 3 | **standard SMA** (not RP-SMA) for all three, plus matching SMA male antennas for 433/868/2400 MHz |
| PBS-110 panel push buttons (Ø 7 mm) | 2 | to J11, in parallel with SW1/SW2 |
| Dupont jumpers F-F, 10–15 cm | ~30 | modules in the side bays ↔ pin headers |

**Optional USB tools** (external, not in the box): Proxmark3 Easy **512 KB** (Iceman firmware),
Sonoff ZBDongle-P / nRF52840 dongle (Sniffle, Zigbee PCAP), HackRF One.

---

## 3. Flipper-style external sockets (north edge)

Both are **right-angle female sockets** at the board edge; Dupont plugs go in **sideways through the enclosure
wall**. Pin 1 is at the **east** end of each socket, i.e. **leftmost when seen from outside**.

### EXT1 — 8-CH LOGIC / WIEGAND (J9, 10 pins, Pico)
| Pin | Signal | Pico | Note |
|---|---|---|---|
| 1 | GND | GND | clip to target ground first |
| 2 | CH0 / Wiegand D0 | GP2 | via 1 kΩ (R15) |
| 3 | CH1 / Wiegand D1 | GP3 | via 1 kΩ (R16) |
| 4–9 | CH2 … CH7 | GP4 … GP9 | 1 kΩ each (R17–R22) |
| 10 | GND | GND | |

### EXT2 — BUS PORT (J10, 12 pins, Pico)
| Pin | Signal | Pico / rail | Note |
|---|---|---|---|
| 1 | 3V3 OUT | +3V3 (U3) | for external sensors/EEPROMs, ≤ 300 mA recommended |
| 2 | 5V OUT | +5V via F1 (0.5 A) | supply only, never to a GPIO |
| 3 | GND | GND | |
| 4 | I²C SDA | GP26 | 4.7 kΩ pull-up (R11) |
| 5 | I²C SCL | GP27 | 4.7 kΩ pull-up (R12) |
| 6 | UART TX | GP0 | → target RX |
| 7 | UART RX | GP1 | ← target TX (5 V target: 1k/2k divider!) |
| 8 | SPI SCK | GP18 | shared with nRF24 |
| 9 | SPI MOSI | GP19 | |
| 10 | SPI MISO | GP16 | |
| 11 | SPI CS (external) | GP20 | 10 kΩ pull-up (R5) |
| 12 | 1-Wire / iButton | GP14 | 4.7 kΩ pull-up (R10); `onewire.search` lists ROM IDs (DS1990A, DS18B20, ...) |

---

## 4. Internal wiring (identical to schematic and PCB)

### ESP32-C6-DevKitC-1 (header J1 = pins 1–16, J3 = pins 17–32)
| Function | Module pin | GPIO (header pin) | PINS role | Note |
|---|---|---|---|---|
| SPI SCK / MOSI / MISO | — | **IO21 (J3-7) / IO19 (J3-9) / IO20 (J3-8)** | `spi_sck/mosi/miso` | shared by CC1101, LoRa, microSD |
| CC1101 CSN / GDO0 | J2-6 / J2-7 | IO18 (J3-10) / IO10 (J1-10) | `cc1101_cs` / `cc1101_gdo0` | 10 kΩ pull-up R1 |
| LoRa NSS / RST / DIO0 | J3-6/7/8 | IO11 (J1-11) / **IO15 (J3-4)** / IO1 (J1-8) | `lora_cs/rst/dio0` | IO14 is **not** broken out on the DevKitC-1. IO15 is a strapping pin (harmless as an output to RST) |
| microSD CS | J4-6 | **IO23 (J3-5)** | `sd_cs` | = firmware default, 10 kΩ pull-up R3 |
| PN532 SDA / SCL | J5-3 / J5-4 | IO6 (J1-5) / IO7 (J1-6) | `i2c_sda/scl` | I²C `0x24`, also used by `bus.i2c.*` |
| RDM6300 TX | J6-3 → R6/R7 | IO4 (J1-3) | `rfid_rx` | 1k/2k divider → max. 3.33 V; IO4 = strapping pin MTMS (idle high is harmless) |
| IR receiver OUT | J7-3 | IO2 (J1-12) | `ir_rx` | VS = 3.3 V |
| IR LED (via Q1) | J7-4/5 | IO3 (J1-13) → R8 1 kΩ → base | `ir_tx` | +5V → R9 100 Ω → LED → Q1 |
| Button | SW1 / J11-1 | IO9 (J3-11) | `button` | = DevKit BOOT button (strapping): held during reset → download mode |
| Spare | J12 | IO0, IO5, IO22 | — | free for extensions |
| not used | — | IO8 (RGB LED, strapping), IO12/13 (USB), IO16/17 (UART0 of the USB-UART bridge) | — | left free on purpose |

### Raspberry Pi Pico
| Function | GPIO (pin) | PINS role | Note |
|---|---|---|---|
| Logic CH0–CH7 | GP2–GP9 (4–7, 9–12) | fixed in firmware | via R15–R22 to EXT1 |
| nRF24 SCK / MOSI / MISO | GP18 / GP19 / GP16 (24 / 25 / 21) | `spi_sck/mosi/miso` | shares SPI0 with EXT2 |
| nRF24 CE / CSN | GP13 (17) / GP21 (27) | `nrf24_ce/csn` | 10 kΩ pull-up R4 |
| I²C (EXT2) | GP26 / GP27 (31 / 32) | `i2c_sda/scl` | firmware default (older firmware used 4/5 = CH2/CH3) |
| UART (EXT2) | GP0 / GP1 (1 / 2) | — | firmware `Serial1` (the RDM6300 driver uses the same pins) |
| external SPI CS | GP20 (26) | `cc1101_cs` | that is the name of the generic SPI CS role in the Pico firmware |
| 1-Wire | GP14 (19) | `onewire` | pull-up R10 |
| Button | GP22 (29) | — | SW2 / J11-3 |
| Power | VSYS (39) ← D1, VBUS (40) → D2 | — | 3V3_OUT (36) left open |

### Module headers on the PCB
| Ref | Module | Pin order (pin 1 → n) |
|---|---|---|
| J2 | CC1101 | 3V3 · GND · MOSI · MISO · SCK · CSN · GDO0 |
| J3 | LoRa SX1276 | 3V3 · GND · MOSI · MISO · SCK · NSS · RST · DIO0 |
| J4 | microSD | 3V3 · GND · SCK · MOSI · MISO · CS |
| J5 | PN532 (I²C) | GND · VCC(3V3) · SDA · SCL |
| J6 | RDM6300 | 5V · GND · TX |
| J7 | IR | VS(3V3) · GND · OUT · LED+ · LED− |
| J8 | nRF24L01+ (2×4) | 1 GND · 2 VCC · 3 CE · 4 CSN · 5 SCK · 6 MOSI · 7 MISO · 8 IRQ (n.c.) |
| J1 | Power | 5V input (via D3) · GND · 3V3 · GND |
| J11 | Panel buttons | ESP_BTN · GND · PICO_BTN · GND |
| J12 | ESP spare | 3V3 · GND · IO0 · IO5 · IO22 |

---

## 5. Protection circuits

```text
RDM6300 TX (5 V) ──[R6 1 kΩ]──┬──► IO4  (5 V · 2k/3k = 3.33 V)
                              └─[R7 2 kΩ]── GND

+5V ──[R9 100 Ω]──► LED+ ─(940 nm IR LED)─ LED− ──► Q1 collector (BC547)
IO3 ──[R8 1 kΩ]──► Q1 base   (I_B ≈ 2.6 mA)       Q1 emitter ── GND
I_LED ≈ (5 V − 1.35 V − 0.2 V) / 100 Ω ≈ 35 mA (pulsed with the 38 kHz carrier)
```

Range depends on LED and receiver; with 35 mA expect a few metres. For more range drop R9 to 47 Ω
(≈ 70 mA pulsed). The BC547 handles that (I_C max. 100 mA); check the LED's ratings in its datasheet.

---

## 6. Recommended PINS profiles (Cyberdeck → `PINS` → `APPLY TO DECK`)

**`Cyberbox-ESP32C6`**
```text
ir_rx=2  ir_tx=3  spi_sck=21 spi_mosi=19 spi_miso=20  cc1101_cs=18 cc1101_gdo0=10
lora_cs=11 lora_rst=15 lora_dio0=1  sd_cs=23  button=9
nrf24_ce=-1 nrf24_csn=-1  wiegand_d0=-1 wiegand_d1=-1      # not fitted -> do not drive these pins
i2c_sda=6 i2c_scl=7 rfid_rx=4 rfid_tx=5                    # PN532 + RDM6300 (ESP firmware >= 1.3.0)
```
**`Cyberbox-Pico`** (stored on the Pico; these are also the new defaults)
```text
i2c_sda=26 i2c_scl=27  spi_sck=18 spi_mosi=19 spi_miso=16  cc1101_cs=20
nrf24_ce=13 nrf24_csn=21  wiegand_d0=2 wiegand_d1=3  onewire=14  lora_cs=-1 lora_rst=-1 lora_dio0=-1
```

---

## 7. Firmware and app gaps found while reviewing

Fixed in **ESP firmware 1.3.0 / Pico firmware 1.1.0** (images in `build/firmware/`; the version shows in the Cyberdeck header after connecting):

| # | Problem | Fix |
|---|---|---|
| F1 | esp32c6 default `LORA_RST` was **14** (not broken out on the DevKitC-1) | default is now 15 (firmware + app board profile) |
| F2 | ESP firmware never initialised the PN532/RDM6300 driver or the bus tools; no `i2c_sda/scl`, `rfid_rx/tx` pins; `bus.i2c.*`/`bus.spi.xfer` drove classic-ESP32 pins (SPI/CS lines on the C6); `Serial2` on the C6 | pins are now part of the NVS config (`config.set`/`caps`), drivers start at boot and on every `config.set`; the C6 uses `Serial1` for the RDM6300 |
| F3 | esp32c6 Wiegand defaults 16/17 (UART0 of the USB-UART bridge) were driven at boot | defaults are now `-1` |
| F4 | Pico drove Wiegand D0/D1 (= logic CH0/CH1) OUTPUT HIGH at boot | Wiegand pins stay high-impedance and are only driven during `wiegand.tx` (ESP and Pico) |
| — | Sub-GHz frequency was sent as a string, firmware silently used 433.92 MHz | host sends numbers, firmware also accepts numeric strings |
| — | Pico LoRa/nRF24 had no `SPI.begin()` | SPI0 is routed at boot and on `config.set` |
| — | Pico logic analyzer reported the requested rate, not the real one | cycle-paced sampling; the measured rate is returned and used by the decoders |
| F5 | Pico pins lived in RAM only; default `i2c 4/5` = logic CH2/CH3 | pins persist in LittleFS (`/pins.json`); I²C defaults are now GP26/GP27 |
| F6 | no 1-Wire driver on the Pico | `onewire.search` (SEARCH ROM + CRC-8) on pin `onewire` (default GP14 = EXT2 pin 12); UI: Bus tools → 1-WIRE / IBUTTON ROM SCANNER |

Still open:

| # | Where | Problem | Workaround |
|---|---|---|---|
| F7 | esp32c6 firmware defaults | `nrf24_ce/csn = 0/22` are still driven at boot | set them to `-1` in the profile (harmless on the carrier: J12 spare pins) |

---

## 8. Bring-up (before the first power-on)

1. **Bare PCB:** measure continuity `+5V ↔ GND` and `+3V3 ↔ GND` — there must be no short.
2. **Only U3 + capacitors fitted:** apply 5 V to J1, measure **3.3 V ± 2 %** at `J1-3`.
3. **Check the divider:** plug in the RDM6300; IO4 (DevKit socket J1-3) must not exceed 3.3 V at idle.
4. **Antennas** on every SMA connector **before** transmitting (mandatory for CC1101, LoRa, nRF24 PA).
5. **Plug in DevKit and Pico** (both USB connectors face the board edge), flash (`FLASH FIRMWARE`), create and apply
   both PINS profiles from section 6.
6. Test: Pico `I2C SCAN` (EXT2), `NRF24 SCAN`, `LOGIC CAPTURE`; ESP `IR`, `CC1101`, `LoRa`, `SD`.
   `NFC READ` (PN532) and `RFID READ` (RDM6300) need ESP firmware 1.3.0 or newer.

---

## 9. Errata versus Rev 1.0 (what was fixed)

| Rev 1.0 | Problem | Rev 1.1 |
|---|---|---|
| KiCad "schematic" | contained **0 symbols and 0 wires**, only text boxes and labels — ERC and "Update PCB from Schematic" were impossible | real schematic with library symbols, ERC-clean, netlist cross-checked automatically |
| PCB README: "0 unrouted nets, 0 shorts" | real KiCad DRC: **12 unrouted connections** (3V3, GND, LORA_CS, PICO_SPI_MISO, PICO_SPI_CSEXT), **5 clearance violations** (vias 0.12 mm from pads), broken footprints (6×6 button with 2 instead of 4 pins, 100 nF footprint "P5.00" with 2.54 mm pads) | DRC 0 / 0, stock KiCad footprints |
| EXT1 | the 8× 1 kΩ protection resistors promised in the BOM were missing on the PCB | R15–R22 |
| EXT2 I²C | no pull-ups | R11/R12 4.7 kΩ |
| Power | DevKit 3V3 pin tied directly to the buck output (two regulators fighting) | separated; diode-OR; LDO; polyfuse |
| Mechanics | ESP USB-C pointed straight at the CC1101/LoRa headers (~4 mm) — no cable fits | DevKit and Pico flush with the south edge |
| Enclosure | EXT headers ~19 mm below the lid slot (Dupont cannot reach them); insert hole Ø 4.6 mm (= outer diameter); PN532 pocket right above the ESP antenna; 8 non-manifold edges in the bottom part | right-angle sockets through the north wall, Ø 4.0 mm, pockets away from the antenna, STLs watertight |
| Docs | `SD_CS` sometimes 22, sometimes 23; wiring SVG said `LORA_RST = GPIO 14`; "VS1838B ≠ TSOP4838" (both are OUT-GND-VS); old STL requirements doc (150 × 98 mm, USB hub) contradicted the finished enclosure | unified (`SD_CS = 23`, `LORA_RST = 15`); old images/requirements removed, the KiCad schematic and this document are authoritative |
