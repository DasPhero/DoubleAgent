# DoubleAgent Cyberdeck (`F-50`) — Autonomous Collector Mode (Field Recorder) Guide

> [!NOTE]
> **Implementation Status: Implemented (`F-50`).**
> Autonomous MicroSD **Collector Mode** is built across ESP32 / ESP32-C6 firmware (`firmware/da-deck/src/mod_collector.h` + `da-deck-esp32.bin` / `da-deck-esp32c6.bin`), the Go `DA-BRIDGE` backend + Simulator (`backend/core/cyberdeck_collector.go`, `backend/cyberdeck/collector.go`, `app_cyberdeck.go` with automatic `F-49` Remote Daemon parity), and the **`1 · DISCOVER → SD COLLECTOR`** view (`CollectorView.tsx`). Default `sd_cs` is **`GPIO 23`** on ESP32-C6 (conflict-free alongside `nrf24_csn = 22`) which is also what the Cyberbox carrier (Rev 1.1) wires; it stays runtime-remappable via `PINS`.

---

## 1. Concept: One Firmware, Two Modes

**Collector Mode** turns the ESP32-C6 inside the DoubleAgent Cyberbox into a **portable, PC-free passive signal recorder**. Instead of maintaining two separate firmwares, the single `da-deck` firmware runs in two cleanly separated operating modes:

| Operating Mode | Trigger / Entry Condition | Active Behavior |
|---|---|---|
| **`BRIDGE` (Live USB Mode)** | Connected to a PC via USB-C (host sends `caps` over serial within 3 s of boot) | Standard `DA-BRIDGE v1` NDJSON command loop controlled by DoubleAgent (`1 · DISCOVER`, `2 · ANALYZE`, `3 · FORGE`). Also exposes `sd.*` and `collector.*` commands to configure and download SD captures. |
| **`COLLECTOR` (Autonomous Field Mode)** | Powered by a 5 V USB powerbank (no serial host handshake within 3 s after boot), **or** a 3 s long-press of the deck button, **or** the `collector.start` command | Mounts the FAT32 MicroSD card, creates a new `/captures/session_NNN/` folder, and continuously logs Sub-GHz bursts, IR frames, LoRa packets, 13.56 MHz NFC tags, and a passive 2.4 GHz Wi-Fi survey into clean, pre-split files for later offline analysis in DoubleAgent. |

**Why single-firmware dual-mode matters:**
- No reflashing between desk lab use and field collection.
- Pinouts configured in DoubleAgent (`config.set` → ESP32 NVS) are reused identically in Collector Mode.
- Any `.sub` file written to the MicroSD card can already be opened directly in DoubleAgent `2 · ANALYZE → IMPORT CSV / .SUB` (or synced over USB once `sd.*` commands are implemented).

---

## 2. Hardware Prerequisites (ESP32-C6 Cyberbox)

Collector Mode runs on **Board A (ESP32-C6)** because it hosts all RF/wireless/IR/RFID receivers and shares its hardware SPI bus with the MicroSD breakout.

### Required Wiring (from [CYBERBOX-BOM-AND-SCHEMATIC.md](../hardware/CYBERBOX-BOM-AND-SCHEMATIC.md))

| Component | Pin | ESP32-C6 GPIO | Notes |
|---|---|---|---|
| **Shared SPI Bus** | `SCK / MOSI / MISO` | `GPIO 21 / 19 / 20` | Shared by CC1101, LoRa SX1276, and MicroSD |
| **MicroSD Module (3.3 V)** | `CS` | **`GPIO 23`** (`sd_cs`) | **Mandatory `10 kΩ` pull-up resistor to `3.3 V`** so SD does not fight CC1101/LoRa on boot. Use a 3.3 V module **without** level shifter (74LVC125 boards do not release MISO) |
| **CC1101 (Sub-GHz)** | `CSN` / `GDO0` | `GPIO 18 / 10` | `10 kΩ` pull-up on `CSN` |
| **LoRa SX1276** | `NSS` / `RST` / `DIO0` | `GPIO 11 / 15 / 1` | `10 kΩ` pull-up on `NSS`; GPIO 14 is not broken out on the DevKitC-1 (set `lora_rst = 15`) |
| **IR Receiver (TSOP/VS1838B)** | `OUT` | `GPIO 2` | Always-on interrupt-driven capture |
| **PN532 (NFC 13.56 MHz)** | `SDA / SCL` | `GPIO 6 / 7` | I2C (`0x24`), polled every `500 ms`. `i2c_sda`/`i2c_scl` are persisted in NVS like every other pin |
| **RDM6300 (RFID 125 kHz)** | `TX` | `GPIO 4` | **Via `1 kΩ / 2 kΩ` divider (5 V → 3.3 V)** |
| **Mode / Slot Button** | `BTN` | `GPIO 9` | Internal pull-up; short-press = marker/slot, 3 s hold = toggle Collector Mode |
| **Status LED (Onboard RGB/LED)** | `LED` | Board LED (`GPIO 8` on DevKitC-1) | Visual feedback for SD mount, active capture, and low-space/error states |

