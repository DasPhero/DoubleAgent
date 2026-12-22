# DoubleAgent Cyberbox — Component & Design-Rationale Guide

Design reasoning for every part on the [carrier PCB Rev 1.1](cyberbox-pcb/README.md): net, value, *why that value*,
and what failure mode it prevents. Bare numbers are in the [BOM](cyberbox-pcb/out/cyberbox-carrier-bom.csv) and the
[pinout doc](CYBERBOX-BOM-AND-SCHEMATIC.md).

The carrier is a passive motherboard: it hosts two MCUs and the radio/sensor breakouts, provides a clean 3.3 V rail,
and protects the I/O. All signal processing lives in firmware on the plug-in modules; the soldered parts are power,
protection and interconnect only.

---

## 1. MCUs (socketed)

| Ref | Part | Role | Notes |
|---|---|---|---|
| **U1** | ESP32-C6-DevKitC-1 | RF controller: Wi-Fi/BLE/802.15.4 native; SPI master for CC1101 + SX1276 (shared bus); I²C for PN532; UART for RDM6300; IR; SD | On 2× 1×16 female headers (22.86 mm row pitch). Its own 3V3 pin is **not** connected to the carrier rail (see §2). |
| **U2** | Raspberry Pi Pico (RP2040) | 8-ch logic capture (PIO/SIO), I²C/SPI/UART/1-Wire bus master, USB-HID, nRF24 SPI | On 2× 1×20 female headers (17.78 mm pitch), USB toward the board edge. |

Both are socketed so they are field-replaceable and so the carrier can be assembled/tested without them.

---

## 2. Power tree

### Topology

```
                 (no carrier diode)
ESP USB 5V ── DevKit "5V" pin ─────────────┐
Pico USB 5V ── VBUS ──►|── D2 ─────────────┤
J1 external 5V ───────►|── D3 ─────────────┤
                                           ├─ +5V rail ─┬─ RDM6300 VCC, IR-LED anode
                                           │            ├─ F1 (PPTC) ─► EXT2 pin 2 (5V OUT)
                     +5V ──►|── D1 ── Pico VSYS          └─ U3 (LM1117-3.3) ─► +3V3 rail
                                                                               ├─ CC1101, SX1276, nRF24,
                                                                               │  PN532, microSD, IR-RX
                                                                               ├─ all pull-ups
                                                                               └─ EXT2 pin 1 (3V3 OUT)
```
(`►|` = diode; the bar/cathode is on the right.)

### What feeds what

- **One 5 V source powers everything.** The three inputs are OR'd onto a single **+5V rail**:
  - **ESP USB** → the DevKit's `5V` pin, tied **directly** to +5V (no carrier diode).
  - **Pico USB** → the Pico's **VBUS** pin → **D2** → +5V.
  - **J1 external 5 V** (bench supply / powerbank) → **D3** → +5V.
- From +5V, **D1** feeds the Pico's **VSYS** so the Pico also runs when *its own* USB isn't the source
  (e.g. you only plugged the ESP). The series diodes make this safe in every combination — a reverse-biased
  diode blocks current from flowing back into an unpowered source (e.g. +5V can't back-drive the Pico's USB
  connector through D2).
- **VBUS** = the raw 5 V off the Pico's USB connector (a *source* here). **VSYS** = the Pico's system-power input
  (1.8–5.5 V) that its on-board buck-boost turns into the Pico's own 3.3 V (a *sink* here, fed via D1).

### Where the 3.3 V comes from — it is generated on-board, you never inject it

There are **three independent 3.3 V domains**, all sharing GND:

1. **ESP internal 3V3** — the DevKit's own regulator, from its 5V pin. Powers the ESP chip. Its `3V3` **pin is left
   unconnected** on the carrier (see U3 note).
2. **Pico internal 3V3** — the Pico's buck-boost, from VSYS. Powers the RP2040.
3. **Carrier +3V3** — **U3 (LM1117-3.3)** from the +5V rail. Powers **all the external radio/sensor modules**
   (CC1101, SX1276, nRF24, PN532, microSD, IR-RX) and every pull-up, plus the EXT2 3V3-OUT pin.

So to answer directly: **yes, you don't feed 3.3 V in — it is produced internally by U3.** You only supply 5 V,
and the simplest way is a single USB cable into *either* board. J1 is optional.

### Where you can and cannot connect

