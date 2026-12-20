# DA-Deck Companion Firmware (`DA-BRIDGE v1`)

Lightweight, modular microcontroller firmware for DoubleAgent **Cyberdeck — Signal & Hardware Ops (`F-50`)**.

## Design Principles
- **Open NDJSON-over-Serial Protocol (`da-bridge/1`, 115200 8N1):** No dependency on third-party firmware CLIs.
- **Runtime-Configurable Pinouts:** GPIO pin mappings (`ir_rx`, `ir_tx`, `button`, etc.) are persisted in onboard flash (NVS / LittleFS) via `config.set` without recompiling.
- **Live & Standalone Quickhack Slots:** Signals can be captured and replayed live over USB-Serial, or saved into onboard flash slots (`1..8` on ESP32/ESP32-C6, `1..4` on ESP8266) and triggered autonomously via the configured hardware button (or on boot).

## Supported Targets (Phases 1–2)
- `esp32` — ESP32 Classic (`ir` + `subghz` CC1101 modules + 8 flash slots)
- `esp32c6` — ESP32-C6 (`ir` + `subghz` CC1101 modules + 8 flash slots, native USB CDC)
- `esp8266` — ESP8266 (`ir` + `subghz` CC1101 modules + 4 flash slots)

*(Phase 3 adds `rp2040-pico` UF2 firmware with PIO Logic Analyzer, bus tools, and USB-HID; Phase 4 adds RFID/NFC; Phase 5 adds BLE/Wi-Fi/802.15.4.)*

## Build & Flash (PlatformIO)

```bash
cd firmware/da-deck
pio run -e esp32 -t upload
# or:
pio run -e esp32c6 -t upload
pio run -e esp8266 -t upload
```

## Protocol Summary (`DA-BRIDGE v1`)

Requests (Host -> Deck):
- `{"id":1,"cmd":"caps"}`
- `{"id":2,"cmd":"config.set","pins":{"ir_rx":15,"ir_tx":4,"button":0}}`
- `{"id":3,"cmd":"ir.rx.start","carrier_hz":38000}`
- `{"id":4,"cmd":"ir.rx.stop"}`
- `{"id":5,"cmd":"ir.tx","carrier_hz":38000,"repeats":1,"raw_us":[9000,-4500,...]}`
- `{"id":6,"cmd":"slot.save","slot":1,"name":"IR Toggle","kind":"ir","trigger":"button","carrier_hz":38000,"raw_us":[...]}`
- `{"id":7,"cmd":"slot.delete","slot":1}`
- `{"id":8,"cmd":"slot.run","slot":1}`

Async Events (Deck -> Host):
- `{"ev":"signal","kind":"ir","sig_proto":"NEC","addr":"0x00","cmd_hex":"0x45","carrier_hz":38000,"raw_us":[9000,-4500,...]}`
