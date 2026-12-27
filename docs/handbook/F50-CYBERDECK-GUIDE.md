# DoubleAgent Cyberdeck (`F-50`) — Operator Guide

This guide walks through every workflow in **Cyberdeck — Signal & Hardware Ops** from flashing your first microcontroller to analyzing RF spectra, trimming & replaying signals, dumping RFID/NFC tags, and running wireless posture audits.

---

## 1. Opening Cyberdeck & Connecting Hardware

1. Open **Recon & Exploit ▾ → Cyberdeck // Signal & Hardware Ops** (or `Ctrl+K` → `cyberdeck`).
2. **First-time Firmware Flash (1-Click):**
   - Click **`FLASH`** in the top-right Cyberdeck header.
   - Select your detected target (**RP2040 UF2 Drive `RPI-RP2`** after holding `BOOTSEL` while plugging in the Pico, or a **Serial Port** for ESP32 / ESP32-C6 / ESP8266).
   - Pick the matching prebuilt firmware image (`da-deck-esp32.bin`, `da-deck-esp32c6.bin`, `da-deck-esp8266.bin`, or `da-deck-pico.uf2`) from the discovered list (or click **BROWSE** for a custom binary) and click **FLASH FIRMWARE**.
3. **Connect (Real Hardware or Offline Simulator):**
   - **Real hardware:** Select your serial port and click **`CONNECT`**. DoubleAgent runs the `DA-BRIDGE v1` handshake and reads active modules, pins, and flash slots. Only actively connected serial/COM ports (and mounted RP2040 UF2 drives in the Flash modal) are listed; raw-USB logic analyzers that do not expose a serial port (e.g., Saleae / Cypress FX2 clones) are not scanned here and can be imported as Digital CSV via **`IMPORT CSV / .SUB`**.
   - **Offline Simulator:** Select `SIM: ESP32`, `SIM: ESP32C6`, `SIM: ESP8266`, or `SIM: PICO` and click **`SIMULATE`**. While in simulator mode, you can switch boards directly from the header dropdown (e.g., switch to `SIM: ESP32C6` to test Zigbee or `SIM: PICO` to test Logic/HID) without disconnecting.

---

## 2. Understanding the 3-Column HUD & New/Load Flow

- **Left Column — Available Quickhacks:**
  - Contains built-in module starters plus your Vault-saved custom quickhacks.
  - Status LEDs reflect the currently connected board: `READY` (green), `NEEDS <MODULE>` (amber — e.g., `NEEDS ZIGBEE` on non-C6 boards), `OFFLINE` (grey), or `ON DECK S1` (loaded on flash slot).
  - Click **`+ NEW`** in the panel header to create a custom **RX** or **TX** quickhack manually.
  - Clicking any quickhack automatically switches the center viewport to the matching tab and shows **`LOADED: <Name> [TX/RX]`** in the mode strip.
- **Center Column — 5-Tab Hardware Workbench:**
  - Shows a clear mode strip right under the tabs: **`LOADED: ...`** (viewing a saved quickhack) vs. **`LIVE DRAFT (UNSAVED)`** (capturing/editing fresh data). Click **`NEW DRAFT`** anytime to start clean.
  - Tabs are ordered from discovery to protocol tools: **`RF SPECTRUM / SDR`** → **`IR / SUB-GHZ`** → **`LOGIC & BUS`** → **`RFID / NFC`** → **`WIRELESS / BLE`**.
- **Right Column — Inspector (`BRIEFING` | `CODE` | `PINS`):**
  - **`BRIEFING`:** Specs, *How It Works*, and *Setup & Wiring* notes for the active quickhack.
  - **`CODE`:** Deterministic (zero-AI) **DA-BRIDGE JSON**, **Arduino `.ino`** (populated with your active board pins), **Flipper `.ir`/`.sub`**, and **Raw µs** export.
  - **`PINS`:** Runtime GPIO configurator with live board-constraint validation. Clicking **`APPLY TO DECK`** sends `config.set` over serial, saves pins to board flash, and re-initializes the hardware **immediately without reflashing** (confirmed inline right beneath the button).

---

## 3. Workflows by Tab

