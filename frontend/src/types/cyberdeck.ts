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
