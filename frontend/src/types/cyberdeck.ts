export type SignalKind =
  | 'ir'
  | 'subghz'
  | 'rfid'
  | 'nfc'
  | 'ble'
  | 'wifi'
  | 'zigbee'
  | 'logic'
  | 'bus'
  | 'hid';

export interface BoardSpec {
  id: string;
  name: string;
  architecture: string;
  logicVoltage: string;
  flashSummary: string;
  flashMethod: 'slip' | 'uf2' | string;
  flashNotes: string;
  slotCapacity: number;
  minGpio: number;
  maxGpio: number;
  inputOnlyPins?: number[];
  reservedPins?: number[];
  strappingPins?: number[];
  supportedModules: string[];
  defaultPins: Record<string, number>;
}

export interface BoardPinoutProfile {
  id: string;
  name: string;
  boardId: string;
  pins: Record<string, number>;
  updatedAt?: string;
}

export interface PinValidationIssue {
  role: string;
  pin: number;
  severity: 'error' | 'warning' | 'info' | string;
  message: string;
}

export interface SignalCapture {
  id: string;
  kind: SignalKind;
  name: string;
  capturedAt: string;
  boardId?: string;
  source?: string;
  protocol?: string;
  address?: string;
  command?: string;
  rawHex?: string;
  carrierHz?: number;
  frequencyMHz?: number;
  modulation?: string;
  rssi?: number;
  rawTimingsUs?: number[];
  durationMs?: number;
  pulseCount?: number;
  metadata?: Record<string, string>;
}

export interface PulseDiffResult {
  pulseCountA: number;
  pulseCountB: number;
  durationDeltaMs: number;
  maxDeviationUs: number;
  avgDeviationUs: number;
  matchPercent: number;
  protocolMatches: boolean;
  summary: string;
}

export interface QuickhackItem {
  id: string;
  name: string;
  kind: SignalKind;
  category: string;
  builtIn?: boolean;
  description: string;
  howItWorks: string;
  setupNotes?: string;
  requiredModules?: string[];
  requiredPins?: string[];
  action: 'capture' | 'replay' | 'scan' | 'inspect' | 'audit' | string;
  activeTx?: boolean;
  deckSlot?: number;
  triggerMode?: 'manual' | 'button' | 'boot' | 'interval' | string;
  intervalSec?: number;
  capture?: SignalCapture | null;
  parameters?: Record<string, string>;
  tags?: string[];
  updatedAt?: string;
}

export interface DeckSlotSummary {
  slot: number;
  occupied: boolean;
  name?: string;
  kind?: SignalKind;
  triggerMode?: string;
  intervalSec?: number;
  sizeBytes?: number;
}

export interface DeckDeviceInfo {
  connected: boolean;
  port?: string;
  baudRate?: number;
  boardId?: string;
  boardName?: string;
  firmwareVersion?: string;
  protocolVersion?: string;
  modules?: string[];
  pins?: Record<string, number>;
  slotCapacity: number;
  slots?: DeckSlotSummary[];
  captureActive: boolean;
  captureKind?: SignalKind;
  lastHeartbeat?: string;
  simulated?: boolean;
}

export interface QuickhackCodeBundle {
  bridgeJson: string;
  arduinoIno: string;
  flipperExport: string;
  flipperExt: string;
  rawSummary: string;
}

export interface FirmwareImageInfo {
  id: string;
  name: string;
  boardId: string;
  format: 'bin' | 'uf2' | string;
  filePath: string;
  sizeBytes: number;
  exists: boolean;
  version?: string;
  description?: string;
  offsetHex?: string;
}

export interface FlashTargetInfo {
  boardId: string;
  method: 'uf2' | 'slip' | string;
  portOrMount: string;
  label: string;
  ready: boolean;
  hint?: string;
}

export interface FlashRequest {
  boardId: string;
  method: string;
  portOrMount: string;
  firmwarePath: string;
  baudRate?: number;
  offset?: number;
  useEsptoolFallback?: boolean;
}

export interface FlashProgressEvent {
  stage: string;
  percent: number;
  message: string;
  done: boolean;
  error?: string;
}

export interface SdrToolStatus {
  rtl433Found: boolean;
  rtl433Path?: string;
  rtlSdrFound: boolean;
  rtlSdrPath?: string;
  rtlTcpFound: boolean;
  rtlTcpPath?: string;
  setupHint: string;
}