| Pin / net | Direction | Notes |
|---|---|---|
| ESP USB-C / Pico USB | **5 V IN** | any one is enough to run the whole box |
| `J1-1` (via D3) | **5 V IN** (optional) | bench supply / powerbank; **do not combine with the ESP USB** until the DevKit's internal VBUS→5V isolation is confirmed — the ESP 5V pin has no carrier diode, so both would sit on +5V and could back-drive the ESP's USB host. Pico USB + ESP USB together is fine (D2 isolates the Pico). |
| `J1-3` (+3V3) | **test point**, or **3V3 IN** only if U3 is omitted | J1 is the `PWR_IN` header, and `J1-3` is a bare tap on the U3-driven +3V3 rail (electrically `passive` in KiCad). With **U3 fitted** it is just a 3.3 V test point — do **not** drive it (injecting 3.3 V fights U3's output; ERC won't catch it). With **U3 omitted** it is the input for an external 3.3 V buck. It is **not** a general supply output — use EXT2 pin 1 for that. |
| EXT2 pin 1 (`J10-1`) | **3V3 OUT** | the real 3.3 V supply out for external bus devices (from the U3 rail). |
| EXT2 pin 2 (`J10-2`) | **5V OUT** (via F1) | supply out for a target; current-limited by the 0.5 A polyfuse. Never feed in. |

### Parts

| Ref | Value | Function & rationale |
|---|---|---|
| **D1, D2, D3** | 1N5819 (Schottky) | Diode-OR + Pico-VSYS feed. Schottky for low V_f (~0.3–0.4 V @ ~0.5 A) → LDO input ≈ 4.6 V, still above the LM1117 dropout at 3.3 V. |
| **U3** | LM1117T-3.3 | Fixed 3.3 V LDO (≤800 mA), the carrier's dedicated low-noise rail. **Critical:** the DevKit's 3V3 pin is left floating — tying two regulator outputs together lets them fight (one sources, the other sinks). This was the Rev 1.0 power bug. |
| **F1** | Bourns MF-RHT050 (PPTC) | Resettable fuse on the 5 V exposed at EXT2 pin 2. I_hold 0.5 A, I_trip ~1 A; self-resets after a short clears. |
| **C7** | 10 µF | LDO input bulk / smoothing. |
| **C8** | 22 µF | LDO output cap — the LM1117 loop **requires** an output cap for stability; also buffers the step load when a radio keys TX. |
| **C9** | 100 nF | HF bypass at the LDO output; handles the fast transient the electrolytic's ESR/ESL can't. |

---

## 3. Protection & bias networks

| Ref | Value | Net / pin | Function & rationale |
|---|---|---|---|
| **R1–R5** | 10 kΩ | CC_CSN, LORA_CS, SD_CS, NRF_CSN, PICO_CS_EXT → 3V3 | Pull the shared-SPI chip-selects high (deasserted) during POR/reset when the MCU GPIOs are high-Z. Without them a CSN can float low → multiple slaves drive MISO → bus contention/corruption at boot. 10 k = weak, low leakage, fast enough since CS doesn't toggle at bus speed. |
| **R6 / R7** | 1 kΩ / 2 kΩ | RDM6300 TX (5 V) → ESP IO4 | Resistive divider, 5 V·2k/(1k+2k) = **3.33 V**, within the ESP32 abs-max (3.6 V). Source impedance ≈ 667 Ω keeps the 9600-baud edges clean against pin capacitance. |
| **R8 / R9 / Q1** | 1 kΩ / 100 Ω / BC547 | IO3 → base; +5V → R9 → LED → collector | NPN common-emitter driver for the IR TX LED. I_B ≈ (3.3−0.7)/1k ≈ 2.6 mA → with hFE≈200 the transistor saturates well beyond the LED current. R9 sets I_LED ≈ (5−1.3−0.2)/100 ≈ **35 mA**. A bare GPIO can't drive a useful-range emitter; the switch also keeps the 38 kHz carrier square. BC547 I_C(max) 100 mA leaves margin (drop R9 to 47 Ω for ~70 mA if you need more range). |
| **R10** | 4.7 kΩ | PICO_1W → 3V3 | 1-Wire idle-high pull-up (short bus / DS1990A iButton, DS18B20). |
| **R11 / R12** | 4.7 kΩ | PICO_SDA / PICO_SCL → 3V3 | I²C is open-drain; 4.7 k is the standard value for 100–400 kHz at moderate bus capacitance (EXT2). |
| **R13 / R14** | 4.7 kΩ | ESP_SDA / ESP_SCL → 3V3 | Same for the ESP↔PN532 I²C. **Optional** — most PN532 breakouts already carry pull-ups; populate only if yours doesn't (parallel pull-ups lower R_eff and can overload the bus). |
| **R15–R22** | 8× 1 kΩ | GP2…GP9 (EXT1 CH0–CH7) | In-line series protection on the logic-analyzer inputs: limits current into the RP2040 input clamp diodes if a probe touches an out-of-range node. Small enough not to distort edges at the capture rates used. **Not** a level translator — 5 V logic still needs an external divider/shifter. |