### Tab 1 — `RF SPECTRUM / SDR` (Discover Unknown Frequencies)
1. Use this tab first when you do **not** know the exact frequency of a Sub-GHz device.
2. **Range Sweep (for wider bands):** Enter `Sweep Start` and `Stop MHz` (e.g., `430` to `440 MHz`) and click **`RUN RANGE SWEEP`**. Because an RTL-SDR sees ~2.048 MHz at once, DoubleAgent steps across the range and lists the strongest detected carriers as clickable **`TOP CARRIERS`** pills.
3. **Live Spectrum & OOK Pulse Extraction:** Pick `RTL-SDR (USB)`, `rtl_tcp (Network)`, or `SIM`, click **`START SPECTRUM`**, click any spike on the canvas (or **`LOCK PEAK`**), and click **`EXTRACT OOK PULSES`**. Extracted microsecond timings automatically open in the **`IR / SUB-GHZ`** tab ready for trimming, decoding, and CC1101 replay.
4. **`RTL_433 DECODE`:** Launches `rtl_433 -F json` (when installed locally or on a Remote Daemon Linux host) for automatic weather/sensor protocol decoding.

### Tab 2 — `IR / SUB-GHZ` (Capture, Decode, Trim, Replay & Flash Slots)
1. **Capture & Auto-Decode:** Select `CC1101: OOK / ASK` or `CC1101: 2-FSK` (for Sub-GHz), click **`ARM CAPTURE`**, and press the button on your remote. DoubleAgent automatically decodes **NEC / NEC_EXT / Samsung 32-bit / Sony SIRC / RC5** (IR) and **EV1527 / PT2262** (Sub-GHz OOK) in pure Go — unknown protocols stay intact as exact raw microsecond timings.
2. **Trim / Crop Noise:** Use the **`TRIM PULSES`** bar (`Start` / `End` pulse indices + **`CROP RANGE`**, or **`AUTO-TRIM NOISE`**) to strip idle noise gaps and isolate a single clean burst before replaying or saving.
3. **Compare (`Pulse Diff`) & Import `.sub`:** Select a second capture in **Compare with capture...** to overlay timing deltas, or click **`IMPORT .SUB`** to paste Flipper Zero SubGhz RAW files.
4. **Onboard Flash Slots (Standalone Mode without PC):**
   - Pick `Slot #1..#8` and a trigger mode, then click **`LOAD`** (writes immediately to ESP LittleFS — no reflash required):
     - **`Button`:** Standalone physical `BOOT` button on the ESP — **single-click** fires the active slot, **double-click** cycles through occupied slots 1–8.
     - **`On Boot`:** Executes automatically once at power-on (`setup()`), in slot order 1..8.
     - **`Interval (Timer)`:** Repeats automatically every `N` seconds while powered.
     - **`Manual Only`:** Only fires when triggered from DoubleAgent's Play button (`▶`).
   - Use each slot's **`▶`** button to fire immediately (with status confirmation) or **`🗑`** to clear the slot.

### Stage `1 · DISCOVER` — `BLIND PIN PROBE` & `BUS TOOLS` (Logic Analyzer, Auto-Fingerprinting & Channel-to-TX Extract)
1. Choose channels (`8 CH GP2..GP9` or `16 CH`), sample rate (`100 kHz` – `10 MHz`), and edge trigger, then click **`CAPTURE LOGIC`**.
2. **Auto Channel Fingerprinting:** Immediately after capture, DoubleAgent inspects every channel and flags active vs. idle pins (`UART_CANDIDATE` with estimated baud, `CARRIER_38KHZ` for direct wired IR LED tapping, `CLOCK_OR_PWM`, `IR_OR_OOK_BURST`). Click **`SOLO`** to zoom a single channel to full canvas height or **`HIDE`/`SHOW`** to declutter noisy lines.
3. **Interactive Drag-Select (`T1..T2`), Logic Crop & Wired Channel → TX Extraction:** Switch the canvas toolbar between **`Select`** (drag directly to shade a `T1..T2` window) and **`Pan`**. Click **`CROP LOGIC`** to trim all channels to the selected span, or pick a channel + target (`IR (38 kHz)` / `Sub-GHz (OOK)`), optionally tick **`Demod 38 kHz IR LED`** (strips 38 kHz carrier gaps when probing an IR LED anode directly), and click **`EXTRACT CH → TX SIGNAL`** to jump straight into **`2 · ANALYZE`** with an auto-decoded, replay-ready signal.
4. **Protocol Decoders & `BUS TOOLS`:** In **`BLIND PROBE`**, overlay pure-Go **UART**, **I2C**, or **SPI** protocol decoders (with a copyable **`DECODED FRAMES`** table). Switch to **`BUS TOOLS`** for active hardware bus consoles: **`SCAN I2C`** (click any detected chip pill to auto-fill **I2C Register Read/Write** `I2C XFER`), **`SPI XFER`** (`JEDEC ID (9F)`, `STATUS (05)`, `READ 0x0000 (03)` presets), **`UART XFER`** (raw text/hex TX/RX), and **`GPIO CONTROL`**.

