// Shared model for the Cyberdeck views (F-50): bound-API surface, UI constants,
// signal-kind helpers and the quickhack draft form.
import type { CyberIconName } from './CyberIcon';
import { getWailsApp } from './cyberdeckHooks';
import type { DiscoverScenarioId } from './cyberdeckFieldGuides';
import type {
  BoardPinoutProfile,
  BoardSpec,
  DeckDeviceInfo,
  ForgeProtocolRequest,
  MultiSignalBitMatrix,
  PinValidationIssue,
  PulseDiffResult,
  QuickhackCodeBundle,
  QuickhackItem,
  SignalBitDiffResult,
  SignalCapture,
  SignalDecodedData,
  SignalImportOptions,
  SignalImportResult,
  SignalKind,
  SignalStructureAnalysis,
  SignalTimingStats,
} from '../types/cyberdeck';

export interface SerialPortOption {
  port: string;
  description: string;
  deviceType: string;
  isUsb: boolean;
  isConnected?: boolean;
}

export interface CyberdeckWailsApi {
  ListSerialPorts?: () => Promise<SerialPortOption[]>;
  ListCyberdeckBoards?: () => Promise<BoardSpec[]>;
  GetCyberdeckStatus?: () => Promise<DeckDeviceInfo>;
  ConnectCyberdeck?: (port: string, baudRate: number) => Promise<DeckDeviceInfo>;
  ConnectCyberdeckSimulator?: (boardId: string) => Promise<DeckDeviceInfo>;
  DisconnectCyberdeck?: () => Promise<void>;
  ValidateCyberdeckPinout?: (
    boardId: string,
    pins: Record<string, number>
  ) => Promise<PinValidationIssue[]>;
  ApplyCyberdeckPinout?: (pins: Record<string, number>) => Promise<DeckDeviceInfo>;
  StartCyberdeckCapture?: (kind: string, params: Record<string, string>) => Promise<void>;
  StopCyberdeckCapture?: () => Promise<void>;
  ReplayCyberdeckCapture?: (capture: SignalCapture, repeats: number) => Promise<void>;
  UploadCyberdeckSlot?: (slot: number, qh: QuickhackItem) => Promise<DeckDeviceInfo>;
  DeleteCyberdeckSlot?: (slot: number) => Promise<DeckDeviceInfo>;
  TriggerCyberdeckSlot?: (slot: number) => Promise<void>;
  ListCyberdeckRecentCaptures?: () => Promise<SignalCapture[]>;
  DiffCyberdeckCaptures?: (a: SignalCapture, b: SignalCapture) => Promise<PulseDiffResult>;
  GenerateCyberdeckCode?: (
    qh: QuickhackItem,
    boardId: string,
    pins: Record<string, number>
  ) => Promise<QuickhackCodeBundle>;
  SimulateCyberdeckIRCapture?: (addrHex: string, cmdHex: string) => Promise<SignalCapture>;
  ListQuickhacks?: () => Promise<QuickhackItem[]>;
  SaveQuickhack?: (qh: QuickhackItem) => Promise<QuickhackItem>;
  DeleteQuickhack?: (id: string) => Promise<void>;
  ListDeckPinoutProfiles?: () => Promise<BoardPinoutProfile[]>;
  SaveDeckPinoutProfile?: (profile: BoardPinoutProfile) => Promise<BoardPinoutProfile>;
  DeleteDeckPinoutProfile?: (id: string) => Promise<void>;
  ExportQuickhackCodeToFile?: (defaultName: string, content: string) => Promise<string>;
  ImportFlipperSubFile?: (raw: string) => Promise<SignalCapture>;
  TrimCyberdeckCapture?: (cap: SignalCapture, startIdx: number, endIdx: number) => Promise<SignalCapture>;
  AutoTrimCyberdeckCapture?: (cap: SignalCapture) => Promise<SignalCapture>;
  ForgeCyberdeckProtocolSignal?: (req: ForgeProtocolRequest) => Promise<SignalCapture>;
  AnalyzeCyberdeckSignalStats?: (cap: SignalCapture) => Promise<SignalTimingStats>;
  DecodeCyberdeckSignalData?: (
    cap: SignalCapture,
    lsbFirst: boolean,
    invertBits: boolean
  ) => Promise<SignalDecodedData>;
  TransformCyberdeckSignal?: (
    cap: SignalCapture,
    action: string,
    targetKind: string,
    freqMHz: number,
    modulation: string
  ) => Promise<SignalCapture>;
  AnalyzeCyberdeckSignalStructure?: (
    cap: SignalCapture,
    lsbFirst: boolean,
    invertBits: boolean
  ) => Promise<SignalStructureAnalysis>;
  IsolateCyberdeckSignalFrame?: (
    cap: SignalCapture,
    frameIdx: number,
    lsbFirst: boolean,
    invertBits: boolean
  ) => Promise<SignalCapture>;
  ExtractCyberdeckUniqueFrames?: (
    cap: SignalCapture,
    lsbFirst: boolean,
    invertBits: boolean
  ) => Promise<SignalCapture[]>;
  DiffCyberdeckSignalBits?: (
    capA: SignalCapture,
    capB: SignalCapture,
    lsbFirst: boolean,
    invertBits: boolean
  ) => Promise<SignalBitDiffResult>;
  BuildCyberdeckBitMatrix?: (
    captures: SignalCapture[],
    lsbFirst: boolean,
    invertBits: boolean
  ) => Promise<MultiSignalBitMatrix>;
  ImportCyberdeckSignalFile?: (
    raw: string,
    opts: SignalImportOptions
  ) => Promise<SignalImportResult>;
  LoadCyberdeckDemoSignal?: (preset: string) => Promise<SignalImportResult>;
}

