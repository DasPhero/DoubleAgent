import type { CyberIconName } from './CyberIcon';

export type DiscoverScenarioId =
  | 'blind-probe'
  | 'ir-optical'
  | 'ir-wire'
  | 'subghz-rx'
  | 'sdr-spectrum'
  | 'bus-tools'
  | 'rfid-nfc'
  | 'wireless-ble';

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
    label: 'BLIND PIN PROBE',
    shortLabel: 'BLIND PROBE',
    icon: 'chart',
    badge: 'UNKNOWN TARGET / PCB',
    recommendedBoards: 'Raspberry Pi Pico (RP2040)',
    requiredPins: [],
    summary: 'Sample up to 8 unknown signal lines simultaneously to identify UART bootlogs, clocks, I2C/SPI buses, or pulsed control pins.',
    safetyWarning: 'STRICTLY 3.3V MAX on RP2040/ESP GPIOs. Check line voltage with a multimeter first and use a 1k/2k voltage divider on 5V targets.',
    buildWiring: () => [
      'Target GND -> Pico GND (common ground is mandatory!)',
      'Target Test Point 0..7 -> Pico GP2..GP9 (CH0..CH7)',
      'Leave unused channels floating or tied to GND to avoid noise',
    ],
    whatToExpect: [
      'Steady square wave (~100 kHz / 1 MHz): Clock line (I2C SCL, SPI SCK, or PWM)',
      'Short asymmetric bursts on boot/key press: UART TX (9600 / 115200 baud) or IR/RF data',
      'Mostly HIGH with brief low pulses: I2C SDA/SCL or 1-Wire open-drain bus',
    ],
    nextStep: 'After capture, switch to 2 ANALYZE to inspect individual channels, run UART/I2C/SPI decoders, or crop a burst into a TX signal.',
    buildWireJson: () =>
      JSON.stringify(
        { id: 1, cmd: 'logic.capture', channels: 8, sample_rate_hz: 1000000, sample_count: 1024, trig_ch: 0, trig_edge: 'any' },
        null,
        2
      ),
  },
  {
    id: 'ir-optical',
    label: 'IR OPTICAL (38 KHZ)',
    shortLabel: 'IR OPTICAL',
    icon: 'bolt',
    badge: '38 KHZ INFRARED RX',
    recommendedBoards: 'ESP32 / ESP32-C6 / ESP8266',
    requiredPins: ['ir_rx', 'ir_tx'],
    summary: 'Capture infrared remote commands contactlessly via a demodulating 38 kHz IR receiver and auto-decode NEC, Samsung32, Sony SIRC, or RC5.',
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
    id: 'ir-wire',
    label: 'IR / PIN DIRECT WIRE',
    shortLabel: 'DIRECT WIRE',
    icon: 'serial',
    badge: 'WIRED SIGNAL TAP',
    recommendedBoards: 'Raspberry Pi Pico (RP2040) / ESP32',
    requiredPins: ['ir_rx'],
    summary: 'Clip directly onto an IR remote LED driver pin, button matrix, or control trace to read the exact electrical pulse train without optical interference.',
    safetyWarning: 'Check battery voltage (2x AA = 3.0V is safe; 9V remotes require a voltage divider). Always connect common GND first.',
    buildWiring: (pins, boardId) =>
      boardId === 'pico'
        ? [
            'Remote Battery (-) / GND -> Pico GND',
            'Remote MCU IR-Drive pin (before transistor) -> Pico GP2 (CH0)',
            'Optional: tap directly across IR LED cathode via 10k series resistor',
          ]
        : [
            'Remote Battery (-) / GND -> Board GND',
            `Remote MCU IR-Drive pin (3.3V max) -> ${pinLabel(pins, 'ir_rx', 'IR_RX')}`,
            'Note: if tapping modulated 38 kHz LED directly, use Pico Logic @ 1 MHz to see raw carrier bursts',
          ],
    whatToExpect: [
      'Clean, noise-free digital edges straight from the remote controller IC',
      'If tapped after the 38 kHz oscillator, bursts appear as dense 26 us carrier packets',
      'If tapped on a logic line before modulation, exact baseband marks/spaces appear directly',
    ],
    nextStep: 'Capture the wired pulse train, crop one single keypress in 2 ANALYZE, and save it as a reusable IR/Sub-GHz TX Quickhack.',
    buildWireJson: () =>
      JSON.stringify({ id: 1, cmd: 'logic.capture', channels: 8, sample_rate_hz: 1000000, trig_ch: 0, trig_edge: 'falling' }, null, 2),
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
      `I2C: SDA -> ${pinLabel(pins, 'i2c_sda', 'GP4 / GPIO 21')} · SCL -> ${pinLabel(pins, 'i2c_scl', 'GP5 / GPIO 22')} (4.7k pull-ups)`,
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
      `13.56 MHz PN532 (DIP switches I2C: SEL0=1, SEL1=0): SDA -> ${pinLabel(pins, 'i2c_sda', 'GPIO 21/GP4')} · SCL -> ${pinLabel(pins, 'i2c_scl', 'GPIO 22/GP5')}`,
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
];

export function getDiscoverScenario(id: DiscoverScenarioId): DiscoverScenarioDef {
  return DISCOVER_SCENARIOS.find((s) => s.id === id) || DISCOVER_SCENARIOS[0];
}
