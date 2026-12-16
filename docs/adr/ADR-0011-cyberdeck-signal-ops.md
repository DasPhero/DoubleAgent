# ADR-0011: Cyberdeck — Signal & Hardware Operations (`DA-BRIDGE v1`)

- **Status:** Accepted
- **Date:** 2026-12-16
- **Feature IDs:** `F-50` (Cyberdeck — Signal & Hardware Ops)

## Context

DoubleAgent already provides serial/UART console access (`F-23`), a canvas waveform visualizer (`SignalAnalyzerView`), encrypted Vault persistence (`F-03`), externalized JSON template stores, a raw hex/binary runner (`F-43`), and a pure-Go headless Remote Daemon (`F-49`). Operators working with embedded hardware, infrared controls, sub-GHz RF transceivers, RFID/NFC modules, Bluetooth/BLE devices, logic signals, and authorized wireless network audits need a structured, repeatable, hardware-agnostic workflow inside DoubleAgent without hard dependencies on third-party firmware ecosystems or external cloud/AI services.

Key constraints:
- **Zero CGo / Pure-Go Cross-Compilation:** Desktop binaries (Windows + Linux) and headless `F-49` static daemons (`CGO_ENABLED=0`, `linux/amd64` + `linux/arm64`) must remain buildable without native C libraries or new dependencies.
- **Security Boundary (Golden Rule 2):** All serial/USB/hardware access and Vault storage stay strictly inside the Go process; the WebView communicates solely through bound Go methods and Wails events.
- **No Vendor Lock-In:** DoubleAgent must not break if any third-party microcontroller firmware is discontinued or changes its CLI formatting.
- **Deterministic Offline Workflows:** Capturing, analyzing, replaying, storing into microcontroller flash slots, and exporting ready-to-use Arduino/ESP32 or `.ir`/`.sub` code must be 100% deterministic without requiring AI.

## Decision

1. **Open Microcontroller Protocol (`DA-BRIDGE v1`, NDJSON over USB-Serial):**
   - DoubleAgent communicates with attached microcontrollers via newline-delimited JSON (`NDJSON`) at 115200 baud (configurable):
     - Handshake & capability discovery: `{"id":1,"cmd":"caps"}` → returns board ID, firmware version, supported modules (`ir`, `subghz`, `rfid`, `nfc`, `ble`, `wifi`, `802154`, `logic`, `bus`, `hid`), current pinout map, and flash slot count.
     - Runtime pinout configuration: `{"id":2,"cmd":"config.set","pins":{...}}` → persisted in microcontroller NVS/flash so sensors can be rewired without recompiling firmware.
     - Live signal capture & replay: `ir.rx.start`, `ir.rx.stop`, `ir.tx`, `subghz.rx.start`, `subghz.tx`, etc., streaming structured events (`{"ev":"signal","kind":"ir",...}`) with exact microsecond pulse timings (`raw_us`) and decoded protocol metadata.
     - Persistent standalone quickhack slots: `slot.list`, `slot.save`, `slot.delete`, `slot.run` allow uploading captured signals and trigger rules (manual button, boot, interval, or local network trigger on Wi-Fi boards) into microcontroller flash without recompiling.
   - All hardware adapters sit behind clean interfaces in `backend/core` (`SignalBackend`, `HardwareFlasher`, `SdrEngine`) with zero OS/serial/crypto imports in `backend/core`.

2. **Modular First-Party Companion Firmware (`firmware/da-deck/`):**
   - A lightweight PlatformIO firmware family (`esp32`, `esp32c6`, `esp8266`, and `rp2040-pico` in Phase 3) implements `DA-BRIDGE v1` cleanly with compile-time modular features (`mod_ir`, `mod_subghz_cc1101`, `mod_rfid_125k`, `mod_nfc_pn532`, `mod_ble`, `mod_wifi`, `mod_802154`, `mod_logic_sump`, `mod_bus`, `mod_hid`).
   - Third-party firmware (such as generic serial CLI bridges) remains usable over the existing serial console without coupling DoubleAgent's core features to it.