> [!WARNING]
> **SPI Bus Contention Rule (Critical):** Never assert more than one `CS` pin (`GPIO 18`, `GPIO 11`, `GPIO 23`) LOW at the same time. Every peripheral `CS` must have a physical `10 kΩ` pull-up to `3.3 V`, and the firmware must initialize all three `CS` lines `HIGH` in `setup()` **before** calling `SPI.begin()` or `SD.begin()`. During active `GDO0` microsecond edge interrupts, buffer pulses in RAM (`int32_t ring[2048]`) first — **never call `SD.open()` or `file.write()` inside an ISR**, and always flush to SD only *after* a burst ends and CC1101 is put back in IDLE.

### MicroSD Card Preparation
- Format as **FAT32** (up to 32 GB recommended; 8–16 GB industrial/endurance card is ideal).
- Optional root configuration file `/collector.json` (auto-created with safe defaults if missing, or pushed from DoubleAgent via `collector.config.set`).

---

## 3. MicroSD Directory & File Layout

Every Collector Mode boot or start creates a monotonically numbered session directory (`session_001`, `session_002`, ...) so captures never overwrite each other and never lump unrelated signals into one monolithic file.

```text
/
├── collector.json                        # Collector profile (frequencies, squelch, enabled modules)
└── captures/
    └── session_001/
        ├── manifest.json                 # Session metadata, boot counter, active pins, stats
        ├── subghz/
        │   ├── 433.92/
        │   │   ├── 0001_OOK_433920000_r-62.sub   # Individual Flipper-compatible RAW .sub burst
        │   │   └── 0002_OOK_433920000_r-58.sub
        │   └── 868.35/
        │       └── 0003_OOK_868350000_r-67.sub
        ├── ir/
        │   ├── 0001_IR_38k.sub           # Individual IR burst (38 kHz demodulated microsecond pulses)
        │   └── 0002_IR_38k.sub
        ├── lora/
        │   └── packets.jsonl             # One JSON object per LoRa frame (freq, sf, bw, rssi, snr, hex)
        ├── rfid/
        │   └── tags.jsonl                # Deduplicated 13.56 MHz PN532 NFC UIDs + ATQA/SAK
        └── wireless/
            └── wifi_aps.jsonl            # Deduplicated 2.4 GHz BSSID/SSID/Ch/RSSI sightings
```

### Example Sub-GHz `.sub` File (Directly Compatible with DoubleAgent `2 · ANALYZE`)
```text
Filetype: Flipper SubGhz RAW File
Version: 1
Frequency: 433920000
Preset: FuriHalSubGhzPresetOok650Async
Protocol: RAW
# DA-Collector: session=001 seq=0001 uptime_ms=48210 rssi_dbm=-62 edges=132
RAW_Data: 420 -1260 1260 -420 420 -1260 420 -1260 1260 -420 ...
```

### Example `collector.json` Configuration

The on-disk file is a **flat JSON object** (same keys as the `collector.config.set` wire format). Only the keys below are read; anything else is ignored. If the file is missing, the firmware writes one with these defaults on first start.