export interface SdrSpectrumConfig {
  centerFreqMHz: number;
  sampleRateHz: number;
  gainDb: number;
  fftSize: number;
  source: 'rtl_sdr' | 'rtl_tcp' | 'sim' | string;
  tcpAddr?: string;
}

export interface SdrStatus {
  spectrumRunning: boolean;
  rtl433Running: boolean;
  activeConfig: SdrSpectrumConfig;
  rtl433FreqMHz?: number;
  lastError?: string;
}

export interface SdrSpectrumFrame {
  timestamp: string;
  centerFreqMHz: number;
  sampleRateHz: number;
  binsDb: number[];
  peakFreqMHz: number;
  peakDb: number;
  noiseFloorDb: number;
}

export interface SdrExtractRequest {
  centerFreqMHz: number;
  targetFreqMHz: number;
  sampleRateHz: number;
  bandwidthHz?: number;
  durationMs?: number;
  source: string;
  tcpAddr?: string;
}

export interface SdrDecodedPacket {
  id: string;
  timestamp: string;
  model: string;
  protocol?: string;
  frequencyMHz: number;
  modulation?: string;
  rssi?: number;
  summary: string;
  fields?: Record<string, string>;
  rawJson?: string;
  capture?: SignalCapture | null;
}

export interface LogicCaptureRequest {
  channels: number;
  sampleRateHz: number;
  sampleCount: number;
  triggerChannel: number;
  triggerEdge: 'none' | 'rising' | 'falling' | 'any' | string;
}

export interface DecodedBusFrame {
  protocol: string;
  channel: number;
  startSample: number;
  endSample: number;
  label: string;
  hexValue?: string;
  kind?: string;
}

export interface LogicCaptureResult {
  id: string;
  capturedAt: string;
  boardId?: string;
  sampleRateHz: number;
  channelCount: number;
  channelNames?: string[];
  triggerIndex: number;
  durationUs: number;
  samples: number[];
  decodedFrames?: DecodedBusFrame[];
}

export interface BusI2CDevice {
  address: number;
  addressHex: string;
  knownChip?: string;
}

export interface BusI2CScanResult {
  boardId?: string;
  sdaPin: number;
  sclPin: number;
  clockHz: number;
  devices: BusI2CDevice[];
  scannedAt: string;
}

export interface BusOneWireDevice {
  romHex: string;
  familyCode: number;
  familyHex: string;
  serialHex: string;
  knownDevice: string;
  crcOk: boolean;
}

export interface BusOneWireScanResult {
  boardId?: string;
  pin: number;
  devices: BusOneWireDevice[];
  scannedAt: string;
}

export interface BusSpiTransferRequest {
  txHex: string;
  clockHz?: number;
  mode?: number;
  csPin?: number;
}

export interface BusSpiTransferResult {
  txHex: string;
  rxHex: string;
  length: number;
  summary?: string;
}

export interface GpioPinState {
  pin: number;
  mode: 'input' | 'input_pullup' | 'output' | string;
  value: number;
}

export interface PwmConfig {
  pin: number;
  freqHz: number;
  dutyPct: number;
}

export interface HidMacroRequest {
  name: string;
  script: string;
  keyDelayMs?: number;
  confirmArmed: boolean;
}

export interface RfidNfcTag {
  id: string;
  band: 'lf_125k' | 'hf_13m56' | string;
  standard: string;
  uidHex: string;
  atqaHex?: string;
  sakHex?: string;
  facilityCode?: number;
  cardNumber?: number;
  checksumValid: boolean;
  writable: boolean;
  ndefType?: string;
  ndefSummary?: string;
  ndefPayload?: string;
  pagesHex?: string[];
  rawHex?: string;
  readAt?: string;
  boardId?: string;
}

export interface RfidWriteRequest {
  standard: string;
  uidHex: string;
  confirmWrite: boolean;
}

export interface NfcWriteNdefRequest {
  recordType: 'uri' | 'text' | 'raw_hex' | string;
  content: string;
  language?: string;
  confirmWrite: boolean;
}

export interface BleDeviceEntry {
  address: string;
  name: string;
  rssi: number;
  addressType?: string;
  connectable: boolean;
  manufacturer?: string;
  serviceUuids?: string[];
  lastSeen?: string;
  source?: string;
}

export interface BleGattCharacteristic {
  serviceUuid: string;
  charUuid: string;
  knownName?: string;
  properties: string[];
  valueHex?: string;
  valueAscii?: string;
}