### Stage `3 · FORGE` — Signal Forge, Multi-Carrier Message Encoder, MIFARE BCC & USB-HID DuckyScript
1. **Protocol Builder:** Synthesize clean, replay-ready frames from scratch for **IR NEC**, **Samsung 32-bit**, **Sony SIRC 12-bit**, **Philips RC5**, or **Sub-GHz EV1527 / PT2262** (custom MHz & `Te`), preview the waveform live, replay immediately, inspect in `2 · ANALYZE`, or save directly to your Quickhack Vault.
2. **Multi-Carrier Message Encoder:** Enter arbitrary UTF-8 text or hex bytes and encode them deterministically into **Sub-GHz OOK PWM pulses**, **IR 38 kHz NEC byte streams**, **UART 8N1**, **SPI Hex**, or **NFC Forum Type 2 NDEF TLV** (ready for PN532 NTAG writes).
3. **MIFARE Block 0 (BCC) Builder:** Enter any 4-byte UID + SAK/ATQA to automatically compute the XOR Block Check Character (`BCC = UID0 ^ UID1 ^ UID2 ^ UID3`) and copy a validated 16-byte Block 0 string into the RFID/NFC Magic Card writer.
4. **USB-HID DuckyScript (RP2040):** Dedicated full-width DuckyScript authoring tab with quick-insert command buttons (`STRING`, `ENTER`, `DELAY 500`, `GUI r`, `CTRL c`, `ALT F4`, `TAB`), live armed test (`RUN HID MACRO`), and **`LOAD TO PICO FLASH SLOT`** to persist standalone payloads into RP2040 LittleFS (`Button`, `On Boot`, or `Interval`).

### Tab 4 — `RFID / NFC` (125 kHz LF, 13.56 MHz NTAG/NDEF & MIFARE Classic)
1. **125 kHz LF-RFID:** Read EM4100 badges with RDM6300 (strict XOR checksum check) or write 5-byte IDs to writable **T5577** blank tags (requires a 125 kHz R/W module and explicit confirmation).
2. **13.56 MHz HF-NFC (PN532):** Read UID/ATQA/SAK, decode or write **NDEF** (URI/Text/Raw) records on NTAG21x tags, and back up to Vault or Evidence.
3. **MIFARE Classic 1K/4K & Magic Cards (PN532):**
   - Optionally enter extra 6-byte hex keys and click **`DUMP MIFARE 1K/4K`** to probe sectors with public factory keys (`FFFFFFFFFFFF`, `A0A1A2A3A4A5`, `D3F7D3F7D3F7`, etc.), inspect unlocked blocks, and export to Vault / Evidence.
   - To clone Block 0 onto a writable **Gen2 CUID** or **Gen1A** Magic Card, enter/load the 16-byte Block 0 hex, confirm the checkbox, and click **`WRITE MAGIC CARD BLOCK 0`**. DoubleAgent strictly verifies the 4-byte UID XOR BCC checksum before transmitting to prevent bricking magic cards.

### Tab 5 — `WIRELESS / BLE` (Wi-Fi Posture Audit, BLE GATT & 802.15.4)
1. **Wi-Fi Security Posture Audit (Read-Only):** Run 2.4 GHz surveys via ESP32/ESP32-C6 or full **2.4 + 5 GHz** surveys via a local or **`F-49` Remote Daemon** Linux wireless adapter (e.g., ALFA AWUS036ACHM). Grades WPA3-SAE, WPA2, WEP/Open, **802.11w PMF**, and WPS risk levels with 1-click Markdown Evidence export.
2. **Active Wi-Fi Deauthentication (Authorized Engagements Only):** In the **`ACTIVE WI-FI DEAUTHENTICATION`** card, pick a surveyed AP from the dropdown (or type a BSSID), optionally set a specific client MAC (leave blank to deauthenticate **all** clients, Pwnagotchi-style), set the 2.4 GHz channel (`1..14`) and frame count, tick **`I am authorized to deauthenticate clients of this AP`**, then click **`RUN DEAUTH`**. Requires a connected ESP32/ESP32-C6/ESP8266 board in range of the target; it works over `F-49` against a remote deck too. **Note:** deauth has no effect on APs that enforce **802.11w PMF** — the audit above marks which ones do. Click **`SAVE AS QUICKHACK`** to store the deauth command in your Quickhack library.
3. **BLE GATT Explorer:** Scan nearby BLE peripherals, enumerate GATT services/characteristics, write confirmed hex payloads, or click **`SAVE AS QUICKHACK`** to store a BLE GATT write command in your left Quickhack library.
4. **IEEE 802.15.4 / Zigbee / Thread (ESP32-C6):** Connect a physical **ESP32-C6** (or switch the simulator dropdown to `SIM: ESP32C6`) and click **`SCAN CHANNELS 11..26`** to visualize channel energy and detected PAN beacons.