export function getCyberdeckApi(): CyberdeckWailsApi | undefined {
  return getWailsApp<CyberdeckWailsApi>();
}



export type MainMode = 'quickhacks' | 'discover' | 'analyze' | 'forge';

export const SIGNAL_KIND_FILTERS: Array<{ id: 'all' | SignalKind; label: string }> = [
  { id: 'all', label: 'ALL' },
  { id: 'ir', label: 'IR' },
  { id: 'subghz', label: 'SUB-GHZ' },
  { id: 'logic', label: 'LOGIC' },
  { id: 'bus', label: 'BUS' },
  { id: 'rfid', label: 'RFID' },
  { id: 'nfc', label: 'NFC' },
  { id: 'ble', label: 'BLE' },
  { id: 'wifi', label: 'WI-FI' },
  { id: 'zigbee', label: '802.15.4' },
];

export const SUBGHZ_FREQ_PRESETS = [
  { label: '315 MHz', mhz: 315.0 },
  { label: '433.92 MHz', mhz: 433.92 },
  { label: '868.35 MHz', mhz: 868.35 },
  { label: '915 MHz', mhz: 915.0 },
];

export function kindToIcon(kind: SignalKind): CyberIconName {
  switch (kind) {
    case 'ir':
      return 'bolt';
    case 'subghz':
      return 'wave';
    case 'logic':
      return 'chart';
    case 'bus':
      return 'serial';
    case 'rfid':
    case 'nfc':
      return 'key';
    case 'ble':
      return 'broadcast';
    case 'wifi':
    case 'zigbee':
      return 'radar';
    case 'hid':
      return 'keyboard';
    default:
      return 'target';
  }
}

export function kindToDiscoverScenario(kind: SignalKind): DiscoverScenarioId {
  switch (kind) {
    case 'ir':
      return 'ir-optical';
    case 'subghz':
      return 'subghz-rx';
    case 'logic':
      return 'blind-probe';
    case 'bus':
    case 'hid':
      return 'bus-tools';
    case 'rfid':
    case 'nfc':
      return 'rfid-nfc';
    case 'wifi':
    case 'ble':
    case 'zigbee':
      return 'wireless-ble';
    default:
      return 'blind-probe';
  }
}

export interface QuickhackDraftForm {
  id: string;
  name: string;
  kind: SignalKind;
  direction: 'tx' | 'rx';
  freqMHz: string;
  modulation: string;
  description: string;
  howItWorks: string;
  setupNotes: string;
  requiredPinsCsv: string;
  attachActiveCapture: boolean;
}

export function emptyDraftForm(kind: SignalKind = 'ir', attachCapture = false): QuickhackDraftForm {
  return {
    id: '',
    name: '',
    kind,
    direction: 'tx',
    freqMHz: kind === 'subghz' ? '433.92' : '',
    modulation: kind === 'subghz' ? 'OOK' : '',
    description: '',
    howItWorks: '',
    setupNotes: '',
    requiredPinsCsv: kind === 'ir' ? 'ir_tx' : kind === 'subghz' ? 'cc1101_cs, cc1101_gdo0' : '',
    attachActiveCapture: attachCapture,
  };
}