export interface BleGattWriteRequest {
  address: string;
  serviceUuid: string;
  charUuid: string;
  valueHex: string;
  confirmWrite: boolean;
}

export interface ZigbeeChannelReport {
  channel: number;
  freqMHz: number;
  energyDbm: number;
  panIds?: string[];
  beaconCount: number;
  protocolHint: string;
}

export interface ZigbeeScanResult {
  boardId?: string;
  scannedAt: string;
  channels: ZigbeeChannelReport[];
  totalBeacons: number;
}

export interface WifiAccessPoint {
  bssid: string;
  ssid: string;
  hidden: boolean;
  channel: number;
  band: string;
  freqMHz: number;
  rssi: number;
  security: string;
  pmf: string;
  wpsEnabled: boolean;
  riskLevel: 'critical' | 'high' | 'medium' | 'low' | 'info' | string;
  auditNotes?: string[];
  source?: string;
}

export interface WifiAuditSummary {
  scannedAt: string;
  source: string;
  interface?: string;
  totalAps: number;
  band24Count: number;
  band5Count: number;
  weakSecurityCount: number;
  pmfProtectedCount: number;
  accessPoints: WifiAccessPoint[];
}

export interface WifiDeauthRequest {
  bssid: string;
  clientMac?: string;
  channel: number;
  count: number;
  reasonCode?: number;
  confirmDeauth: boolean;
}

export interface WifiDeauthResult {
  bssid: string;
  clientMac: string;
  channel: number;
  reasonCode: number;
  framesSent: number;
  broadcast: boolean;
  executedAt: string;
  source: string;
}

export interface WirelessHostStatus {
  linuxHost: boolean;
  iwFound: boolean;
  bluetoothctlFound: boolean;
  wirelessInterfaces: string[];
  bluetoothAdapters: string[];
  setupHint: string;
}

export interface SdrSweepConfig {
  startFreqMHz: number;
  stopFreqMHz: number;
  stepMHz: number;
  sampleRateHz: number;
  source: 'rtl_sdr' | 'rtl_tcp' | 'sim' | string;
  tcpAddr?: string;
}

export interface SdrSweepPoint {
  freqMHz: number;
  peakDb: number;
  noiseDb: number;
  snrDb: number;
}

export interface SdrSweepResult {
  startFreqMHz: number;
  stopFreqMHz: number;
  stepMHz: number;
  source: string;
  points: SdrSweepPoint[];
  topPeaks: SdrSweepPoint[];
  summary: string;
}

export interface MifareSectorDump {
  sector: number;
  keyA?: string;
  keyB?: string;
  access?: string;
  blocks: string[];
  locked?: boolean;
}

export interface MifareDumpResult {
  uid: string;
  atqa: string;
  sak: string;
  cardType: string;
  totalSectors: number;
  unlockedSectors: number;
  keysTested: number;
  sectors: MifareSectorDump[];
  mfdHex: string;
  summary: string;
}

export interface MifareWriteMagicRequest {
  magicType: 'gen2_cuid' | 'gen1a_backdoor' | string;
  block0Hex: string;
  sectorBlocks?: string[];
  confirmWrite: boolean;
}

export interface LogicChannelFingerprint {
  channel: number;
  name: string;
  active: boolean;
  transitions: number;
  dutyPercent: number;
  minPulseUs: number;
  maxPulseUs: number;
  estFreqHz: number;
  likelyType:
    | 'IDLE_HIGH'
    | 'IDLE_LOW'
    | 'CLOCK_OR_PWM'
    | 'CARRIER_38KHZ'
    | 'UART_CANDIDATE'
    | 'IR_OR_OOK_BURST'
    | 'DIGITAL_ACTIVITY'
    | string;
  hint: string;
}

export interface ForgeProtocolRequest {
  protocol: 'NEC' | 'SAMSUNG32' | 'SONY_SIRC12' | 'RC5' | 'EV1527' | string;
  addressHex?: string;
  commandHex?: string;
  codeHex?: string;
  frequencyMHz?: number;
  teUs?: number;
  toggleBit?: boolean;
  name?: string;
}

export interface EncodeMessageRequest {
  carrier: 'subghz_ook' | 'ir_nec_stream' | 'uart_8n1' | 'spi_hex' | 'nfc_ndef' | string;
  input: string;
  inputFormat: 'text' | 'hex' | string;
  frequencyMHz?: number;
  bitUs?: number;
  addressHex?: string;
  ndefType?: 'text' | 'uri' | string;
  name?: string;
}