```json
{
  "autoStartNoUsbMs": 3000,
  "subGhzEnabled": true,
  "subGhzFreqsMHz": [433.92, 868.35],
  "subGhzDwellMs": 400,
  "subGhzRssiSquelch": -75,
  "subGhzMinEdges": 20,
  "subGhzSilenceMs": 250,
  "subGhzModulation": "OOK",
  "irEnabled": true,
  "loRaEnabled": false,
  "loRaFreqMHz": 868.1,
  "loRaSF": 7,
  "rfidNfcEnabled": true,
  "wifiIntervalSec": 15
}
```

> To collect **only Sub-GHz**, set `irEnabled`, `loRaEnabled`, `rfidNfcEnabled` to `false` and `wifiIntervalSec` to `0`.

---

## 4. Signal Separation, Filtering & Deduplication Rules

Raw receivers pick up constant background noise. Without gating, an autonomous logger fills the SD card with megabytes of useless static within minutes. Collector Mode enforces five strict rules:

1. **RSSI Squelch Gate (Sub-GHz CC1101):**
   - Only arm edge capture when CC1101 RSSI exceeds `rssi_squelch_dbm` (default **`-75 dBm`**, configurable down to `-85 dBm` for weak sensors or up to `-60 dBm` in noisy cities).
   - While RSSI stays below threshold, GDO0 edges are ignored completely.
2. **Minimum Pulse-Count Filter:**
   - Discard micro-glitches with fewer than `min_edges` transitions (`20` for Sub-GHz, `16` for IR) or impossible pulse widths (`< 30 µs` or `> 50,000 µs` inside a frame).
3. **Silence-Gap Burst Splitting (1 Button Press = 1 File):**
   - Once edges start arriving, the firmware records microsecond deltas into RAM.
   - If the signal stays quiet for `silence_cutoff_ms` (`250 ms` for Sub-GHz, `120 ms` for IR) — or the RAM buffer hits `max_edges` (`2048`) — the burst is finalized, written atomically to a numbered `.sub` file (`0001_...sub`), and the buffer resets for the next press.
4. **Multi-Frequency Hopping with Dwell Extension:**
   - When multiple frequencies are configured (e.g., `433.92 MHz` + `868.35 MHz`), CC1101 dwells on each frequency for `dwell_ms` (`400 ms`).
   - **Smart Dwell Hold:** If RSSI rises above squelch during a dwell slot, hopping pauses automatically until the burst finishes (`silence_cutoff_ms`), so a transmission is never clipped mid-frame.
5. **Wireless & Tag Deduplication (RAM Hash Set):**
   - **Wi-Fi (2.4 GHz):** Keep a lightweight hash set of seen BSSIDs. Write a new JSONL line only on first sighting of each BSSID.
   - **NFC (13.56 MHz):** Suppress repeated reads of the same UID within `5 s` so holding a badge near the PN532 logs one clean event instead of 50 duplicates.

---

## 5. Power-Safe Writing & Status

Field devices get unplugged abruptly when a powerbank dies. To prevent FAT32 corruption, each event is written and closed immediately:
- **Write-and-Close per Event:** open a file, write the complete `.sub` or `.jsonl` line, `close()` right away. No file handle is held open between events.
- **Atomic `.sub` Naming:** write to `NNNN.tmp`, close, then `SD.rename()` to the final name, so DoubleAgent never imports a half-written file.
- **Low-Space Guard:** at less than **32 MB** free, the collector refuses to start and every write stops (status shows `last_err`).

> [!NOTE]
> **No onboard status LED yet.** The current firmware does not drive a status LED. Check state by reconnecting over USB and reading `collector.status` (SD mounted, active session, per-source counts, `last_err`) in the `SD COLLECTOR` view. A standalone LED indicator is a possible future addition.

## 6. Operator Workflow: From Field Walk to Replay

### Step A — Configure Collector Profile (at Desk)
1. Connect the Cyberbox ESP32-C6 to DoubleAgent via USB-C.
2. Open **Cyberdeck → `1 · DISCOVER → SD COLLECTOR`** — or edit `/collector.json` directly on the MicroSD card.
3. Select target Sub-GHz frequencies (e.g., `433.92 MHz`, `868.35 MHz`), set RSSI squelch (`-75 dBm`), and enable/disable IR, LoRa, NFC, and the passive Wi-Fi survey.
4. Click **`SAVE PROFILE TO SD`** (`collector.config.set`).

