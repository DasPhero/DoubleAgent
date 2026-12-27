# `F-50` — Cyberdeck (Signal & Hardware Ops): Technical Architecture & Reference

> **Purpose of this document:** A complete, self-contained technical manual for human developers and AI coding agents explaining **what** was built for `F-50`, **where** every piece lives, **why** each architectural decision was made, **how** the wire protocol and hardware layers work, and **how** to extend, compile, flash, and test it safely.
>
> **Canonical Decision Record:** [`docs/adr/ADR-0011-cyberdeck-signal-ops.md`](../adr/ADR-0011-cyberdeck-signal-ops.md)  
> **Operator Handbook:** [`docs/handbook/F50-CYBERDECK-GUIDE.md`](../handbook/F50-CYBERDECK-GUIDE.md)

---

## 1. Architectural Principles & Non-Negotiable Rules

1. **Zero Lock-In to Third-Party Microcontroller Firmwares (`DA-BRIDGE v1`):**
   - DoubleAgent never hardcodes itself to a single third-party firmware (like Bus Pirate or Marauder).
   - Instead, Go speaks an open, human-readable **NDJSON-over-Serial (`115200 8N1`) protocol** (`da-bridge/1`). Any microcontroller running our modular companion firmware (`firmware/da-deck/` or `firmware/da-deck-pico/`) — or any custom script implementing the same JSON lines — works transparently.