export interface EncodeMessageResult {
  carrier: string;
  byteCount: number;
  hexPayload: string;
  bitPreview: string;
  summary: string;
  capture?: SignalCapture;
}

export interface MifareBlock0Result {
  uidHex: string;
  bccHex: string;
  sakHex: string;
  atqaHex: string;
  block0Hex: string;
  summary: string;
}

export interface BusI2CXferRequest {
  address: number;
  writeHex?: string;
  readLen: number;
  clockHz?: number;
}

export interface BusI2CXferResult {
  addressHex: string;
  txHex: string;
  rxHex: string;
  rxAscii: string;
  summary: string;
}

export interface BusUartXferRequest {
  txHex?: string;
  txText?: string;
  baudRate?: number;
  timeoutMs?: number;
}

export interface BusUartXferResult {
  baudRate: number;
  txHex: string;
  rxHex: string;
  rxAscii: string;
  summary: string;
}

export interface SignalTimingStats {
  pulseCount: number;
  durationMs: number;
  markCount: number;
  spaceCount: number;
  markMinUs: number;
  markAvgUs: number;
  markMaxUs: number;
  spaceMinUs: number;
  spaceAvgUs: number;
  spaceMaxUs: number;
  dutyPercent: number;
  estBitrateBps: number;
  has38kHzCarrier: boolean;
  rawPreview: string;
}

export interface SignalDecodedData {
  protocol: string;
  encoding: string;
  bitCount: number;
  bits: string;
  hexBytes: string;
  decimalValues: string;
  asciiText: string;
  addressSummary?: string;
  commandSummary?: string;
  thresholdUs?: number;
  bit0Timing?: string;
  bit1Timing?: string;
  bitPeriodUs?: number;
  headerTiming?: string;
  note?: string;
}

export interface SignalFrameSummary {
  index: number;
  burstIndex: number;
  startPulse: number;
  endPulse: number;
  pulseCount: number;
  repeatCount: number;
  durationMs: number;
  bitCount: number;
  protocol: string;
  encoding: string;
  address?: string;
  command?: string;
  hexBytes: string;
  bits: string;
  preambleInfo: string;
  syncGapUs: number;
  unitTimeUs: number;
  isRepeatStub?: boolean;
}

export interface SignalStructureAnalysis {
  totalPulses: number;
  totalBursts: number;
  totalFrames: number;
  uniqueFrameCount: number;
  unitTimeUs: number;
  encodingHint: string;
  preambleSummary: string;
  syncGapUs: number;
  bestFrameIndex: number;
  frames: SignalFrameSummary[];
  summary: string;
}

export interface SignalBitRange {
  startBit: number;
  endBit: number;
  length: number;
  changed: boolean;
  bitsA: string;
  bitsB?: string;
  hexA?: string;
  hexB?: string;
  hint: string;
}

export interface SignalBitDiffResult {
  labelA: string;
  labelB: string;
  bitCountA: number;
  bitCountB: number;
  comparedBits: number;
  changedBitCount: number;
  staticBitCount: number;
  similarityPct: number;
  bitsA: string;
  bitsB: string;
  diffMask: string;
  hexA: string;
  hexB: string;
  xorHex: string;
  ranges: SignalBitRange[];
  summary: string;
}

export interface MultiSignalBitRow {
  captureId: string;
  name: string;
  protocol: string;
  bitCount: number;
  bits: string;
  hexBytes: string;
}

export interface MultiSignalBitMatrix {
  bitCount: number;
  changedColumns: string;
  staticCount: number;
  dynamicCount: number;
  staticMaskHex: string;
  dynamicMaskHex: string;
  rollingVerdict?: string;
  rollingNote?: string;
  rows: MultiSignalBitRow[];
  ranges: SignalBitRange[];
  summary: string;
}

export interface SignalImportOptions {
  name?: string;
  kind?: SignalKind;
  frequencyMHz?: number;
  modulation?: string;
  channelIndex?: number;
  invert?: boolean;
  autoSplit?: boolean;
  skipAutoCondition?: boolean;
}

export interface SignalImportResult {
  detectedFormat: string;
  detectedChannels?: string[];
  selectedChannel?: string;
  totalEdges: number;
  burstCount: number;
  autoInverted?: boolean;
  autoDemodulatedHz?: number;
  primaryCapture: SignalCapture;
  captures: SignalCapture[];
  summary: string;
}