---

## 4. Local decoupling at the radio headers

Each radio draws a current step when keying TX (nRF24 PA burst, CC1101/SX1276 TX). The LDO plus trace inductance
can't service that fast enough, so each module gets a bulk + HF pair right at its header.

| Ref | Values | At | Rationale |
|---|---|---|---|
| **C1 + C4** | 100 nF + 10 µF | CC1101 (J2) | 10 µF supplies the TX transient; 100 nF handles the HF component. |
| **C2 + C5** | 100 nF + 10 µF | SX1276 LoRa (J3) | Same. |
| **C3 + C6** | 100 nF + 10 µF | nRF24L01+ (J8) | The nRF24L01+ is notorious for TX brownout/instability without a local bulk cap — mandatory here. |

---

## 5. Buttons

| Ref | Net | Function |
|---|---|---|
| **SW1** | ESP_BTN → IO9 (strapping/BOOT) | Parallel to the DevKit BOOT button: fires flash slots; 3 s hold toggles Collector Mode. IO9 is a strapping pin, so holding it across reset = download mode. |
| **SW2** | PICO_BTN → GP22 | General Pico button. |
| **J11** | ESP_BTN / PICO_BTN | Off-board panel buttons in parallel with SW1/SW2. |

---

## 6. Module headers (the deck's "breadboard")

Breakouts connect here via F–F Dupont. Each header is silk-labelled for one module; pin order matches the common
breakout pinouts.

| Ref | Module | Interface | Use |
|---|---|---|---|
| **J2** | CC1101 | SPI + GDO0 | Sub-GHz OOK/2-FSK RX/TX (433/868 MHz). |
| **J3** | SX1276 LoRa | SPI + DIO0 | 868 MHz LoRa / Meshtastic. |
| **J4** | microSD | SPI (shared) | Collector Mode storage. Use a 3.3 V module **without** a level shifter — 74LVC125-type boards don't release MISO and break the shared SPI bus. |
| **J5** | PN532 | I²C (0x24) | 13.56 MHz NFC/MIFARE. Set the DIP switches to I²C. |
| **J6** | RDM6300 | UART (5 V → divider) | 125 kHz EM4100 read. VCC = 5 V, TX via R6/R7. |
| **J7** | IR | GPIO | TSOP4838/VS1838B receiver + 940 nm TX LED (via Q1). |
| **J8** | nRF24L01+ | SPI + CE/CSN | 2.4 GHz ESB (plugs into the 2×4 socket directly). |

---

## 7. External (Flipper-style) ports & spare

| Ref | Type | Function |
|---|---|---|
| **J9 — EXT1** | 1×10 right-angle socket, north edge | 8-ch logic analyzer / Wiegand probe (GP2–GP9 via R15–R22). |
| **J10 — EXT2** | 1×12 right-angle socket, north edge | Bus breakout: 3V3, 5V(F1), GND, I²C (GP26/27), UART (GP0/1), SPI (GP18/19/16) + CS (GP20), 1-Wire (GP14). |
| **J1** | 1×4 header | External 5 V in (via D3) / 3V3 test point. |
| **J12** | 1×5 header | Spare ESP GPIOs: IO0, IO5 (strapping/MTDI), IO22. |

---

## 8. Radio split: ESP vs. Pico

- **ESP (U1):** CC1101, SX1276, PN532, RDM6300, IR, microSD; plus native Wi-Fi/BLE/802.15.4.
- **Pico (U2):** 8-ch logic analyzer, I²C/SPI/UART/1-Wire bus master, USB-HID, nRF24L01+.

They share the EXT headers and the power rails but otherwise run independently — two MCUs because the workloads
(RF register-level control vs. tight-timing bit capture + USB-HID) don't share well on one core.

---

### See also
- [Shopping / assembly checklist](CYBERBOX-SHOPPING-CHECKLIST.md)
- [Pinout & schematic details](CYBERBOX-BOM-AND-SCHEMATIC.md)
- [Order & verify the PCB](cyberbox-pcb/README.md)