2. **Security Boundary = Go Process (Golden Rule #2 & #4):**
   - The React/TypeScript WebView opens **no serial ports, no network sockets, and holds no secrets**.
   - All hardware I/O (`serial`, `sdr`, `flasher`, `wireless`, `cyberdeck`) runs strictly inside Go and crosses package boundaries via interfaces in `backend/core/`.
   - `backend/core/` imports **zero** `crypto/*`, `x/crypto/ssh`, `sftp`, or `pty` packages (enforced by `backend/core/interfaces_test.go`).
   - All saved Quickhacks (`VaultPayload.Quickhacks`) and GPIO Pinout Profiles (`VaultPayload.DeckPinouts`) are encrypted inside the Argon2id + XChaCha20-Poly1305 Vault and included in 3-way sync merge (`backend/vault/merge.go`).
3. **Pure Go / Zero CGo & Zero New Go/npm Dependencies:**
   - Every DSP algorithm (Radix-2 Hann FFT, OOK channel mixer, UART/I2C/SPI logic decoders, NEC/Samsung32/Sony SIRC/RC5/EV1527 codecs, RDM6300 XOR, NFC Type-2 NDEF TLV, MIFARE Block-0 BCC check, ESP ROM SLIP flasher, RP2040 UF2 flasher, Linux `termios` ioctls via already-present `golang.org/x/sys/unix`) is **pure Go with zero CGo**.
   - Consequently, `CGO_ENABLED=0` static cross-builds for `doubleagent-daemon-linux-{amd64,arm64}` (`F-49`) and Windows `DoubleAgent.exe` remain trivial.
4. **Automatic `F-49` Remote Daemon Parity (Golden Rule #10):**
   - Because `backend/remotedaemon/rpc.go` dispatches via reflection over all exported `*App` methods and forwards every `a.emit(...)` Wails event over the multiplexed SSH/TLS daemon link, **100% of `F-50` methods and events work identically locally OR against USB hardware attached to a remote Linux VM / Raspberry Pi running `doubleagent-daemon`**.
5. **Strict Safety Boundaries (Dual-Use, Confirmation-Gated):**
   - DoubleAgent is a dual-use security-research tool; active/offensive RF, tag and wireless operations are permitted. Every destructive/active operation (`T5577`, `NDEF`, `MIFARE Magic Card Block 0`, `BLE GATT Write`, `USB-HID Macro`, `Wi-Fi Deauthentication`) requires an explicit boolean confirmation flag validated in Go before anything reaches the wire.
   - `MIFARE Magic Card Block 0` writes strictly enforce the 4-byte UID XOR BCC check (`ComputeMifareBlock0BCC`) to prevent bricking magic cards.
   - Wi-Fi tooling provides both a **defensive** read-only posture audit (WPA3/WPA2/WEP/Open, 802.11w PMF, WPS, band inventory, Markdown Evidence export) **and** active 802.11 deauthentication (`F-50` Phase 6, Pwnagotchi-style; `ValidateWifiDeauthRequest`). Deauth is confirmation-gated, bounded (2.4 GHz channel `1..14`, ≤ `1024` frames) and intended for authorized engagements only; it is defeated by 802.11w PMF, which the audit flags per-AP.
6. **UI DNA (Golden Rules #8 & #9):**
   - English-only UI, zero Unicode emojis (strictly `<CyberIcon />`), zero `F-xx` identifiers in user-facing UI strings, and 100% CSS custom-property tokenized across all 13 Dark HUD themes.

---

## 2. Complete Package & File Map

### 2.1 Backend (`backend/`)

| File / Package | Responsibility |
| --- | --- |
| `backend/serial/serial_unix.go` | Pure-Go Linux `termios` (`TCGETS`/`TCSETS`), `TIOCMGET`/`TIOCMSET` (DTR/RTS), `TCSBRK` line break, `/sys/class/tty` USB VID/PID discovery (mirrors `serial_windows.go`). |
| `backend/serial/hardware_ids.go` | Cross-platform USB VID/PID identification (ESP32 CP210x/CH340/FTDI, ESP32-C6 native USB JTAG `303A:1001`, Pi Pico/Pico 2 `2E8A`, RTL-SDR `0BDA:2838`, ALFA AWUS036ACHM `0E8D:7610`, Proxmark3). |
| `backend/core/cyberdeck.go` | Core domain structs (`BoardSpec`, `BoardPinoutProfile`, `SignalCapture`, `QuickhackItem`, `DeckSlotSummary`, `DeckDeviceInfo`, `QuickhackCodeBundle`), `SignalBackend` interface, 4 board profiles (`esp32`, `esp32c6`, `esp8266`, `pico`), GPIO constraint validator, NEC encoder/decoder, pulse diff engine, 10 built-in starter quickhacks. |
| `backend/core/cyberdeck_codegen.go` | Deterministic (no AI) code generator producing `DA-BRIDGE` wire JSON, board-pin-populated Arduino/ESP32 `.ino`, Flipper Zero `.ir`/`.sub`, and raw microsecond summary. |
| `backend/core/cyberdeck_flasher.go` | Flash target / firmware-image / progress models and the `HardwareFlasher` interface (Golden Rule 4; implemented by `backend/flasher`). |
| `backend/core/cyberdeck_sdr.go` | Pure-Go Radix-2 Hann-windowed IQ FFT (`ComputeIQPowerSpectrumDB`), targeted OOK frequency mixer & pulse extractor (`ExtractOOKPulsesFromIQ`), `rtl_433` JSON parser, Flipper `.sub` RAW parser, SDR engine models. |
| `backend/core/cyberdeck_logic_bus.go` | Multi-channel digital logic capture structs, pure-Go `DecodeLogicUART`, `DecodeLogicI2C`, `DecodeLogicSPI`, known 7-bit I2C chip table (`KnownI2CAddressLabel`), RP2040 USB-HID macro validator, demo capture synthesizer. |
| `backend/core/cyberdeck_rfid_nfc.go` | RDM6300 14-byte EM4100 frame encoder/decoder with XOR checksum, T5577 write guard, ISO 14443A ATQA/SAK identifier, pure-Go NFC Forum Type-2 NDEF TLV URI/Text/Raw encoder & decoder. |
| `backend/core/cyberdeck_wireless.go` | Defensive Wi-Fi security posture grading (`EvaluateWifiAccessPoint`, `BuildWifiAuditSummary`), Linux `iw dev <iface> scan` & `bluetoothctl devices` parsers, Markdown report formatter, BLE well-known GATT UUID table & write validator, ESP32-C6 802.15.4 models. |
| `backend/core/cyberdeck_wifi_deauth.go` | **Phase 6** active Wi-Fi deauthentication models + validator (`WifiDeauthRequest`, `WifiDeauthResult`, `NormalizeMAC`, `IsBroadcastMAC`, `ValidateWifiDeauthRequest`; confirmation-gated, bounds channel/count/reason). |
| `backend/core/cyberdeck_ux.go` | Expanded multi-protocol pure-Go decoders (`DecodeSamsung32IR`, `DecodeSonySircIR`, `DecodeRC5IR`, `DecodeEV1527SubGHz` + encoders), `TrimSignalCapture` / `AutoTrimSignalCapture`, SDR wideband sweep config/result models, MIFARE Classic 1K/4K dump models, default keys, Block-0 BCC brick-guard validator. |
| `backend/cyberdeck/manager.go` | `DA-BRIDGE v1` NDJSON serial session manager, request/response correlation (`id`), async `ev: "signal"` event pump, offline hardware simulator (`esp32`, `esp32c6`, `esp8266`, `pico`), pinout apply, capture arm/stop, TX replay, and flash slot save/delete/run (including `interval_s`). |
| `backend/cyberdeck/logic_bus.go` | `logic.capture`, `bus.i2c.scan`, `bus.spi.xfer`, `gpio.set`, `pwm.set`, `hid.exec` commands + simulator responses. |
| `backend/cyberdeck/rfid_nfc.go` | `rfid.read`, `rfid.write`, `nfc.read`, `nfc.write_ndef`, `nfc.mifare.read`, `nfc.mifare.write_magic` + simulator responses. |
| `backend/cyberdeck/wireless.go` | `wifi.scan`, `wifi.deauth` (Phase 6), `ble.scan`, `ble.gatt.read`, `ble.gatt.write`, `zigbee.scan` + simulator responses. |
| `backend/flasher/{esp_slip,flasher}.go` | Pure-Go Espressif ROM bootloader SLIP flasher (`CMD_SYNC`, `SPI_ATTACH`, `FLASH_BEGIN`, `FLASH_DATA`, `FLASH_END`, optional `esptool` fallback), RP2040 `INFO_UF2.TXT` UF2 verifier & copier, and automatic discovery of prebuilt images in `build/firmware/`, `firmware/dist/`, and PlatformIO outputs. |
| `backend/sdr/engine.go` | Host & `F-49` RTL-SDR engine (`rtl_sdr`, `rtl_tcp`, `sim` live spectrum/waterfall streaming, `ExtractChannelOOK`, wideband stepped `RunSweep`, and supervised `rtl_433 -F json` subprocess manager). |
| `backend/wireless/scanner.go` | Linux / `F-49` read-only `/sys/class/net/*/wireless` & `/sys/class/bluetooth/hci*` discovery, `iw dev <iface> scan`, and `bluetoothctl devices`. |
| `app_cyberdeck.go` | Complete Wails-bound Go API surface for `F-50` + Vault/JSON quickhack & pinout profile persistence + Wails event emitters. |

### 2.2 Companion Micro-Controller Firmwares (`firmware/`)

| Directory / File | Target Boards & Role |
| --- | --- |
| `firmware/da-deck/platformio.ini` | PlatformIO project with 3 environments: `esp32` (`esp32dev`), `esp32c6` (`esp32-c6-devkitc-1`), `esp8266` (`nodemcuv2`). |
| `firmware/da-deck/src/config_store.h` | Persistent runtime pinout & quickhack flash-slot storage (`LittleFS` on ESP32/C6/8266). |
| `firmware/da-deck/src/mod_ir.h` | 38 kHz IR raw RX/TX module (`IRremote` v4). |
| `firmware/da-deck/src/mod_subghz.h` | Zero-dependency CC1101 SPI transceiver driver supporting **OOK/ASK** and **2-FSK** across 315/433/868/915 MHz with GDO0 ISR microsecond capture and RSSI. |
| `firmware/da-deck/src/mod_bus.h` | I2C 7-bit scanner, full-duplex SPI hex transfer, digital GPIO & PWM output. |
| `firmware/da-deck/src/mod_rfid_nfc.h` | 125 kHz RDM6300 UART reader + T5577 writer + zero-dep PN532 I2C (`0x24`) driver (ISO 14443A/NTAG21x read/write NDEF, MIFARE Classic sector auth/read, Gen2 CUID Magic Card Block-0 write). |
| `firmware/da-deck/src/mod_wireless.h` | Read-only 2.4 GHz Wi-Fi AP scan (`WiFi.scanNetworks`) **plus** active 802.11 deauth/disassoc frame injection (`esp_wifi_80211_tx` on ESP32/C6, `wifi_send_pkt_freedom` on ESP8266; Phase 6). |
| `firmware/da-deck/src/main.cpp` | `DA-BRIDGE v1` serial command router + standalone boot/button (single-click fire, double-click cycle slots 1–8) + periodic interval timer (`interval_s`). |
| `firmware/da-deck-pico/` | RP2040 PlatformIO firmware (`earlephilhower` core) producing `firmware.uf2` with direct SIO 8-channel Logic Analyzer (`GP2..GP9`), I2C/SPI/GPIO/PWM, RDM6300/PN532, and native USB-HID (`Keyboard.h`). |

### 2.3 Frontend (`frontend/src/`)

| File | Responsibility |
| --- | --- |
| `types/cyberdeck.ts` | TypeScript mirrors of all `F-50` Go structs. |
| `components/CyberdeckView.tsx` | 3-column Cyberpunk Quickhack HUD: Left Library (`+ NEW`, filters, status LEDs, `↑`/`↓` navigation), Center 5-Tab Viewport (`RF SPECTRUM / SDR`, `IR / SUB-GHZ`, `LOGIC & BUS`, `RFID / NFC`, `WIRELESS / BLE` + `LOADED` vs `LIVE DRAFT` strip + Pulse Trim/Crop + Capture History/Diff + Flash Slots), Right Inspector (`BRIEFING`, `CODE`, `PINS` with inline live-apply feedback). |
| `components/SignalAnalyzerView.tsx` | HTML5 Canvas renderer supporting `mode="pulse"` (microsecond mark/space waveform + diff overlay + zoom/pan) and `mode="logic"` (8–16ch digital waves + trigger marker + `T1`/`T2` cursor `Δt`/freq + UART/I2C/SPI decoded frame overlays). |
| `components/SdrSpectrumView.tsx` | Live RTL-SDR FFT power spectrum + scrolling waterfall canvas, click-to-target OOK pulse extraction, wideband `RUN RANGE SWEEP` with clickable top-carrier pills, and `rtl_433` live packet stream. |
| `components/LogicAndBusView.tsx` | Compact multi-channel logic capture controls, UART/I2C/SPI protocol decoder bar, I2C scanner, SPI hex transfer, GPIO control, and armed RP2040 USB-HID macro console. |
| `components/RfidNfcView.tsx` | 125 kHz EM4100/T5577 panel, 13.56 MHz PN532 NTAG/NDEF panel, and MIFARE Classic 1K/4K sector dump + BCC-guarded Magic Card Block-0 clone panel. |
| `components/WirelessAuditView.tsx` | Read-only 2.4/5 GHz Wi-Fi Security Posture Audit + Evidence export, BLE GATT Explorer with `SAVE AS QUICKHACK`, and ESP32-C6 IEEE 802.15.4 channel energy/beacon chart. |
| `components/CyberdeckFlashModal.tsx` | Built-in firmware flasher UI listing detected RP2040 UF2 drives, serial ESP targets, discovered prebuilt `.bin`/`.uf2` images, custom file browse, and live progress bar. |

---

## 3. `DA-BRIDGE v1` Wire Protocol Specification

Transport: USB-Serial (`115200 8N1`, newline-delimited JSON objects, max 8 KiB/line). Every host request carries an incrementing integer `"id"`; responses echo `"id"` plus `"ok": true|false` and optional `"err"`. Unsolicited async events carry `"ev": "..."`.

| Command | Request Payload (fields beyond `id`, `cmd`) | Response / Async Event |
| --- | --- | --- |
| `caps` | *(none)* | `{ok, board, fw, proto, slot_cap, mods:[...], pins:{...}, slots:[{slot,occupied,name,kind,triggerMode,intervalSec,sizeBytes}]}` |
| `config.set` | `{pins: {ir_rx, ir_tx, ...}}` | Persists pins to board flash and re-initializes drivers immediately (no reflash). |
| `ir.rx.start` / `ir.rx.stop` | *(none)* | Arms/disarms IR capture. Async capture emits `{ev:"signal", kind:"ir", sig_proto, carrier_hz, raw_us:[...]}`. |
| `ir.tx` | `{carrier_hz, repeats, raw_us:[...]}` | Transmits IR burst on configured `ir_tx` GPIO. |
| `subghz.rx.start` / `subghz.rx.stop` | `{freq_mhz, modulation:"OOK"\|"2-FSK"}` | Tunes CC1101 & arms GDO0 ISR capture. Async `{ev:"signal", kind:"subghz", freq_mhz, mod, rssi, raw_us:[...]}`. |
| `subghz.tx` | `{freq_mhz, modulation, repeats, raw_us:[...]}` | Transmits raw timings over CC1101 GDO0 TX. |
| `slot.save` | `{slot, name, kind, trigger:"button"\|"boot"\|"interval"\|"manual", interval_s, carrier_hz, freq_mhz, raw_us}` | Persists standalone quickhack to flash slot `1..N`. Active immediately. |
| `slot.delete` / `slot.run` | `{slot}` | Clears or immediately executes flash slot `1..N`. |
| `logic.capture` | `{channels, sample_rate_hz, sample_count, trig_ch, trig_edge}` | `{ok, samples_hex, sample_width, trigger_idx}` |
| `bus.i2c.scan` | `{clock_hz}` | `{ok, addrs:[int...]}` |
| `bus.spi.xfer` | `{tx_hex, clock_hz, mode, cs_pin}` | `{ok, rx_hex}` |
| `gpio.set` / `pwm.set` | `{pin, mode, val}` / `{pin, freq_hz, duty_pct}` | `{ok, val}` / `{ok}` |
| `hid.exec` | `{script, delay_ms}` | Executes RP2040 USB-HID keystroke macro (`pico` only). |
| `rfid.read` / `rfid.write` | `{timeout_ms}` / `{standard, uid_hex}` | `{ok, raw_hex}` (12-char RDM6300 ASCII) / `{ok}` |
| `nfc.read` / `nfc.write_ndef` | `{timeout_ms}` / `{tlv_hex}` | `{ok, uid_hex, atqa_hex, sak_hex, pages_hex:[...]}` / `{ok}` |
| `nfc.mifare.read` | `{keys:[12-char hex...]}` | `{ok, uid_hex, atqa_hex, sak_hex, mifare_sectors:[...]}` |
| `nfc.mifare.write_magic` | `{magic_type, block0_hex, blocks:[...]}` | `{ok}` (after strict Go BCC validation) |
| `wifi.scan` | *(none)* | `{ok, aps:[...]}` (read-only 2.4 GHz AP survey) |
| `wifi.deauth` | `{bssid, client, channel, count, reason}` | `{ok, deauth_sent}` — transmits raw 802.11 deauth/disassoc frames (Phase 6). `client` broadcast (`FF:FF:FF:FF:FF:FF`) targets all stations. Go validates confirmation + bounds before sending. |
| `ble.scan` / `ble.gatt.read` / `ble.gatt.write` | `{duration_s}` / `{address}` / `{address, service_uuid, char_uuid, value_hex}` | `{ok, ble_devs}` / `{ok, gatt}` / `{ok}` |
| `zigbee.scan` | *(none)* | `{ok, zigbee_ch:[...]}` (`esp32c6` only, channels 11..26) |

---

## 4. Wails Bound API Surface & Async Events (`app_cyberdeck.go`)

- **Wails Events emitted to Frontend (and forwarded over `F-49`):**
  - `cyberdeck:status` (`core.DeckDeviceInfo`)
  - `cyberdeck:signal` (`core.SignalCapture`)
  - `cyberdeck:quickhacks-updated` (`int`)
  - `cyberdeck:flash-progress` (`core.FlashProgressEvent`)
  - `cyberdeck:sdr-spectrum` (`core.SdrSpectrumFrame`)
  - `cyberdeck:sdr-packet` (`core.SdrDecodedPacket`)
  - `cyberdeck:sdr-status` (`core.SdrStatus`)
- **Bound `*App` Methods:**
  - Deck & Quickhacks: `ListCyberdeckBoards`, `GetCyberdeckStatus`, `ConnectCyberdeck`, `ConnectCyberdeckSimulator`, `DisconnectCyberdeck`, `ValidateCyberdeckPinout`, `ApplyCyberdeckPinout`, `StartCyberdeckCapture`, `StopCyberdeckCapture`, `ReplayCyberdeckCapture`, `UploadCyberdeckSlot`, `DeleteCyberdeckSlot`, `TriggerCyberdeckSlot`, `ListCyberdeckRecentCaptures`, `DiffCyberdeckCaptures`, `TrimCyberdeckCapture`, `AutoTrimCyberdeckCapture`, `GenerateCyberdeckCode`, `SimulateCyberdeckIRCapture`, `ListQuickhacks`, `SaveQuickhack`, `DeleteQuickhack`, `ListDeckPinoutProfiles`, `SaveDeckPinoutProfile`, `DeleteDeckPinoutProfile`, `ExportQuickhackCodeToFile`, `ImportFlipperSubFile`.
  - Flasher: `DetectFlashTargets`, `ListFirmwareImages`, `SelectFirmwareFileDialog`, `FlashCyberdeckFirmware`.
  - SDR: `DetectSdrTools`, `GetSdrStatus`, `StartSdrSpectrum`, `StopSdrSpectrum`, `ExtractSdrChannelOOK`, `RunSdrSweep`, `StartSdrRtl433`, `StopSdrRtl433`, `ListSdrDecodedPackets`.
  - Logic/Bus/HID: `RunCyberdeckLogicCapture`, `DecodeCyberdeckLogic`, `RunCyberdeckI2CScan`, `RunCyberdeckSpiTransfer`, `SetCyberdeckGpio`, `SetCyberdeckPwm`, `ExecuteCyberdeckHidMacro`.
  - RFID/NFC/MIFARE: `ReadCyberdeckRfid125k`, `WriteCyberdeckRfid125k`, `ReadCyberdeckNfcTag`, `WriteCyberdeckNfcNdef`, `ReadCyberdeckMifareClassic`, `WriteCyberdeckMifareMagic`, `FormatCyberdeckMifareDump`.
  - Wireless/BLE/802.15.4: `DetectWirelessHostTools`, `RunCyberdeckWifiAudit`, `FormatCyberdeckWifiReport`, `RunCyberdeckWifiDeauth` (Phase 6), `RunCyberdeckBleScan`, `InspectCyberdeckBleGatt`, `WriteCyberdeckBleGatt`, `RunCyberdeckZigbeeScan`.

---

## 5. Building Firmware, Testing & Extending `F-50`

### 5.1 Compiling Prebuilt `.bin` & `.uf2` Firmware Images
Run inside the devcontainer (via `make`):
```bash
make firmware
```
This invokes PlatformIO (`pio`) inside `.devcontainer/` and writes ready-to-flash binaries to `build/firmware/`:
- `build/firmware/da-deck-esp32.bin` (ESP32 Classic)
- `build/firmware/da-deck-esp32c6.bin` (ESP32-C6)
- `build/firmware/da-deck-esp8266.bin` (ESP8266 / NodeMCU)
- `build/firmware/da-deck-pico.uf2` (Raspberry Pi Pico RP2040)

`backend/flasher/flasher.go` automatically scans `build/firmware/`, `firmware/dist/`, `<exe>/firmware/`, and `<UserConfigDir>/DoubleAgent/firmware/` so the **FLASH** modal offers every built image for 1-click flashing.

### 5.2 How to Add a New Protocol Decoder
1. Add pure-Go decode/encode functions in `backend/core/cyberdeck_ux.go` (zero external deps, zero `crypto/*`).
2. Wire the decoder into `NormalizeSignalCapture()` in `backend/core/cyberdeck.go`.
3. Add a unit test with `_F50` in the name inside `backend/core/cyberdeck_ux_test.go`.
4. Run `make test` and `make build`.

### 5.3 Hardware Roles & Physical Boundaries
- **ESP32 / ESP32-C6 / ESP8266:** Best for wireless/RF bridging (IR, CC1101 Sub-GHz, RDM6300, PN532, 2.4 GHz Wi-Fi, BLE; ESP32-C6 adds native IEEE 802.15.4 Zigbee/Thread).
- **Raspberry Pi Pico (RP2040):** Best for deterministic digital timing (8–16ch Logic Analyzer, I2C/SPI/UART/GPIO/PWM, native USB-HID) plus optional CC1101/IR/RFID/NFC bridging; has no Wi-Fi/BLE/Zigbee radio.
- **RTL-SDR (USB on Host or `F-49` Linux Daemon):** Wideband RX only (24 MHz – 1.7 GHz, ~2.048 MHz instantaneous span; wider ranges covered via `RunSdrSweep`).
- **RDM6300 vs. T5577 vs. PN532 vs. Proxmark3:** RDM6300 is 125 kHz **read-only**; writing 125 kHz requires a T5577 R/W module. PN532 handles 13.56 MHz NTAG/NDEF, MIFARE Classic default/known-key dumps, and Gen2 CUID Magic Cards; low-level analog RFID attacks (Nested/Darkside, HID Prox/iCLASS/DESFire emulation) physically require dedicated FPGA hardware such as a Proxmark3.

---

## 6. Review hardening (2026-12)

What changed after the full-branch review, and why. Owner decisions recorded here so they are not re-raised: TX/write actions stay gated by **single-use UI confirmations** forwarded to Go (no Go-issued arming token, no firmware band table); the F-49 daemon exposes **all** Cyberdeck methods; GPL tools are allowed (AGENTS.md rule 5).

| Area | Change | Where |
|---|---|---|
| Serial | Windows `Read` blocks until data (no `(0,nil)` every 100 ms → `bufio.Scanner` gave up after ~10 s); active-only port enumeration (`HARDWARE\DEVICEMAP\SERIALCOMM` without historical `Enum` ghost ports, natural numeric sorting, USB-first, `[]winDevMeta` lookup); Linux filters unpopulated `serial8250` `/dev/ttyS*` slots (`device` link + `type != 0`); `AutoDetect`, `flasher.DetectTargets`, `CyberdeckView`, and `CyberdeckFlashModal` skip offline (`isConnected: false`) ports and clear stale selections on refresh; `readLoop` always closes the stream; `Connect` serialised | `backend/serial/{windows_ports,serial_windows,serial_unix,serial}.go`, `backend/flasher/flasher.go`, `backend/cyberdeck/manager.go`, `frontend/src/components/{cyberdeckModel.ts,CyberdeckView.tsx,CyberdeckFlashModal.tsx}` |
| Bound-method inputs | serial device paths only (`core.ValidateSerialDevicePath`), firmware images regular `.bin/.uf2` ≤ 16 MB, 4 KB-aligned offsets (`core.ValidateFlashRequest`) | `backend/core/cyberdeck_flasher.go`, `backend/flasher/flasher.go`, `app_cyberdeck.go` |
| DA-BRIDGE | numeric params sent as JSON numbers (`typedParam`); per-command reply timeouts (`commandTimeout`); one command in flight (`cmdSlot`); replay limited to IR/Sub-GHz; logic captures use the firmware-measured `actual_rate_hz` | `backend/cyberdeck/manager.go`, `logic_bus.go` |
| Codegen | `sanitizeQuickhackForCodegen`: Address/Command must be hex, names single-line without comment terminators, Flipper names `[A-Za-z0-9_-]` | `backend/core/cyberdeck_codegen.go` |
| Flasher | single long-lived SLIP reader, SPI_FLASH_MD5 verify, ESP32-C6 5-word FLASH_BEGIN | `backend/flasher/esp_slip.go` |
| SDR | serialised Start/Stop, per-run generation, `rtl_sdr` reaped after its pipe is drained, no CWD-relative tool lookup | `backend/sdr/engine.go` |
| Quickhacks | `quickhacks.json` only while the vault is locked; migrated on unlock (`migrateQuickhacksIntoVault`) | `app_cyberdeck.go`, `app.go` |
| ESP firmware | persistent `i2c_sda/scl`, `rfid_rx/tx`; PN532/RDM6300/bus drivers initialised; `Serial1` for RDM6300 on C6; RDM6300 XOR + PN532 ACK/LCS/DCS checks; CC1101 needs a known VERSION; SX1276 LDRO/AGC, airtime TX timeout, CRC drop; 8 KB RX buffer | `firmware/da-deck/src/*` |
| Pico firmware | SPI0 routed at boot; cycle-paced logic capture reporting the real rate; pins persisted in LittleFS; I²C default GP26/27; Wiegand pins high-Z unless transmitting; `onewire.search` (bit-banged 1-Wire, default GP14) | `firmware/da-deck-pico/src/*` |
| Frontend | shared `cyberdeckHooks.ts` (`getWailsApp`, `useBanner`, `useAsyncValue` = stale-safe + debounced backend values); 2 · ANALYZE panels moved to `CyberdeckAnalyzePanels.tsx`; busy guards + single-use confirmations; flash modal offset parsing / no close while flashing | `frontend/src/components/*` |
| Tests | path/flash validation, codegen injection, typed params, command timeouts, SLIP retries + MD5 mismatch, SDR restart race, quickhack vault buffer, 1-Wire CRC (Maxim AN27), UI safety gates (`CyberdeckSafetyGates.test.tsx`), 1-Wire UI | `*_test.go`, `*.test.tsx` |

Known gaps (not done on purpose): no Go-side arming token or firmware band/duty-cycle table (owner decision); `make tools-win` downloads the latest rtl_433 release without a pinned checksum.

### 6.1 Frontend component map (after the split)

`CyberdeckView.tsx` (~1.3k lines) now only owns state, backend wiring and handlers; the UI lives in:

| File | Role | State |
|---|---|---|
| `cyberdeckModel.ts` | bound-API interface (`CyberdeckWailsApi`, `getCyberdeckApi`), `MainMode`, kind/scenario helpers, quickhack draft form | — |
| `cyberdeckHooks.ts` | `getWailsApp`, `getWailsRuntime`, `useBanner`, `useAsyncValue` | — |
| `QuickhackLibraryPanel.tsx` / `QuickhackInspectorPanel.tsx` | Quickhacks mode: library list / inspector, editor, code export | props |
| `CyberdeckDiscoverStage.tsx` | 1 · DISCOVER scenarios (IR, Sub-GHz, SDR, logic, bus, RFID/NFC, wireless, IoT, collector) | props |
| `CyberdeckAnalyzeStage.tsx` + `CyberdeckAnalyzePanels.tsx` | 2 · ANALYZE workbench and its read-only panels | props |
| `CyberdeckForgeStage.tsx` | 3 · FORGE (SignalForgeView, quick payload actions) | props |
| `CyberdeckCopilotDrawer.tsx`, `CyberdeckPinsPanel.tsx` | co-pilot drawer, pin configurator | props |
| `CyberdeckFlashSlotsPanel.tsx` | flash slot upload/trigger/clear | own (upload form) |
| `SignalImportPanel.tsx` | CSV / .sub / raw import | own (text + options) |

Children no longer poke individual parent setters for cross-cutting changes. `CyberdeckView` hands them semantic actions, each implemented once:

| Action | Does |
|---|---|
| `ingestCaptures(caps, {analyze, banner})` | add to the recent list (dedupe, max 64 via `rememberCaptures`), select the first, optionally jump to ANALYZE |
| `selectCapture(cap, {analyze})`, `goToMode(mode)`, `goToScenario(id)` | navigation |
| `openQuickhackDraft(draft)`, `updateDraft(patch)`, `closeDraft()`, `selectQuickhack(id)`, `upsertQuickhack(qh)`, `openQuickhackInDiscover(qh)` | quickhack library / editor |
| `openBusPreset(preset)`, `toggleImport()`, `setTrimWindow(start, end)`, `updateRetarget(patch)` | workbench |
| `selectPinBoard(id)`, `updatePin(role, gpio)`, `resetPinsToBoardDefaults()`, `loadPinProfile(prof)` | pin configurator |

Analysis results go to the ANALYZE stage as one `analysis` object; shared panels arrive as ready elements (`copilotDrawer`, `importPanel`, `flashSlotsPanel`, `pinsPanel`). Plain value + setter pairs remain only for simple controlled form fields whose state the parent needs (search, filters, tabs, decode options).