export interface WiegandFrame {
  bitLength: number;
  format: string;
  facilityCode: number;
  cardNumber: number;
  rawHex: string;
  rawBits: string;
  parityValid: boolean;
  evenParityOk: boolean;
  oddParityOk: boolean;
  summary: string;
}

export interface WiegandTxRequest {
  bitLength: number;
  facilityCode: number;
  cardNumber: number;
  rawBits?: string;
  pulseUs?: number;
  intervalUs?: number;
}

export interface SmartMeterReading {
  standard: string;
  manufacturer: string;
  serialNumber: string;
  deviceType: string;
  version: number;
  controlField: string;
  accessNumber: number;
  encrypted: boolean;
  encryptionMode: string;
  readings?: string[];
  rawHex: string;
  summary: string;
}

export interface LoRaConfig {
  frequencyMHz: number;
  spreadingFactor: number;
  bandwidthKHz: number;
  codingRate: number;
  syncWordHex: string;
  txPowerDbm?: number;
}

export interface LoRaAirtimeResult {
  symbolMs: number;
  preambleMs: number;
  payloadMs: number;
  totalMs: number;
  estBitrateBps: number;
  summary: string;
}

export interface LoRaPacket {
  receivedAt: string;
  frequencyMHz: number;
  rssi: number;
  snr: number;
  protocol: string;
  mtype: string;
  devAddr?: string;
  fcnt?: number;
  fport?: number;
  adr?: boolean;
  ack?: boolean;
  mic?: string;
  payloadHex: string;
  payloadAscii?: string;
  rawHex: string;
  securityNote?: string;
  summary: string;
}

export interface LoRaTxRequest {
  config: LoRaConfig;
  payloadHex?: string;
  payloadText?: string;
}

export interface Nrf24ChannelActivity {
  channel: number;
  freqMHz: number;
  energyHits: number;
  addresses?: string[];
}

export interface Nrf24Packet {
  receivedAt: string;
  channel: number;
  freqMHz: number;
  addressHex: string;
  dataRate: string;
  payloadHex: string;
  payloadAscii: string;
  crc16Hex: string;
  deviceHint: string;
  summary: string;
}

export interface Nrf24ScanResult {
  scannedAt: string;
  boardId?: string;
  activeChannels: Nrf24ChannelActivity[];
  detectedDevices: Nrf24Packet[];
  summary: string;
}

export interface Nrf24TxRequest {
  channel: number;
  addressHex: string;
  dataRate: string;
  payloadHex?: string;
  payloadText?: string;
}

export interface PassiveIotDevice {
  id: string;
  protocol: string;
  name: string;
  ip?: string;
  port?: number;
  category: string;
  vendor?: string;
  endpoints?: string[];
  details?: string;
  securityHints?: string[];
  discoveredAt: string;
}

export interface PassiveIotDiscoveryResult {
  scannedAt: string;
  source: string;
  durationMs: number;
  cameraCount: number;
  smartIotCount: number;
  beaconCount: number;
  devices: PassiveIotDevice[];
  summary: string;
}

export interface CollectorConfig {
  autoStartNoUsbMs: number;
  subGhzEnabled: boolean;
  subGhzFreqsMHz: number[];
  subGhzDwellMs: number;
  subGhzRssiSquelch: number;
  subGhzMinEdges: number;
  subGhzSilenceMs: number;
  subGhzModulation: 'OOK' | '2-FSK' | string;
  irEnabled: boolean;
  loRaEnabled: boolean;
  loRaFreqMHz: number;
  loRaSF: number;
  rfidNfcEnabled: boolean;
  wifiIntervalSec: number;
}

export interface CollectorCounts {
  subghz: number;
  ir: number;
  lora: number;
  rfid: number;
  wifi: number;
}

export interface CollectorStatus {
  supported: boolean;
  active: boolean;
  mode: 'bridge' | 'collector' | string;
  sdMounted: boolean;
  sdCsPin: number;
  freeMB: number;
  totalMB: number;
  activeSession: string;
  counts: CollectorCounts;
  config: CollectorConfig;
  lastError?: string;
}

export interface CollectorSdEntry {
  name: string;
  path: string;
  size: number;
  isDir: boolean;
  category?: string;
}

export interface CollectorImportResult {
  path: string;
  kind: 'signal' | 'jsonl' | 'text' | string;
  captures?: SignalCapture[];
  rawText?: string;
  records: number;
  summary: string;
}
