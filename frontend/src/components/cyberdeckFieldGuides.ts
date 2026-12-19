import type { CyberIconName } from './CyberIcon';

export type DiscoverScenarioId =
  | 'blind-probe'
  | 'ir-optical'
  | 'subghz-rx'
  | 'sdr-spectrum'
  | 'bus-tools'
  | 'rfid-nfc'
  | 'wireless-ble'
  | 'iot-discovery'
  | 'lora-nrf24'
  | 'sd-collector';

export interface DiscoverScenarioDef {
  id: DiscoverScenarioId;
  label: string;
  shortLabel: string;
  icon: CyberIconName;
  badge: string;
  recommendedBoards: string;
  requiredPins: string[];
  summary: string;
  safetyWarning: string;
  buildWiring: (pins: Record<string, number>, boardId: string, freqMHz?: number) => string[];
  whatToExpect: string[];
  nextStep: string;
  buildWireJson: (pins: Record<string, number>, freqMHz: number, modulation: string) => string;
}

const pinLabel = (pins: Record<string, number>, role: string, fallback: string): string => {
  const v = pins[role];
  return typeof v === 'number' && !Number.isNaN(v) ? `GPIO ${v}` : fallback;
};

export const DISCOVER_SCENARIOS: DiscoverScenarioDef[] = [
  {
    id: 'blind-probe',
    label: 'BLIND PIN PROBE (DIRECT WIRE)',
    shortLabel: 'BLIND PROBE',
    icon: 'chart',
    badge: 'DIRECT WIRE / UNKNOWN PCB',
    recommendedBoards: 'Raspberry Pi Pico (RP2040)',
    requiredPins: [],
    summary: 'Clip directly onto up to 8 unknown PCB pins, remote IR LEDs, UART/I2C/SPI traces, or RF data pins to sample raw electrical pulses, auto-fingerprint each line, and run protocol or IR/OOK post-processors.',
    safetyWarning: 'STRICTLY 3.3V MAX on RP2040/ESP GPIOs (2x AA = 3.0V is safe; 5V/9V targets require a voltage divider). Always connect common GND first.',
    buildWiring: () => [
      'Target GND / Battery (-) -> Pico GND (common ground is mandatory!)',
      'Target Test Points / IR LED drive pin / UART TX -> Pico GP2..GP9 (CH0..CH7)',
      'Leave unused channels tied to GND or hide them via HIDE / SOLO after capture',
    ],
    whatToExpect: [
      'Auto Channel Fingerprint flags UART_CANDIDATE (with baud), CARRIER_38KHZ (direct IR LED tap), CLOCK_OR_PWM, and IR_OR_OOK_BURST',
      'Use UART / I2C / SPI decoders for digital buses directly on the waveform',
      'For wired IR LED or RF DATA taps: enable "Demod 38 kHz IR LED" (if modulated) and click EXTRACT CH -> TX SIGNAL to auto-decode NEC/Samsung/Sony/RC5 in 2 ANALYZE',
    ],
    nextStep: 'Solo an active channel, drag T1..T2 to crop one burst, then decode UART/I2C/SPI or click EXTRACT CH -> TX SIGNAL to jump into 2 ANALYZE.',
    buildWireJson: () =>
      JSON.stringify(
        { id: 1, cmd: 'logic.capture', channels: 8, sample_rate_hz: 1000000, sample_count: 1024, trig_ch: 0, trig_edge: 'any' },
        null,
        2
      ),
  },
  {
    id: 'ir-optical',
    label: 'IR SENSOR (38 KHZ OPTICAL)',
    shortLabel: 'IR SENSOR',
    icon: 'bolt',
    badge: '38 KHZ INFRARED RX',
    recommendedBoards: 'ESP32 / ESP32-C6 / ESP8266',
    requiredPins: ['ir_rx', 'ir_tx'],
    summary: 'Capture infrared remote commands contactlessly via a demodulating 38 kHz IR receiver and auto-decode NEC, Samsung32, Sony SIRC, or RC5. (To tap an IR LED directly by wire instead, use BLIND PROBE.)',
    safetyWarning: 'Verify receiver pinout (VS1838B vs TSOP4838 differ!) before powering 3.3V so the sensor does not overheat.',
    buildWiring: (pins) => [
      `VS1838B / TSOP4838 OUT -> ${pinLabel(pins, 'ir_rx', 'IR_RX (GPIO 15)')}`,
      'Sensor VCC -> 3.3V · Sensor GND -> GND',
      `For TX replay: 940 nm IR LED (+ 100-220 ohm / NPN) -> ${pinLabel(pins, 'ir_tx', 'IR_TX (GPIO 4)')}`,
    ],
    whatToExpect: [
      'NEC frames start with ~9000 us mark + ~4500 us space (67 pulses total)',
      'Samsung32 starts with ~4500/4500 us; Sony SIRC starts with ~2400/600 us',
      'Unknown AC/proprietary remotes stay intact as exact raw microsecond timings for 1:1 replay',
    ],
    nextStep: 'Trim leading/trailing noise in 2 ANALYZE, verify replay, then save to Quickhacks or upload to a standalone Flash Slot.',
    buildWireJson: () => JSON.stringify({ id: 1, cmd: 'ir.rx.start', carrier_hz: 38000 }, null, 2),
  },
  {
    id: 'subghz-rx',
    label: 'SUB-GHZ RX (CC1101)',
    shortLabel: 'SUB-GHZ',
    icon: 'wave',
    badge: '315 / 433 / 868 / 915 MHZ',
    recommendedBoards: 'ESP32 / ESP32-C6 / ESP8266',
    requiredPins: ['cc1101_cs', 'cc1101_gdo0', 'spi_sck', 'spi_miso', 'spi_mosi'],
    summary: 'Receive static-code Sub-GHz OOK/ASK or 2-FSK frames directly on CC1101 with RSSI telemetry and automatic EV1527/PT2262 decoding.',
    safetyWarning: 'CC1101 IS STRICTLY 3.3V! Connecting VCC to 5V destroys the chip immediately. Always attach an antenna before TX.',
    buildWiring: (pins, _boardId, freqMHz = 433.92) => {
      const antCm = freqMHz > 700 ? '8.6 cm (868/915 MHz)' : freqMHz < 360 ? '23.8 cm (315 MHz)' : '17.3 cm (433.92 MHz)';
      return [
        `CC1101 CSN -> ${pinLabel(pins, 'cc1101_cs', 'GPIO 5')} · GDO0 -> ${pinLabel(pins, 'cc1101_gdo0', 'GPIO 2')}`,
        `SPI SCK -> ${pinLabel(pins, 'spi_sck', 'GPIO 18')} · MISO -> ${pinLabel(pins, 'spi_miso', 'GPIO 19')} · MOSI -> ${pinLabel(pins, 'spi_mosi', 'GPIO 23')}`,
        `VCC -> 3.3V ONLY · GND -> GND · Quarter-wave wire antenna: ~${antCm}`,
      ];
    },
    whatToExpect: [
      'EV1527 / PT2262 fixed-code remotes auto-decode to 20-bit Address + 4-bit Key',
      'Proprietary OOK/2-FSK remotes record exact microsecond pulses for 1:1 CC1101 replay',
      'If unsure about the exact frequency, use RF SPECTRUM (RTL-SDR) first to find the carrier',
    ],
    nextStep: 'Trim idle noise in 2 ANALYZE, verify on RTL-SDR or target device, and save as a Quickhack or standalone Flash Slot.',
    buildWireJson: (_pins, freqMHz, mod) =>
      JSON.stringify({ id: 1, cmd: 'subghz.rx.start', freq_mhz: freqMHz, modulation: mod }, null, 2),
  },
  {
    id: 'sdr-spectrum',
    label: 'RF SPECTRUM (RTL-SDR)',
    shortLabel: 'SDR SPECTRUM',
    icon: 'radar',
    badge: '24 MHZ - 1.7 GHZ WIDEBAND',
    recommendedBoards: 'USB RTL-SDR on Host or Remote Daemon',
    requiredPins: [],
    summary: 'Discover unknown Sub-GHz carrier frequencies via stepped Range Sweep, view live FFT + Waterfall, decode sensors via rtl_433, or extract OOK pulses straight into Analyze.',
    safetyWarning: 'RTL-SDR is receive-only (24 MHz - 1.7 GHz, ~2.048 MHz live span). It cannot receive 2.4/5 GHz Wi-Fi. Keep high-power TX antennas at least 30 cm away.',
    buildWiring: () => [
      'Plug RTL-SDR (RTL2832U) into Host USB or Remote Linux Daemon USB',
      'Windows: install WinUSB driver via Zadig once; Linux: blacklist dvb_usb_rtl28xxu if busy',
      'Extend telescoping dipole (~17 cm per leg for 433 MHz, ~8.5 cm for 868 MHz)',
    ],
    whatToExpect: [
      'Click an ISM preset (315/433.92/868.35/915) to sync both Center MHz and Sweep Start/Stop',
      'Use RUN RANGE SWEEP when the exact frequency is unknown; click any TOP CARRIER pill to tune',
      'Click a live spike and press EXTRACT OOK PULSES to transfer raw timings directly to 2 ANALYZE',
    ],
    nextStep: 'Once OOK pulses are extracted, crop & decode them in 2 ANALYZE and replay via CC1101.',
    buildWireJson: (_pins, freqMHz) =>
      JSON.stringify({ source: 'rtl_sdr', center_freq_mhz: freqMHz, sample_rate_hz: 2048000, fft_size: 512 }, null, 2),
  },
  {
    id: 'bus-tools',
    label: 'BUS (I2C / SPI / UART)',
    shortLabel: 'BUS TOOLS',
    icon: 'terminal',
    badge: 'HARDWARE INTERFACES',
    recommendedBoards: 'Raspberry Pi Pico / ESP32',
    requiredPins: ['i2c_sda', 'i2c_scl', 'spi_sck', 'spi_miso', 'spi_mosi'],
    summary: 'Scan unknown PCBs for 7-bit I2C chips, read/write I2C registers, transfer SPI flash hex (0x9F/0x05/0x03), run raw UART commands, or toggle GPIO/PWM.',
    safetyWarning: 'Match target logic voltage (3.3V only!). Disconnect target main power before clipping onto SPI flash chips if back-powering occurs.',
    buildWiring: (pins) => [
      `I2C: SDA -> ${pinLabel(pins, 'i2c_sda', 'GP26 / GPIO 21')} · SCL -> ${pinLabel(pins, 'i2c_scl', 'GP27 / GPIO 22')} (4.7k pull-ups)`,
      `SPI: SCK -> ${pinLabel(pins, 'spi_sck', 'GP18')} · MOSI -> ${pinLabel(pins, 'spi_mosi', 'GP19')} · MISO -> ${pinLabel(pins, 'spi_miso', 'GP16')}`,
      'UART: Connect Target TX -> Deck RX and Target RX -> Deck TX with common GND',
    ],
    whatToExpect: [
      'I2C Scan lists every responding chip (0x24 PN532, 0x3C OLED, 0x50 EEPROM, 0x76 BME280) — click any chip pill for Register R/W',
      'SPI 9F 00 00 00 returns manufacturer + capacity (e.g. EF 40 16 = Winbond W25Q32 4 MB)',
      'For USB-HID DuckyScript payloads, open 3 FORGE -> USB-HID DUCKYSCRIPT',
    ],
    nextStep: 'Inspect captured frames in 2 ANALYZE or build payloads & DuckyScripts in 3 FORGE.',
    buildWireJson: () => JSON.stringify({ id: 1, cmd: 'bus.i2c.scan', clock_hz: 100000 }, null, 2),
  },
  {
    id: 'rfid-nfc',
    label: 'RFID / NFC (125K & 13.56M)',
    shortLabel: 'RFID / NFC',
    icon: 'key',
    badge: 'EM4100 · NTAG · MIFARE',
    recommendedBoards: 'ESP32 / ESP32-C6 / Pi Pico',
    requiredPins: ['rfid_rx', 'i2c_sda', 'i2c_scl'],
    summary: 'Read 125 kHz EM4100 badges (RDM6300), write T5577 blanks, inspect/write 13.56 MHz NTAG21x NDEF, dump MIFARE Classic 1K/4K sectors, and clone BCC-verified Magic Card Block 0.',
    safetyWarning: 'RDM6300 needs 5V power -> use a 1k/2k resistor divider on RDM6300 TX before wiring to 3.3V ESP32/Pico RX! Magic Card Block 0 writes enforce strict BCC check.',
    buildWiring: (pins) => [
      `125 kHz RDM6300 TX -> ${pinLabel(pins, 'rfid_rx', 'GPIO 16 / GP1')} (9600 baud, read-only)`,
      `13.56 MHz PN532 (DIP switches I2C: SEL0=1, SEL1=0): SDA -> ${pinLabel(pins, 'i2c_sda', 'GPIO 21/GP26')} · SCL -> ${pinLabel(pins, 'i2c_scl', 'GPIO 22/GP27')}`,
      'Writing 125 kHz requires a T5577 R/W module; cloning MIFARE UID requires a Gen2 CUID or Gen1A Magic Card',
    ],
    whatToExpect: [
      'EM4100 returns 5-byte UID + Facility/Card ID + XOR checksum verification',
      'PN532 identifies NTAG21x vs MIFARE Classic 1K/4K via ATQA/SAK and decodes NDEF URI/Text',
      'MIFARE Dump probes default + custom 6-byte keys across all 16 sectors and pre-fills Block 0',
    ],
    nextStep: 'Back up tag dumps into Vault Quickhacks or export annotated dumps to Evidence Vault.',
    buildWireJson: () => JSON.stringify({ id: 1, cmd: 'nfc.read', timeout_ms: 5000 }, null, 2),
  },
  {
    id: 'wireless-ble',
    label: 'WIRELESS / BLE / 802.15.4',
    shortLabel: 'WIRELESS / BLE',
    icon: 'broadcast',
    badge: 'WI-FI · BLE · ZIGBEE',
    recommendedBoards: 'ESP32 / ESP32-C6 · Linux ALFA Adapter',
    requiredPins: [],
    summary: 'Run 2.4/5 GHz Wi-Fi security posture audits (WPA3, 802.11w PMF, WPS), inspect & save BLE GATT characteristics, and sweep ESP32-C6 IEEE 802.15.4 Zigbee/Thread channels.',
    safetyWarning: 'ESP32/ESP32-C6 only cover 2.4 GHz. For 5 GHz dual-band Wi-Fi audits, use a Linux USB adapter (e.g., ALFA AWUS036ACHM) locally or over Remote Daemon.',
    buildWiring: () => [
      '2.4 GHz Wi-Fi & BLE: built into ESP32 / ESP32-C6 (zero external wiring)',
      'IEEE 802.15.4 Zigbee/Thread: requires ESP32-C6 (or SIM: ESP32C6)',
      'Dual-band 2.4 + 5 GHz Wi-Fi: attach ALFA AWUS036ACHM to Linux host or Remote Daemon VM/Pi',
    ],
    whatToExpect: [
      'Wi-Fi Audit grades every AP by encryption, 802.11w PMF, and WPS with Markdown Evidence export',
      'BLE Explorer enumerates readable/writable GATT services and lets you save writes as Quickhacks',
      'Zigbee scan maps per-channel RF energy (dBm) and active PAN beacons across channels 11..26',
    ],
    nextStep: 'Save discovered BLE GATT control commands as Quickhacks or export Wi-Fi reports to Evidence.',
    buildWireJson: () => JSON.stringify({ id: 1, cmd: 'wifi.scan' }, null, 2),
  },
  {
    id: 'iot-discovery',
    label: 'PASSIVE LAN / IOT RADAR',
    shortLabel: 'IOT RADAR',
    icon: 'globe',
    badge: 'ONVIF · RTSP · MDNS · SSDP · MQTT',
    recommendedBoards: 'Host Network Interface or Remote Daemon',
    requiredPins: [],
    summary: 'Discover IP cameras (ONVIF/RTSP), MQTT brokers, UPnP/SSDP bridges, ESPHome/HomeKit nodes, and smart-home hubs passively on the local LAN (or on a remote network when attached via Remote Daemon).',
    safetyWarning: 'Multicast discovery probes stay strictly within the local L2 broadcast domain (TTL 1). Authorized networks only.',
    buildWiring: () => [
      'No microcontroller required: runs directly from Go on your active LAN interface',
      'Attach to a Remote Daemon host to run LAN discovery directly inside a target VLAN/drop-box',
      'Use RUN SIM DEMO to explore IP Camera (ONVIF/RTSP), MQTT, Hue Bridge, and BLE Beacon parsing offline',
    ],
    whatToExpect: [
      'ONVIF WS-Discovery (UDP 3702) finds IP cameras and infers rtsp://<ip>:554/stream1 & ONVIF SOAP URLs',
      'mDNS (UDP 5353) reveals _rtsp._tcp, _mqtt._tcp, _esphome._tcp, _hap._tcp, and _http._tcp services',
      'SSDP/UPnP (UDP 1900) uncovers smart-home bridges, NAS boxes, routers, and XML description URLs',
    ],
    nextStep: 'Copy discovered ONVIF/HTTP URLs into API Tester, test RTSP endpoints, or export findings straight into Evidence Vault.',
    buildWireJson: () => JSON.stringify({ discovery: ['ssdp:1900', 'onvif:3702', 'mdns:5353'], timeout_s: 3 }, null, 2),
  },
  {
    id: 'lora-nrf24',
    label: 'LORA · NRF24 · SMART METERS',
    shortLabel: 'LORA / NRF24',
    icon: 'broadcast',
    badge: 'SX1276 · NRF24L01+ · WM-BUS',
    recommendedBoards: 'Pi Pico / ESP32 (+ SX1276/SX1262 or nRF24L01+) · RTL-SDR',
    requiredPins: ['spi_sck', 'spi_miso', 'spi_mosi', 'lora_cs', 'lora_rst', 'nrf24_ce', 'nrf24_csn'],
    summary: 'Inspect 868 MHz Wireless M-Bus Smart-Meters, dissect & transmit LoRa/LoRaWAN/Meshtastic frames (SX1276/SX1262), and scan 2.4 GHz Nordic Enhanced ShockBurst devices (nRF24L01+).',
    safetyWarning: 'BOTH SX1276/SX1262 AND nRF24L01+ ARE STRICTLY 3.3V! Always attach a matched antenna to LoRa before TX to protect the PA.',
    buildWiring: (pins) => [
      `Shared SPI: SCK -> ${pinLabel(pins, 'spi_sck', 'SCK')} · MISO -> ${pinLabel(pins, 'spi_miso', 'MISO')} · MOSI -> ${pinLabel(pins, 'spi_mosi', 'MOSI')}`,
      `LoRa SX1276/RFM95: NSS/CS -> ${pinLabel(pins, 'lora_cs', 'LORA_CS')} · RST -> ${pinLabel(pins, 'lora_rst', 'LORA_RST')} · DIO0 -> ${pinLabel(pins, 'lora_dio0', 'LORA_DIO0')} · 3.3V ONLY`,
      `nRF24L01+: CE -> ${pinLabel(pins, 'nrf24_ce', 'NRF24_CE')} · CSN -> ${pinLabel(pins, 'nrf24_csn', 'NRF24_CSN')} · 3.3V (+ 10 uF decoup cap recommended)`,
      'Smart-Meters (868.95 MHz wM-Bus): receive via RTL-SDR / rtl_433 or paste raw wM-Bus hex directly into the dissector',
    ],
    whatToExpect: [
      'wM-Bus Dissector decodes Manufacturer (Kamstrup, Techem, Diehl, Izar), 8-digit Serial, Encryption Mode, and cleartext readings',
      'LoRaWAN Dissector extracts MType, DevAddr, FCnt, FPort, MIC, Meshtastic headers, and Semtech SF7-SF12 airtime',
      'nRF24L01+ sweeps 126 channels (2400..2525 MHz), computes CRC-16-CCITT, and flags Logitech/Microsoft 2.4 GHz HID frames',
    ],
    nextStep: 'Run in Simulator to test all 3 dissectors immediately, or attach an SX1276 / nRF24L01+ SPI module for live RF ops.',
    buildWireJson: () => JSON.stringify({ id: 1, cmd: 'lora.rx', freq_mhz: 868.1, sf: 7, bw_khz: 125, sync_word: '0x34' }, null, 2),
  },
  {
    id: 'sd-collector',
    label: 'AUTONOMOUS SD COLLECTOR (FIELD RECORDER)',
    shortLabel: 'SD COLLECTOR',
    icon: 'record',
    badge: 'PC-FREE MICROSD LOGGING',
    recommendedBoards: 'ESP32-C6 / ESP32 (+ 3.3V SPI MicroSD)',
    requiredPins: ['spi_sck', 'spi_miso', 'spi_mosi', 'sd_cs'],
    summary: 'Configure autonomous powerbank field logging to FAT32 MicroSD (Sub-GHz .sub bursts split by frequency & silence gap, IR .sub, LoRa/RFID/Wi-Fi JSONL), then browse and import sessions straight into 2 ANALYZE.',
    safetyWarning: 'Every SPI CS line (CC1101, LoRa, MicroSD) MUST have a 10 kOhm pull-up to 3.3V so modules do not clash on boot. Use a 3.3V MicroSD module.',
    buildWiring: (pins) => [
      `Shared SPI: SCK -> ${pinLabel(pins, 'spi_sck', 'GPIO 21')} · MOSI -> ${pinLabel(pins, 'spi_mosi', 'GPIO 19')} · MISO -> ${pinLabel(pins, 'spi_miso', 'GPIO 20')}`,
      `MicroSD CS -> ${pinLabel(pins, 'sd_cs', 'GPIO 23 (or 22 in Cyberbox)')} + 10 kOhm pull-up to 3.3V · VCC -> 3.3V`,
      'Powerbank field run: unplug USB data or hold BOOT 3s -> firmware creates /captures/session_NNN/ automatically',
    ],
    whatToExpect: [
      'Sub-GHz bursts above RSSI squelch split automatically on silence gaps into Flipper-compatible .sub files per frequency',
      'IR bursts save to /ir/*.sub; LoRa, RFID/NFC, and passive Wi-Fi surveys append deduplicated JSONL records',
      'Reconnect USB and click IMPORT -> ANALYZE on any .sub file to decode, bit-diff, and forge replay signals',
    ],
    nextStep: 'Save your /collector.json profile, run an autonomous field capture, then import sessions into 2 ANALYZE or export JSONL logs to Evidence.',
    buildWireJson: () => JSON.stringify({ id: 1, cmd: 'collector.status' }, null, 2),
  },
];

export function getDiscoverScenario(id: DiscoverScenarioId): DiscoverScenarioDef {
  return DISCOVER_SCENARIOS.find((s) => s.id === id) || DISCOVER_SCENARIOS[0];
}