---

## Signal Reverse-Engineering Workflow (`2 · ANALYZE`)

Unknown RF (Sub-GHz OOK/FSK), IR, and wired digital pulse trains can be analyzed end-to-end without manual timing math:

1. **Import or Load a Demo:**
   - Click **`IMPORT CSV / .SUB`** in `1 · DISCOVER`, `2 · ANALYZE`, or `3 · FORGE` to pick or paste **Saleae Logic 1/2 Digital CSV** (`Time [s],Channel 0[,...]`), **PulseView/sigrok CSV**, **Flipper Zero `.sub`**, or raw signed microsecond timings (`+400 -1200 ...`). Multi-channel CSVs auto-select the active channel, multi-button recordings (> 180 ms between bursts) are automatically split when **`Auto-split bursts`** is checked, and **`Auto-detect polarity & IR carrier`** automatically inverts Active-Low captures (e.g., TSOP4838/VS1838B or direct IR LED taps) and envelope-demodulates raw 30–60 kHz IR carriers (36/38/40/56 kHz) before decoding.
   - To try the entire workflow immediately without hardware, pick one of the built-in presets in `2 · ANALYZE` (`Demo: 433 MHz 4-Button OOK`, `Demo: 38 kHz NEC IR 3-Key`, `Demo: 433 MHz Manchester Sensor`, or `Demo: Raw 38 kHz IR LED Tap (Active-Low)`) and click **`LOAD DEMO`** — or upload the matching `.csv` files from `docs/samples/`.
2. **Frame Structure, Preamble & Auto-Isolate:**
   - The **`FRAME STRUCTURE & PREAMBLE`** card automatically estimates the elementary unit time **`Te`**, identifies leading preambles/AGC headers and inter-frame sync gaps, deduplicates repeating frames (`xN`), and flags repeat stubs (such as NEC `9000/-2250/+562`).
   - Click **`AUTO-ISOLATE FRAME`** to crop down to 1 clean replayable frame, or **`EXTRACT ALL UNIQUE`** to split multi-frame captures into separate signals.
3. **Automatic Decoding (`DECODED DATA`):**
   - Known protocols (`NEC`, `NEC_EXT`, `SAMSUNG32`, `SONY_SIRC12`, `RC5`, `EV1527`, `CAME12`, `CAME24`, `NICE_FLO12`, `NICE_FLO24`, `KEELOQ`) decode directly into `ADDRESS` and `COMMAND / KEY` (and can also be synthesized in `3 · FORGE → PROTOCOL BUILDER`).
   - Unknown raw signals automatically classify into **OOK PWM** (`1T/3T`, `3T/1T`), **Manchester / Biphase** (`1T`/`2T` IEEE 802.3), **Pulse-Distance**, or **Pulse-Width** with live **`LSB-first`** and **`Invert (0/1)`** toggles and one-click `COPY HEX` / `COPY ASCII`.
4. **Bit-Level Diff & Multi-Signal Bit Matrix:**
   - Pick a second capture in **`Compare Diff`** to see side-by-side color-coded bit strips (`A` vs `B`), **XOR hex**, and grouped **STATIC** (Device ID / Header) vs **CHANGED** (Button / Counter / Checksum) bit ranges.
   - Whenever 2 or more captures in Recent Signals share the same bit width, the **`MULTI-SIGNAL BIT MATRIX`** aligns all of them automatically so fixed ID columns stay muted while changing button/sensor columns light up.