### Step B — Autonomous Field Collection (No PC)
1. Unplug from the laptop, verify all SMA antennas are attached, and plug the Cyberbox into a **5 V USB powerbank**.
2. Wait ~3 seconds → the collector mounts the card and starts a new `session_NNN` (or hold the deck button for 3 s to start it manually).
3. Walk through your test area or trigger target remotes/sensors/badges:
   - Each valid Sub-GHz/IR/LoRa/NFC capture lands in its own file under `/captures/session_NNN/`.
   - Optional: Short-press the deck button to drop a timestamped `marker` entry into `manifest.json` so you know which captures belong to which room/device.
4. When finished, hold the deck button for 3 seconds to stop the session cleanly, then disconnect power.

### Step C — Sync & Reverse-Engineer in DoubleAgent
You have **two ways** to bring captures into DoubleAgent:

1. **Direct USB Sync (via `DA-BRIDGE` `sd.*` commands):**
   - Plug the Cyberbox back into your PC and connect in DoubleAgent.
   - Open **`SD COLLECTOR`** → select `session_NNN` → browse the categorized captures (`Sub-GHz`, `IR`, `LoRa`, `RFID/NFC`, `Wireless`).
   - Click **`IMPORT TO ANALYZE`** on any capture (or batch-import an entire frequency folder) to load them straight into **`2 · ANALYZE`**, run **`AUTO-ISOLATE FRAME`**, compare them in the **`MULTI-SIGNAL BIT MATRIX`** (Fixed vs. Rolling Code detection), and jump to **`3 · FORGE`** or **`SAVE AS QUICKHACK`**.
   - Click **`PURGE SESSION`** (`sd.delete`) once archived to Vault/Evidence.
2. **Direct MicroSD Reader (Works Today for `.sub` Files!):**
   - Pop the MicroSD card into a PC reader.
   - In DoubleAgent **`2 · ANALYZE`**, click **`IMPORT CSV / .SUB`** and open any `.sub` file from `/captures/session_NNN/subghz/` or `/ir/`. DoubleAgent immediately decodes, trims, diffs, and prepares it for replay.

---

## 7. How It Is Built (For Developers / Agents)

> This section is the original design blueprint. Collector Mode is implemented across all three slices below; the layout is kept for orientation. Items that were planned but are **not yet built** are listed in section 9.

### Slice 1 — Firmware (`firmware/da-deck/src/mod_collector.h` + `main.cpp`)
1. Add `sd_cs` (default `23` on `esp32c6`, `-1` on `esp8266`) to `DeckPinConfig` in [config_store.h](../../firmware/da-deck/src/config_store.h) and `config.set` / `caps`.
2. Implement `DeckCollectorModule` (`firmware/da-deck/src/mod_collector.h`) using ESP-Arduino built-in `<SD.h>` + `<SPI.h>` (zero new external dependencies):
   - Always drive `cc1101_cs`, `lora_cs`, and `sd_cs` HIGH before `SPI.begin()`.
   - Non-blocking `poll()` state machine cycling between CC1101 RSSI/GDO0 capture, IR interrupt buffer drain, optional LoRa RX window, periodic PN532 NFC poll, and a throttled passive 2.4 GHz Wi-Fi scan.
   - Atomic `.tmp` → `.sub` rename and JSONL append with immediate `close()`.
3. Add `DA-BRIDGE v1` NDJSON commands in [main.cpp](../../firmware/da-deck/src/main.cpp):
   - `collector.status` → `{ ok, active, sd_mounted, free_mb, session, counts: { subghz, ir, lora, rfid, wifi } }`
   - `collector.start` / `collector.stop`
   - `collector.config.get` / `collector.config.set`
   - `sd.list` (`{ path }`) → `{ ok, entries: [{ name, path, size, is_dir }] }`
   - `sd.read` (`{ path, offset, max_bytes }`) → `{ ok, data, eof }` (chunked so 8 KB serial line buffer is never exceeded)
   - `sd.delete` (`{ path }`) → `{ ok }`