3. **Pure-Go Firmware Flasher & Host/Remote SDR Engine (Phases 2–5):**
   - Built-in pure-Go flashing for RP2040 (`RPI-RP2` UF2 copy) and Espressif ESP32/ESP32-C6/ESP8266 (serial SLIP ROM bootloader protocol) with optional `esptool` fallback.
   - Host & `F-49` RTL-SDR support via supervised `rtl_433` JSON decoding plus pure-Go `rtl_tcp`/`rtl_sdr` IQ ingestion, Radix-2 FFT spectrum/waterfall rendering, and software OOK channel extraction (zero CGo).
   - Authorized wireless & Bluetooth auditing via supervised standard tools on Linux / `F-49` Remote Daemon (e.g., dual-band USB Wi-Fi adapters and USB Bluetooth HCI), keeping exploit/phishing payloads out of the DoubleAgent binary.

4. **Quickhack Library, Pinout Safety & Code Generation:**
   - Saved quickhacks, signal captures, and board pinout profiles persist in the encrypted Vault and can also be exported/imported via external JSON files (`templates/quickhacks.json`).
   - Board-aware pinout validation warns before applying unsafe configurations (e.g., ESP32 input-only GPIO 34–39, reserved flash GPIO 6–11, strapping pins, RP2040 3.3V logic limits).
   - Every quickhack carries concise `HowItWorks` and `SetupNotes` (wiring/boot instructions) alongside a deterministic `Code` tab (wire JSON, Arduino/ESP32 `.ino`, Flipper `.ir`/`.sub`).

5. **Full `F-49` Remote Daemon Parity:**
   - All Cyberdeck Go methods are exposed on `App` and automatically dispatched by `remotedaemon.RPCDispatcher`, while `cyberdeck:*` events stream through `EventHub`. Hardware attached to a remote Linux VM or single-board computer running `doubleagent-daemon` is operated transparently from the local desktop HUD.

## Phased Delivery

- **Phase 0:** Spec/ADR, factual hardware docs, 13-theme styleguide sync, and full Linux `termios` + DTR/RTS/Break + sysfs VID/PID serial parity.
- **Phase 1:** `backend/core` Cyberdeck domain/pinouts/codegen, `backend/cyberdeck` NDJSON bridge + persistence, `firmware/da-deck` (ESP32/C6/8266 core + IR + NVS slots), dockable `CyberdeckView` HUD, and real microsecond pulse mode in `SignalAnalyzerView`.
- **Phase 2:** Built-in pure-Go ESP/Pico flasher, Sub-GHz CC1101 module, and Host/`F-49` RTL-SDR spectrum/waterfall + channel extractor.
- **Phase 3:** RP2040 Pi Pico firmware (8–16ch PIO Logic Analyzer, I2C/SPI/UART/1-Wire/GPIO/PWM/LED bus tools, USB-HID).
- **Phase 4:** LF-RFID (125 kHz R/W) & HF-NFC (13.56 MHz PN532 R/W) inspector and Vault backup.
- **Phase 5:** BLE GATT explorer, ESP32-C6 802.15.4 (Zigbee/Thread) recon, and authorized Wi-Fi auditing (ESP32 2.4 GHz + dual-band USB Wi-Fi via `F-49`).
- **Phase 6:** Active, confirmation-gated 2.4 GHz Wi-Fi deauthentication (Pwnagotchi-style) via ESP32/C6/8266 raw 802.11 frame injection (`wifi.deauth`, `RunCyberdeckWifiDeauth`). See the amendment below.

## Amendment (Phase 6) — Wi-Fi is dual-use, not read-only

The original Rule 5 restricted Wi-Fi tooling to "defensive, read-only posture auditing." This is lifted: DoubleAgent is explicitly a **dual-use** security-research tool, so active Wi-Fi operations are permitted on the same footing as the existing active RF/tag operations (Sub-GHz TX replay, RFID/MIFARE writes, BLE GATT write, USB-HID macros). Active Wi-Fi deauthentication is added under the **same confirmation-gating discipline**: `ValidateWifiDeauthRequest` requires an explicit `confirmDeauth` flag and bounds the target (valid BSSID, 2.4 GHz channel `1..14`, ≤ `1024` frames) before any frame is transmitted. The capability is deck-only (ESP firmware `esp_wifi_80211_tx` / `wifi_send_pkt_freedom`); a host/monitor-mode (`aireplay-ng`/`mdk4`) path was considered and deferred to avoid an external tool dependency. Deauth is defeated by 802.11w PMF, which the posture audit already flags per-AP. Intended for authorized engagements only.

## Consequences

- Zero new Go or npm dependencies (`go.mod` unchanged).
- `backend/core` stays isolated and unit-testable without hardware attached.
- Both desktop targets (Windows/Linux) and static `F-49` Linux daemons remain pure Go (`CGO_ENABLED=0` for daemons).