5. **Replay & Forge:**
   - Click **`TX VIA CC1101 (...)`** or **`TX VIA IR_TX (...)`** to transmit the isolated frame directly, **`SAVE AS QUICKHACK`** to store it in your Vault, or move to **`3 · FORGE`** to synthesize additional button codes and load standalone RP2040/ESP Flash Slots.

---

## Extended IoT, Access Control & Passive LAN Discovery

- **Wiegand 26 / 34 / 37-Bit (`1 · DISCOVER → BLIND PROBE` & `3 · FORGE → WIEGAND 26 / 34`):**
  - Tap active-low `D0` and `D1` reader lines (use a 3.3V divider if the reader is 5V!), select **`Decode: Wiegand (D0/D1)`** in `BLIND PROBE`, and extract Facility Code, Card Number, and Even/Odd parity automatically.
  - Use **`3 · FORGE → WIEGAND 26 / 34`** to compute parity-valid credentials and transmit over `wiegand_d0` / `wiegand_d1` GPIOs (`wiegand.tx`).
- **Rolling-Code & KeeLoq 66-Bit Detection (`2 · ANALYZE`):**
  - Captures of 66-bit KeeLoq (HCS200/HCS301) frames auto-decode into **28-bit Serial**, **4-bit Button**, and **32-bit Encrypted Hopping Code**.
  - Whenever 2+ equal-width captures appear in the **`MULTI-SIGNAL BIT MATRIX`**, DoubleAgent automatically classifies **FIXED CODE** (replayable) vs. **FIXED DEVICE ID + DYNAMIC KEY** vs. **ROLLING CODE DETECTED** (high-entropy avalanche hopping). Try it with **`Demo: KeeLoq 66-bit Rolling Code (3 Presses)`**.
- **Passive LAN / IoT Discovery (`1 · DISCOVER → IOT RADAR`):**
  - Runs pure-Go multicast discovery (**ONVIF WS-Discovery** on UDP 3702, **mDNS** on UDP 5353, **SSDP/UPnP** on UDP 1900) on the local interface — or inside a target network when attached via **`F-49` Remote Daemon**.
  - Discovers IP cameras with ONVIF SOAP & inferred `rtsp://<ip>:554/stream1` endpoints, MQTT brokers, smart-home hubs, and exports findings straight to Evidence Vault.
- **Smart-Meters (wM-Bus 868 MHz), LoRa/LoRaWAN/Meshtastic & nRF24L01+ ShockBurst (`1 · DISCOVER → LORA / NRF24`):**
  - **Smart-Meter (wM-Bus 868):** Dissects EN 13757-4 Wireless M-Bus hex frames (Kamstrup, Techem, Diehl/Izar, Landis+Gyr), identifies Cleartext (Mode 0) vs. AES-128-CBC (Mode 5/7), and extracts plaintext Volume/Energy/Temperature records. Also adds an `868.95 MHz (wM-Bus)` quick preset in `SDR SPECTRUM`.
  - **LoRa / LoRaWAN / Meshtastic:** Dissects LoRaWAN 1.0/1.1 frames (Join-Request, DevAddr, FCnt, FPort, MIC) and Meshtastic headers (`SyncWord 0x2B`), calculates Semtech SF7–SF12 airtime, and supports live RX/TX on an attached SX1276/RFM95/SX1262 module (or offline Simulator).
  - **nRF24L01+ Enhanced ShockBurst (2.4 GHz):** Sweeps 126 channels (`2400–2525 MHz`), computes CRC-16-CCITT, flags Logitech/Microsoft 2.4 GHz HID frames, and supports ESB TX (with offline Simulator support).
- **Autonomous MicroSD Collector Mode (`1 · DISCOVER → SD COLLECTOR`):**
  - Turns an ESP32-C6 / ESP32 deck with a 3.3 V SPI MicroSD module into a PC-free field recorder (auto-starts on powerbank boot or 3 s `BOOT` hold, logs frequency-split Sub-GHz `.sub`, IR `.sub`, LoRa, RFID/NFC, and deduplicated passive Wi-Fi JSONL sessions under `/captures/session_NNN/`).
  - Configure `/collector.json`, toggle Collector Mode, browse sessions over USB (`DA-BRIDGE` or `SIM: ESP32C6`), and one-click **`IMPORT -> ANALYZE`** `.sub` files straight into `2 · ANALYZE`. See [F50-COLLECTOR-MODE.md](F50-COLLECTOR-MODE.md) for the complete field operator guide.