### Slice 2 — Go Backend & `F-49` Remote Daemon Parity
1. Add typed Go models and validators in `backend/core/cyberdeck_collector.go` (strict path sanitization: reject `..`, non-`/captures/` deletes, and oversized reads).
2. Add `DA-BRIDGE` methods + realistic offline **Simulator** sessions (`session_001` with sample Sub-GHz, IR, LoRa, RFID, and Wi-Fi captures) in `backend/cyberdeck/collector.go`.
3. Expose minimal bound Wails methods in `app_cyberdeck.go` (`GetCyberdeckCollectorStatus`, `SetCyberdeckCollectorConfig`, `ToggleCyberdeckCollector`, `ListCyberdeckSdFiles`, `ImportCyberdeckSdCapture`, `DeleteCyberdeckSdPath`) and verify `F-49` Remote Daemon parity (`backend/remotedaemon/`).
4. Add unit tests (`TestF50_Collector...`) covering path traversal rejection, chunked SD read reassembly, `.sub` import into `SignalCapture`, and Simulator round-trip.

### Slice 3 — Frontend UI (`SD COLLECTOR` View)
1. Add a compact **`SD COLLECTOR`** sub-view under `1 · DISCOVER` (or dedicated header pill when `mods` includes `"sd"` / `"collector"`).
2. Use strictly `<CyberIcon />` vector SVGs (zero emojis) and theme CSS tokens:
   - **SD Health & Mode Bar:** Mounted status, free MB, active mode badge, `START / STOP COLLECTOR`.
   - **Profile Editor:** Frequency list (`433.92`, `868.35`, `315.0`), RSSI squelch slider (`-85..-50 dBm`), silence cutoff (`ms`), module toggles.
   - **Session Browser:** Tree/list of `/captures/session_NNN/` with one-click **`LOAD INTO ANALYZE`**, **`BATCH IMPORT FOLDER`**, **`EXPORT EVIDENCE`**, and confirmed **`DELETE SESSION`**.
3. Update `docs/handbook/F50-CYBERDECK-GUIDE.md`, `docs/tech/STATE.md`, and run `make test`, `make build`, and `make firmware`.

---

## 8. Known Constraints & Honest Trade-Offs

- **Single-Radio Time-Slicing:** The ESP32-C6 has one 2.4 GHz radio (shared between Wi-Fi, BLE, and 802.15.4) and one CC1101 chip (tuned to one Sub-GHz frequency at a time). Collector Mode therefore **time-slices** across frequencies/radios; ultra-short one-shot transmissions on an unmonitored frequency during another band's dwell window can be missed. For narrow high-value targets, configure **one** frequency (`subGhzFreqsMHz: [433.92]`) with the Wi-Fi scan disabled (`wifiIntervalSec: 0`) for near-100% duty cycle.
- **5 GHz Wi-Fi Not Available on ESP32-C6:** Passive Wi-Fi collection on the ESP32-C6 covers **2.4 GHz (Wi-Fi 4/6)** only. For 5 GHz collection, use a Linux host / Raspberry Pi with the ALFA AWUS036ACHM via `F-49` Remote Daemon.
- **No Active TX in Collector Mode:** Collector Mode is strictly **passive receive-only** (no active probes, no replay, no deauth) to keep power draw low, avoid RF interference with its own receivers, and guarantee safe unattended operation.

---

## 9. Not Yet Implemented (Honest Gap List)

The firmware collects **Sub-GHz, IR, LoRa, 13.56 MHz NFC, and a 2.4 GHz Wi-Fi survey**. These were described in earlier drafts but are **not built**:

- **BLE and 802.15.4 / Zigbee collection** — no `ble_devices.jsonl` / `zigbee_pan.jsonl` are written; `poll()` has no BLE or Zigbee scan.
- **125 kHz RFID (RDM6300) in Collector Mode** — only the 13.56 MHz PN532 is polled; 125 kHz tags are not logged autonomously.
- **Onboard status LED** — no LED patterns; use `collector.status` over USB (section 5).
- **Hardware Collector toggle switch** — entry is via powerbank auto-start, a 3 s button long-press, or `collector.start`; there is no dedicated switch.

These are candidates for post-merge follow-ups, driven by real field use rather than added speculatively.
