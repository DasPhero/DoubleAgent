import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CyberIcon } from './CyberIcon';
import { getWailsRuntime, useAsyncValue, useBanner } from './cyberdeckHooks';
import {
  getCyberdeckApi,
  kindToDiscoverScenario,
  type MainMode,
  type QuickhackDraftForm,
  type SerialPortOption,
} from './cyberdeckModel';
import { type BusFramePreset } from './LogicAndBusView';
import { CyberdeckFlashModal } from './CyberdeckFlashModal';
import { CyberdeckPinsPanel } from './CyberdeckPinsPanel';
import { SignalImportPanel } from './SignalImportPanel';
import { CyberdeckFlashSlotsPanel } from './CyberdeckFlashSlotsPanel';
import { CyberdeckCopilotDrawer } from './CyberdeckCopilotDrawer';
import { CyberdeckDiscoverStage } from './CyberdeckDiscoverStage';
import { CyberdeckAnalyzeStage, type CyberdeckAnalysis, type RetargetSettings } from './CyberdeckAnalyzeStage';
import { CyberdeckForgeStage } from './CyberdeckForgeStage';
import { QuickhackLibraryPanel } from './QuickhackLibraryPanel';
import { QuickhackInspectorPanel } from './QuickhackInspectorPanel';
import {
  getDiscoverScenario,
  type DiscoverScenarioId,
} from './cyberdeckFieldGuides';
import type {
  BoardPinoutProfile,
  BoardSpec,
  DeckDeviceInfo,
  MultiSignalBitMatrix,
  PinValidationIssue,
  PulseDiffResult,
  QuickhackCodeBundle,
  QuickhackItem,
  SignalBitDiffResult,
  SignalCapture,
  SignalDecodedData,
  SignalImportResult,
  SignalKind,
  SignalStructureAnalysis,
  SignalTimingStats,
} from '../types/cyberdeck';

export interface CyberdeckViewProps {
  onSaveToEvidence?: (title: string, category: string, content: string) => void;
  onClose?: () => void;
}

export function CyberdeckView({ onSaveToEvidence }: CyberdeckViewProps): React.JSX.Element {
  const [boards, setBoards] = useState<BoardSpec[]>([]);
  const [serialPorts, setSerialPorts] = useState<SerialPortOption[]>([]);
  const [selectedPort, setSelectedPort] = useState<string>('');
  const [selectedSimBoard, setSelectedSimBoard] = useState<string>('esp32');
  const [deckStatus, setDeckStatus] = useState<DeckDeviceInfo>({
    connected: false,
    slotCapacity: 0,
    captureActive: false,
  });

  // Top-level 2-Zone Adaptive Navigation
  const [mainMode, setMainMode] = useState<MainMode>('quickhacks');
  const [discoverScenario, setDiscoverScenario] = useState<DiscoverScenarioId>('ir-optical');
  const [showCopilot, setShowCopilot] = useState<boolean>(true);
  const [copilotTab, setCopilotTab] = useState<'guide' | 'wire' | 'pins'>('guide');

  // Quickhacks & Signal Library state
  const [leftTab, setLeftTab] = useState<'quickhacks' | 'signals'>('quickhacks');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'custom' | 'builtin'>('all');
  const [quickhacks, setQuickhacks] = useState<QuickhackItem[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [kindFilter, setKindFilter] = useState<'all' | SignalKind>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [qhInspectorTab, setQhInspectorTab] = useState<'briefing' | 'code' | 'slots'>('briefing');
  const [editingDraft, setEditingDraft] = useState<QuickhackDraftForm | null>(null);
  const [confirmDeleteQhId, setConfirmDeleteQhId] = useState<string>('');

  // Signal Captures, Analysis & Trim
  const [recentCaptures, setRecentCaptures] = useState<SignalCapture[]>([]);
  const [activeCapture, setActiveCapture] = useState<SignalCapture | null>(null);
  const [compareCaptureId, setCompareCaptureId] = useState<string>('');
  const [trimStartIdx, setTrimStartIdx] = useState<number>(0);
  const [trimEndIdx, setTrimEndIdx] = useState<number>(0);
  const [decodeLsbFirst, setDecodeLsbFirst] = useState<boolean>(false);
  const [decodeInvertBits, setDecodeInvertBits] = useState<boolean>(false);
  const [busPreset, setBusPreset] = useState<BusFramePreset | null>(null);
  const [retargetKind, setRetargetKind] = useState<'ir' | 'subghz'>('ir');
  const [retargetFreqMHz, setRetargetFreqMHz] = useState<number>(433.92);
  const [retargetMod, setRetargetMod] = useState<'OOK' | '2-FSK'>('OOK');

  // Sub-GHz tuning
  const [subGhzFreqMHz, setSubGhzFreqMHz] = useState<number>(433.92);
  const [subGhzModulation, setSubGhzModulation] = useState<'OOK' | '2-FSK'>('OOK');

  // Flash modal, universal CSV/.sub import, demo loader, codegen
  const [showFlashModal, setShowFlashModal] = useState<boolean>(false);
  const [showSubImport, setShowSubImport] = useState<boolean>(false);
  const [demoPreset, setDemoPreset] = useState<string>('433-multibutton');
  const [codeFormat, setCodeFormat] = useState<'bridge' | 'arduino' | 'flipper' | 'raw'>('bridge');
  const [copiedCode, setCopiedCode] = useState<boolean>(false);

  // Pins configurator
  const [pinBoardId, setPinBoardId] = useState<string>('esp32');
  const [pinDraft, setPinDraft] = useState<Record<string, number>>({});
  const [pinProfiles, setPinProfiles] = useState<BoardPinoutProfile[]>([]);
  const [newPinProfileName, setNewPinProfileName] = useState<string>('');
  const [pinAppliedMsg, setPinAppliedMsg] = useState<string>('');

  // Flash slots

  const [banner, setBanner] = useBanner();
  const [busy, setBusy] = useState<boolean>(false);
  const replayBusyRef = useRef<boolean>(false);


  const loadInitialState = useCallback(async () => {
    const api = getCyberdeckApi();
    if (!api) return;
    try {
      const [bList, qList, st, ports, caps, profiles] = await Promise.all([
        api.ListCyberdeckBoards ? api.ListCyberdeckBoards() : Promise.resolve([]),
        api.ListQuickhacks ? api.ListQuickhacks() : Promise.resolve([]),
        api.GetCyberdeckStatus
          ? api.GetCyberdeckStatus()
          : Promise.resolve<DeckDeviceInfo>({ connected: false, slotCapacity: 0, captureActive: false }),
        api.ListSerialPorts ? api.ListSerialPorts() : Promise.resolve([]),
        api.ListCyberdeckRecentCaptures ? api.ListCyberdeckRecentCaptures() : Promise.resolve([]),
        api.ListDeckPinoutProfiles ? api.ListDeckPinoutProfiles() : Promise.resolve([]),
      ]);

      const activePorts = (ports || []).filter((p) => p.isConnected !== false);
      setBoards(bList || []);
      setQuickhacks(qList || []);
      setDeckStatus(st);
      setSerialPorts(activePorts);
      setRecentCaptures(caps || []);
      setPinProfiles(profiles || []);

      setSelectedPort((prev) =>
        prev && activePorts.some((p) => p.port === prev) ? prev : activePorts[0]?.port || ''
      );
      if (qList && qList.length > 0) {
        setSelectedId((prev) => prev || qList[0].id);
      }
      const activeBoardId = st.boardId || (bList && bList[0]?.id) || 'esp32';
      setPinBoardId(activeBoardId);
      const spec = (bList || []).find((b) => b.id === activeBoardId);
      setPinDraft(st.pins && Object.keys(st.pins).length > 0 ? st.pins : spec?.defaultPins || {});
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setBanner({ kind: 'error', text: `Failed to initialize Cyberdeck: ${msg}` });
    }
    // Load once: picking another serial port must not wipe unsaved pin edits.
  }, [setBanner]);

  useEffect(() => {
    void loadInitialState();
  }, [loadInitialState]);

  // Live backend Wails events (works identically locally and over Remote Daemon)
  useEffect(() => {
    const rt = getWailsRuntime();
    if (!rt?.EventsOn) return;
    const offStatus = rt.EventsOn('cyberdeck:status', (payload: unknown) => {
      if (payload && typeof payload === 'object') {
        const next = payload as DeckDeviceInfo;
        setDeckStatus(next);
        if (next.boardId) setPinBoardId(next.boardId);
        if (next.pins && Object.keys(next.pins).length > 0) setPinDraft(next.pins);
      }
    });
    const offSignal = rt.EventsOn('cyberdeck:signal', (payload: unknown) => {
      if (payload && typeof payload === 'object') {
        const cap = payload as SignalCapture;
        rememberCaptures([cap]);
        setActiveCapture(cap);
        setBanner({
          kind: 'success',
          text: `Captured ${cap.protocol || cap.kind.toUpperCase()} signal (${cap.pulseCount ?? 0} pulses).`,
        });
      }
    });
    const offQuickhacks = rt.EventsOn('cyberdeck:quickhacks-updated', () => {
      const api = getCyberdeckApi();
      if (api?.ListQuickhacks) {
        void api.ListQuickhacks().then((list) => setQuickhacks(list || []));
      }
    });
    return () => {
      offStatus?.();
      offSignal?.();
      offQuickhacks?.();
    };
  }, [setBanner]);

  const filteredQuickhacks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return quickhacks.filter((item) => {
      if (sourceFilter === 'custom' && item.builtIn) return false;
      if (sourceFilter === 'builtin' && !item.builtIn) return false;
      if (kindFilter !== 'all' && item.kind !== kindFilter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        (item.tags || []).some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [quickhacks, sourceFilter, kindFilter, searchQuery]);

  const selectedQuickhack = useMemo(() => {
    return (
      filteredQuickhacks.find((q) => q.id === selectedId) ||
      quickhacks.find((q) => q.id === selectedId) ||
      filteredQuickhacks[0] ||
      null
    );
  }, [filteredQuickhacks, quickhacks, selectedId]);

  const displayedCapture = useMemo(() => {
    if (mainMode === 'quickhacks') {
      return selectedQuickhack?.capture || activeCapture || null;
    }
    return activeCapture || selectedQuickhack?.capture || null;
  }, [mainMode, activeCapture, selectedQuickhack]);

  // Reset trim window / retarget defaults whenever the inspected capture changes.
  useEffect(() => {
    const count = displayedCapture?.rawTimingsUs?.length || 0;
    setTrimStartIdx(0);
    setTrimEndIdx(count > 0 ? count - 1 : 0);
    if (!displayedCapture) return;
    setRetargetKind(displayedCapture.kind === 'subghz' ? 'subghz' : 'ir');
    setRetargetFreqMHz(displayedCapture.frequencyMHz || 433.92);
    setRetargetMod(displayedCapture.modulation === '2-FSK' ? '2-FSK' : 'OOK');
  }, [displayedCapture]);

  // Backend-derived analysis. useAsyncValue drops responses for stale inputs, so a
  // slow result for an older capture can never overwrite the current one.
  const pulseCount = displayedCapture?.rawTimingsUs?.length || 0;
  const signalStats = useAsyncValue<SignalTimingStats>(
    () => {
      const api = getCyberdeckApi();
      return displayedCapture && pulseCount > 0 && api?.AnalyzeCyberdeckSignalStats
        ? api.AnalyzeCyberdeckSignalStats(displayedCapture)
        : Promise.reject(new Error('n/a'));
    },
    [displayedCapture],
  );

  const decodedData = useAsyncValue<SignalDecodedData>(
    () => {
      const api = getCyberdeckApi();
      return displayedCapture && pulseCount > 0 && api?.DecodeCyberdeckSignalData
        ? api.DecodeCyberdeckSignalData(displayedCapture, decodeLsbFirst, decodeInvertBits)
        : Promise.reject(new Error('n/a'));
    },
    [displayedCapture, decodeLsbFirst, decodeInvertBits],
  );

  const signalStructure = useAsyncValue<SignalStructureAnalysis>(
    () => {
      const api = getCyberdeckApi();
      return displayedCapture && pulseCount >= 4 && api?.AnalyzeCyberdeckSignalStructure
        ? api.AnalyzeCyberdeckSignalStructure(displayedCapture, decodeLsbFirst, decodeInvertBits)
        : Promise.reject(new Error('n/a'));
    },
    [displayedCapture, decodeLsbFirst, decodeInvertBits],
  );

  const compareCapture = useMemo(() => {
    if (!compareCaptureId) return null;
    return recentCaptures.find((c) => c.id === compareCaptureId) || null;
  }, [compareCaptureId, recentCaptures]);

  const diffResult = useAsyncValue<PulseDiffResult>(
    () => {
      const api = getCyberdeckApi();
      return displayedCapture && compareCapture && api?.DiffCyberdeckCaptures
        ? api.DiffCyberdeckCaptures(displayedCapture, compareCapture)
        : Promise.reject(new Error('n/a'));
    },
    [displayedCapture, compareCapture],
  );

  const bitDiffResult = useAsyncValue<SignalBitDiffResult>(
    () => {
      const api = getCyberdeckApi();
      return displayedCapture && compareCapture && api?.DiffCyberdeckSignalBits
        ? api.DiffCyberdeckSignalBits(displayedCapture, compareCapture, decodeLsbFirst, decodeInvertBits)
        : Promise.reject(new Error('n/a'));
    },
    [displayedCapture, compareCapture, decodeLsbFirst, decodeInvertBits],
  );

  // Rebuilt for every incoming capture -> debounce bursts of live signals.
  const bitMatrix = useAsyncValue<MultiSignalBitMatrix | null>(
    () => {
      const api = getCyberdeckApi();
      if (!api?.BuildCyberdeckBitMatrix || recentCaptures.length < 2) return Promise.reject(new Error('n/a'));
      const ordered = displayedCapture
        ? [displayedCapture, ...recentCaptures.filter((c) => c.id !== displayedCapture.id)]
        : recentCaptures;
      return api
        .BuildCyberdeckBitMatrix(ordered.slice(0, 12), decodeLsbFirst, decodeInvertBits)
        .then((mat) => (mat && mat.rows && mat.rows.length >= 2 ? mat : null));
    },
    [recentCaptures, displayedCapture, decodeLsbFirst, decodeInvertBits],
    150,
  );

  // Pin edits fire on every keystroke -> debounce code generation and validation.
  const codeBundle = useAsyncValue<QuickhackCodeBundle>(
    () => {
      const api = getCyberdeckApi();
      if (!api?.GenerateCyberdeckCode || !selectedQuickhack) return Promise.reject(new Error('n/a'));
      const effectiveQH: QuickhackItem = displayedCapture
        ? { ...selectedQuickhack, capture: displayedCapture }
        : selectedQuickhack;
      return api.GenerateCyberdeckCode(effectiveQH, pinBoardId, pinDraft);
    },
    [selectedQuickhack, displayedCapture, pinBoardId, pinDraft],
    250,
  );

  const pinIssues =
    useAsyncValue<PinValidationIssue[]>(
      () => {
        const api = getCyberdeckApi();
        return api?.ValidateCyberdeckPinout && pinBoardId
          ? api.ValidateCyberdeckPinout(pinBoardId, pinDraft).then((issues) => issues || [])
          : Promise.reject(new Error('n/a'));
      },
      [pinBoardId, pinDraft],
      250,
    ) || [];

  const getQuickhackStatus = useCallback(
    (qh: QuickhackItem): { label: string; led: string; ready: boolean } => {
      if (qh.deckSlot && qh.deckSlot > 0) {
        return { label: `ON DECK S${qh.deckSlot}`, led: 'led-info', ready: true };
      }
      if (!deckStatus.connected) {
        return { label: 'OFFLINE', led: 'led-offline', ready: false };
      }
      const mods = new Set(deckStatus.modules || []);
      const missing = (qh.requiredModules || []).filter((m) => !mods.has(m));
      if (missing.length > 0) {
        return { label: `NEEDS ${missing[0].toUpperCase()}`, led: 'led-warn', ready: false };
      }
      return { label: 'READY', led: 'led-active', ready: true };
    },
    [deckStatus]
  );

  // --- Connection Handlers ---
  const handleRefreshPorts = async () => {
    const api = getCyberdeckApi();
    if (!api?.ListSerialPorts) return;
    const ports = await api.ListSerialPorts();
    const activePorts = (ports || []).filter((p) => p.isConnected !== false);
    setSerialPorts(activePorts);
    setSelectedPort((prev) =>
      prev && activePorts.some((p) => p.port === prev) ? prev : activePorts[0]?.port || ''
    );
  };

  const handleConnectSerial = async () => {
    const api = getCyberdeckApi();
    if (!api?.ConnectCyberdeck) return;
    if (!selectedPort) {
      setBanner({ kind: 'error', text: 'Select a serial port or use Simulator mode.' });
      return;
    }
    setBusy(true);
    setBanner(null);
    try {
      const info = await api.ConnectCyberdeck(selectedPort, 115200);
      setDeckStatus(info);
      if (info.boardId) setPinBoardId(info.boardId);
      if (info.pins) setPinDraft(info.pins);
      setBanner({ kind: 'success', text: `Connected to ${info.boardName || info.boardId} on ${info.port}.` });
    } catch (err: unknown) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleConnectSimulator = async (boardOverride?: string) => {
    const api = getCyberdeckApi();
    if (!api?.ConnectCyberdeckSimulator) return;
    const targetBoard = boardOverride || selectedSimBoard;
    setBusy(true);
    setBanner(null);
    try {
      const info = await api.ConnectCyberdeckSimulator(targetBoard);
      setDeckStatus(info);
      setSelectedSimBoard(targetBoard);
      if (info.boardId) setPinBoardId(info.boardId);
      if (info.pins) setPinDraft(info.pins);
      setPinAppliedMsg('');
      setBanner({ kind: 'success', text: `Simulator deck online (${info.boardName}).` });
    } catch (err: unknown) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    const api = getCyberdeckApi();
    if (!api?.DisconnectCyberdeck) return;
    setBusy(true);
    try {
      await api.DisconnectCyberdeck();
      setDeckStatus({ connected: false, slotCapacity: 0, captureActive: false });
      setBanner({ kind: 'success', text: 'Cyberdeck disconnected.' });
    } finally {
      setBusy(false);
    }
  };

  // --- Capture, Trim & Replay Handlers ---
  const handleToggleDirectCapture = async (kind: 'ir' | 'subghz') => {
    const api = getCyberdeckApi();
    if (!api) return;
    setBanner(null);
    try {
      if (deckStatus.captureActive) {
        await api.StopCyberdeckCapture?.();
        setBanner({ kind: 'success', text: 'Signal capture stopped.' });
      } else {
        const params: Record<string, string> =
          kind === 'subghz'
            ? { freq_mhz: String(subGhzFreqMHz), modulation: subGhzModulation }
            : { carrier_hz: '38000' };
        await api.StartCyberdeckCapture?.(kind, params);
        setBanner({
          kind: 'success',
          text:
            kind === 'subghz'
              ? `Armed Sub-GHz capture on ${subGhzFreqMHz} MHz (${subGhzModulation}).`
              : `Armed 38 kHz IR capture on ${deckStatus.boardId}.`,
        });
      }
    } catch (err: unknown) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleSimulateIRCapture = async () => {
    const api = getCyberdeckApi();
    if (!api?.SimulateCyberdeckIRCapture) return;
    try {
      const cmds = ['0x45', '0x46', '0x47', '0x44', '0x40'];
      const nextCmd = cmds[recentCaptures.length % cmds.length];
      const cap = await api.SimulateCyberdeckIRCapture('0x00', nextCmd);
      rememberCaptures([cap]);
      setActiveCapture(cap);
      setBanner({ kind: 'success', text: `Captured simulated ${cap.protocol} ${cap.address}/${cap.command}.` });
    } catch (err: unknown) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleSimulateSubGhzCapture = async () => {
    const api = getCyberdeckApi();
    if (!api?.ForgeCyberdeckProtocolSignal) return;
    try {
      const codes = ['0xA1B2C3', '0xA1B2C4', '0xD4E5F1', '0x55AA0F'];
      const nextCode = codes[recentCaptures.length % codes.length];
      const cap = await api.ForgeCyberdeckProtocolSignal({
        protocol: 'EV1527',
        codeHex: nextCode,
        frequencyMHz: subGhzFreqMHz,
        teUs: 350,
        name: `Sim Sub-GHz EV1527 ${nextCode} (${subGhzFreqMHz} MHz)`,
      });
      rememberCaptures([cap]);
      setActiveCapture(cap);
      setBanner({
        kind: 'success',
        text: `Captured simulated ${cap.protocol || 'EV1527'} on ${subGhzFreqMHz} MHz (${cap.pulseCount ?? 0} pulses).`,
      });
    } catch (err: unknown) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleTrimCapture = async (auto: boolean) => {
    const api = getCyberdeckApi();
    if (!api || !displayedCapture) return;
    setBanner(null);
    try {
      const next = auto
        ? await api.AutoTrimCyberdeckCapture?.(displayedCapture)
        : await api.TrimCyberdeckCapture?.(displayedCapture, trimStartIdx, trimEndIdx);
      if (next) {
        rememberCaptures([next]);
        setActiveCapture(next);
        setBanner({
          kind: 'success',
          text: `Trimmed capture to ${next.pulseCount ?? 0} pulses (${next.protocol || 'RAW'}).`,
        });
      }
    } catch (err: unknown) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleTransformSignal = async (action: 'invert' | 'demod38k' | 'retarget' | 'redecode') => {
    const api = getCyberdeckApi();
    if (!api?.TransformCyberdeckSignal || !displayedCapture) return;
    setBanner(null);
    try {
      const updated = await api.TransformCyberdeckSignal(
        displayedCapture,
        action,
        retargetKind,
        retargetFreqMHz,
        retargetMod
      );
      rememberCaptures([updated]);
      setActiveCapture(updated);
      const label =
        action === 'invert'
          ? 'Inverted polarity'
          : action === 'demod38k'
            ? 'Demodulated 38 kHz carrier'
            : action === 'retarget'
              ? `Retargeted to ${updated.kind === 'subghz' ? `Sub-GHz ${updated.frequencyMHz} MHz ${updated.modulation}` : 'IR 38 kHz'}`
              : 'Re-decoded signal';
      setBanner({
        kind: 'success',
        text: `${label} -> ${updated.protocol || 'RAW'} (${updated.pulseCount ?? 0} pulses).`,
      });
    } catch (err: unknown) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleReplayCapture = async (cap?: SignalCapture | null) => {
    const api = getCyberdeckApi();
    const target = cap || displayedCapture;
    if (!api || !target) {
      setBanner({ kind: 'error', text: 'No signal capture available to transmit.' });
      return;
    }
    if (!api.ReplayCyberdeckCapture) {
      setBanner({ kind: 'error', text: 'Replay is not available in this build.' });
      return;
    }
    if (replayBusyRef.current) return;
    replayBusyRef.current = true;
    setBanner(null);
    try {
      await api.ReplayCyberdeckCapture(target, 1);
      setBanner({
        kind: 'success',
        text: `Transmitted ${target.protocol || target.kind.toUpperCase()} frame (${target.pulseCount ?? 0} pulses).`,
      });
    } catch (err: unknown) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      replayBusyRef.current = false;
    }
  };

  // --- Quickhack Full CRUD (Create / Edit / Delete) ---
  // --- Semantic actions for the stage / panel components --------------------
  // Children call these instead of poking individual state setters, so list
  // limits and navigation rules live in exactly one place.
  const MAX_RECENT_CAPTURES = 64;
  const rememberCaptures = (caps: SignalCapture[]) => {
    if (caps.length === 0) return;
    const ids = new Set(caps.map((c) => c.id));
    setRecentCaptures((prev) => [...caps, ...prev.filter((c) => !ids.has(c.id))].slice(0, MAX_RECENT_CAPTURES));
  };
  const goToMode = (mode: MainMode) => setMainMode(mode);
  const goToScenario = (id: DiscoverScenarioId) => {
    setDiscoverScenario(id);
    setMainMode('discover');
  };
  const selectCapture = (cap: SignalCapture | null, opts: { analyze?: boolean } = {}) => {
    setActiveCapture(cap);
    if (opts.analyze) setMainMode('analyze');
  };
  const ingestCaptures = (caps: SignalCapture[], opts: { analyze?: boolean; banner?: string } = {}) => {
    if (caps.length === 0) return;
    rememberCaptures(caps);
    setActiveCapture(caps[0]);
    if (opts.analyze) setMainMode('analyze');
    if (opts.banner) setBanner({ kind: 'success', text: opts.banner });
  };
  const openQuickhackDraft = (draft: QuickhackDraftForm) => {
    setEditingDraft(draft);
    setMainMode('quickhacks');
  };
  const updateDraft = (patch: Partial<QuickhackDraftForm>) =>
    setEditingDraft((prev) => (prev ? { ...prev, ...patch } : prev));
  const closeDraft = () => setEditingDraft(null);
  const selectQuickhack = (id: string) => {
    setSelectedId(id);
    setEditingDraft(null);
    setConfirmDeleteQhId('');
  };
  const upsertQuickhack = (qh: QuickhackItem) => setQuickhacks((prev) => [...prev.filter((x) => x.id !== qh.id), qh]);
  const openBusPreset = (preset: BusFramePreset) => {
    setBusPreset({ ...preset });
    setDiscoverScenario('bus-tools');
    setBanner({
      kind: 'success',
      text: `Loaded decoded ${preset.protocol} bytes (${preset.addressHex ? `${preset.addressHex} -> ` : ''}${preset.hexBytes}) into BUS TOOLS.`,
    });
  };
  const openQuickhackInDiscover = (qh: QuickhackItem) => {
    setDiscoverScenario(kindToDiscoverScenario(qh.kind));
    if (qh.parameters?.freq_mhz) {
      const parsed = Number(qh.parameters.freq_mhz);
      if (!Number.isNaN(parsed) && parsed > 0) setSubGhzFreqMHz(parsed);
    }
    if (qh.parameters?.modulation === '2-FSK') {
      setSubGhzModulation('2-FSK');
    } else if (qh.parameters?.modulation === 'OOK') {
      setSubGhzModulation('OOK');
    }
    setMainMode('discover');
    setShowCopilot(true);
    setCopilotTab('guide');
  };
  const setTrimWindow = (start: number, end: number) => {
    setTrimStartIdx(start);
    setTrimEndIdx(end);
  };
  const toggleImport = () => setShowSubImport((prev) => !prev);
  const selectPinBoard = (boardId: string) => {
    setPinBoardId(boardId);
    const spec = boards.find((b) => b.id === boardId);
    if (spec) {
      setPinDraft({ ...spec.defaultPins });
      setPinAppliedMsg('');
    }
  };
  const updatePin = (role: string, gpio: number) => setPinDraft((prev) => ({ ...prev, [role]: gpio }));
  const resetPinsToBoardDefaults = () => {
    if (!activeBoardSpec) return;
    setPinDraft({ ...activeBoardSpec.defaultPins });
    setPinAppliedMsg('');
  };
  const loadPinProfile = (prof: BoardPinoutProfile) => {
    setPinBoardId(prof.boardId);
    setPinDraft({ ...prof.pins });
  };

  const openEditQuickhack = (qh: QuickhackItem) => {
    setEditingDraft({
      id: qh.builtIn ? '' : qh.id,
      name: qh.builtIn ? `${qh.name} (CUSTOM)` : qh.name,
      kind: qh.kind,
      direction: qh.activeTx || qh.action === 'replay' ? 'tx' : 'rx',
      freqMHz: qh.parameters?.freq_mhz || (qh.capture?.frequencyMHz ? String(qh.capture.frequencyMHz) : ''),
      modulation: qh.parameters?.modulation || qh.capture?.modulation || '',
      description: qh.description || '',
      howItWorks: qh.howItWorks || '',
      setupNotes: qh.setupNotes || '',
      requiredPinsCsv: (qh.requiredPins || []).join(', '),
      attachActiveCapture: Boolean(qh.capture),
    });
    setMainMode('quickhacks');
  };

  const openSaveCaptureAsQuickhack = (cap: SignalCapture) => {
    setActiveCapture(cap);
    setEditingDraft({
      id: '',
      name: `${cap.kind.toUpperCase()}: ${cap.name}`.toUpperCase(),
      kind: cap.kind,
      direction: 'tx',
      freqMHz: cap.frequencyMHz ? String(cap.frequencyMHz) : cap.kind === 'subghz' ? String(subGhzFreqMHz) : '',
      modulation: cap.modulation || (cap.kind === 'subghz' ? subGhzModulation : ''),
      description: `${cap.protocol || 'RAW'} signal (${cap.pulseCount ?? 0} pulses, ${cap.durationMs ?? 0} ms).`,
      howItWorks: `Replays captured ${cap.protocol || 'RAW'} pulse timings via DA-Deck or standalone flash slot.`,
      setupNotes:
        cap.kind === 'ir'
          ? 'Connect a 940 nm IR LED emitter to configured IR_TX GPIO.'
          : cap.kind === 'subghz'
            ? 'Connect CC1101 on 3.3V ONLY with matching antenna before TX.'
            : 'Attach the required hardware module per PINS tab.',
      requiredPinsCsv: cap.kind === 'ir' ? 'ir_tx' : cap.kind === 'subghz' ? 'cc1101_cs, cc1101_gdo0' : '',
      attachActiveCapture: true,
    });
    setMainMode('quickhacks');
  };

  const handleSaveDraftQuickhack = async (e: React.FormEvent) => {
    e.preventDefault();
    const api = getCyberdeckApi();
    if (!api?.SaveQuickhack || !editingDraft || !editingDraft.name.trim()) return;
    const isTx = editingDraft.direction === 'tx';
    const params: Record<string, string> = {};
    if (editingDraft.freqMHz.trim()) params.freq_mhz = editingDraft.freqMHz.trim();
    if (editingDraft.modulation.trim()) params.modulation = editingDraft.modulation.trim();

    const pinsList = editingDraft.requiredPinsCsv
      .split(/[,;\s]+/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    let attachedCap: SignalCapture | undefined = undefined;
    if (editingDraft.attachActiveCapture) {
      const base = displayedCapture || selectedQuickhack?.capture;
      if (base) {
        attachedCap = {
          ...base,
          frequencyMHz: editingDraft.freqMHz ? Number(editingDraft.freqMHz) || base.frequencyMHz : base.frequencyMHz,
          modulation: editingDraft.modulation || base.modulation,
        };
      }
    }

    try {
      const saved = await api.SaveQuickhack({
        id: editingDraft.id,
        name: editingDraft.name.trim().toUpperCase(),
        kind: editingDraft.kind,
        category: editingDraft.kind.toUpperCase(),
        description:
          editingDraft.description.trim() ||
          `Custom ${editingDraft.direction.toUpperCase()} ${editingDraft.kind.toUpperCase()} quickhack.`,
        howItWorks:
          editingDraft.howItWorks.trim() ||
          (isTx
            ? `Transmits the configured ${editingDraft.kind.toUpperCase()} payload via DA-Deck.`
            : `Captures incoming ${editingDraft.kind.toUpperCase()} signals on connected hardware.`),
        setupNotes: editingDraft.setupNotes.trim(),
        requiredModules: [editingDraft.kind],
        requiredPins: pinsList,
        action: isTx ? 'replay' : 'capture',
        activeTx: isTx,
        parameters: Object.keys(params).length > 0 ? params : undefined,
        capture: attachedCap,
        tags: [editingDraft.kind, editingDraft.direction, 'custom'],
      });
      setQuickhacks((prev) => [...prev.filter((q) => q.id !== saved.id), saved]);
      setSelectedId(saved.id);
      setEditingDraft(null);
      setBanner({ kind: 'success', text: `Saved quickhack "${saved.name}" to Vault.` });
    } catch (err: unknown) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleDeleteQuickhack = async (id: string) => {
    const api = getCyberdeckApi();
    if (!api?.DeleteQuickhack) return;
    try {
      await api.DeleteQuickhack(id);
      setQuickhacks((prev) => prev.filter((q) => q.id !== id));
      setConfirmDeleteQhId('');
      setBanner({ kind: 'success', text: 'Quickhack deleted from Vault.' });
    } catch (err: unknown) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  // --- Flash Slots ---



  // --- Pins & Code Export ---
  const handleApplyPinout = async () => {
    const api = getCyberdeckApi();
    if (!api?.ApplyCyberdeckPinout) return;
    setBanner(null);
    setPinAppliedMsg('');
    try {
      const updated = await api.ApplyCyberdeckPinout(pinDraft);
      setDeckStatus(updated);
      const ts = new Date().toLocaleTimeString();
      const msg = `Applied live to ${updated.boardId} flash at ${ts} — active immediately, no reflash needed.`;
      setPinAppliedMsg(msg);
      setBanner({ kind: 'success', text: msg });
    } catch (err: unknown) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleSavePinProfile = async () => {
    const api = getCyberdeckApi();
    if (!api?.SaveDeckPinoutProfile || !newPinProfileName.trim()) return;
    try {
      const saved = await api.SaveDeckPinoutProfile({
        id: '',
        name: newPinProfileName.trim(),
        boardId: pinBoardId,
        pins: pinDraft,
      });
      setPinProfiles((prev) => [...prev.filter((p) => p.id !== saved.id), saved]);
      setNewPinProfileName('');
      setBanner({ kind: 'success', text: `Saved pinout profile "${saved.name}" to Vault.` });
    } catch (err: unknown) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const activeCodeText = useMemo(() => {
    if (!codeBundle) return '';
    switch (codeFormat) {
      case 'arduino':
        return codeBundle.arduinoIno;
      case 'flipper':
        return codeBundle.flipperExport;
      case 'raw':
        return codeBundle.rawSummary;
      default:
        return codeBundle.bridgeJson;
    }
  }, [codeBundle, codeFormat]);

  const handleCopyCode = async () => {
    if (!activeCodeText) return;
    try {
      await navigator.clipboard.writeText(activeCodeText);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1500);
    } catch {
      setBanner({ kind: 'error', text: 'Clipboard write unavailable.' });
    }
  };

  const handleExportCodeFile = async () => {
    const api = getCyberdeckApi();
    if (!api?.ExportQuickhackCodeToFile || !activeCodeText) return;
    const baseName = (selectedQuickhack?.name || 'quickhack')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '');
    const ext =
      codeFormat === 'arduino'
        ? '.ino'
        : codeFormat === 'flipper'
          ? codeBundle?.flipperExt || '.ir'
          : codeFormat === 'raw'
            ? '.txt'
            : '.json';
    try {
      const written = await api.ExportQuickhackCodeToFile(`${baseName}${ext}`, activeCodeText);
      if (written) setBanner({ kind: 'success', text: `Exported code to ${written}.` });
    } catch (err: unknown) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const applyImportedResult = (res: SignalImportResult) => {
    const list = res.captures && res.captures.length > 0 ? res.captures : [res.primaryCapture];
    rememberCaptures(list);
    setActiveCapture(list[0]);
    if (list.length >= 2) {
      setCompareCaptureId(list[1].id);
    }
    setShowSubImport(false);
    setMainMode('analyze');
    setBanner({ kind: 'success', text: res.summary });
  };



  const handleLoadDemoSignal = async (preset: string) => {
    const api = getCyberdeckApi();
    if (!api?.LoadCyberdeckDemoSignal) return;
    try {
      const res = await api.LoadCyberdeckDemoSignal(preset);
      applyImportedResult(res);
    } catch (err: unknown) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleIsolateFrame = async (frameIdx: number) => {
    const api = getCyberdeckApi();
    if (!api?.IsolateCyberdeckSignalFrame || !displayedCapture) return;
    try {
      const iso = await api.IsolateCyberdeckSignalFrame(
        displayedCapture,
        frameIdx,
        decodeLsbFirst,
        decodeInvertBits
      );
      rememberCaptures([iso]);
      setActiveCapture(iso);
      setBanner({
        kind: 'success',
        text: `Isolated ${iso.name} (${iso.pulseCount ?? 0} pulses · ${iso.protocol || 'RAW'}).`,
      });
    } catch (err: unknown) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleExtractAllUniqueFrames = async () => {
    const api = getCyberdeckApi();
    if (!api?.ExtractCyberdeckUniqueFrames || !displayedCapture) return;
    try {
      const extracted = await api.ExtractCyberdeckUniqueFrames(
        displayedCapture,
        decodeLsbFirst,
        decodeInvertBits
      );
      if (extracted && extracted.length > 0) {
        rememberCaptures(extracted);
        setActiveCapture(extracted[0]);
        if (extracted.length >= 2) {
          setCompareCaptureId(extracted[1].id);
        }
        setBanner({
          kind: 'success',
          text: `Extracted ${extracted.length} unique frame(s) into Recent Signals for Bit Diff & replay.`,
        });
      }
    } catch (err: unknown) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleListKeyDown = (e: React.KeyboardEvent) => {
    if (filteredQuickhacks.length === 0) return;
    const idx = filteredQuickhacks.findIndex((q) => q.id === selectedQuickhack?.id);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedId(filteredQuickhacks[(idx + 1) % filteredQuickhacks.length].id);
      setEditingDraft(null);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedId(filteredQuickhacks[(idx - 1 + filteredQuickhacks.length) % filteredQuickhacks.length].id);
      setEditingDraft(null);
    }
  };

  const occupiedSlots = (deckStatus.slots || []).filter((s) => s.occupied).length;
  const activeBoardSpec = boards.find((b) => b.id === pinBoardId);
  const hasBlockingPinError = pinIssues.some((i) => i.severity === 'error');
  const pinsDirty = useMemo(() => {
    if (!deckStatus.connected || !deckStatus.pins) return false;
    return Object.keys(pinDraft).some((role) => pinDraft[role] !== deckStatus.pins?.[role]);
  }, [deckStatus.connected, deckStatus.pins, pinDraft]);

  const activeScenarioDef = getDiscoverScenario(discoverScenario);
  const analyzeTxPins = useMemo(() => {
    if (!displayedCapture) return [];
    return displayedCapture.kind === 'subghz'
      ? ['cc1101_cs', 'cc1101_gdo0', 'spi_sck', 'spi_mosi', 'spi_miso']
      : ['ir_tx'];
  }, [displayedCapture]);

  const highlightedPins = new Set(
    mainMode === 'quickhacks'
      ? selectedQuickhack?.requiredPins || []
      : mainMode === 'analyze' && displayedCapture
        ? analyzeTxPins
        : activeScenarioDef.requiredPins
  );

  const txButtonLabel = useMemo(() => {
    if (!displayedCapture) return 'EXECUTE / REPLAY';
    if (displayedCapture.kind === 'subghz') {
      const f = displayedCapture.frequencyMHz || 433.92;
      const m = displayedCapture.modulation || 'OOK';
      return `TX VIA CC1101 (${f} MHZ ${m})`;
    }
    const pin = pinDraft.ir_tx ?? deckStatus.pins?.ir_tx ?? 4;
    const khz = Math.round((displayedCapture.carrierHz || 38000) / 1000);
    return `TX VIA IR_TX (GPIO ${pin} · ${khz} KHZ)`;
  }, [displayedCapture, pinDraft.ir_tx, deckStatus.pins?.ir_tx]);

  const analysis: CyberdeckAnalysis = { signalStats, decodedData, signalStructure, diffResult, bitDiffResult, bitMatrix };
  const retarget: RetargetSettings = { kind: retargetKind, freqMHz: retargetFreqMHz, mod: retargetMod };
  const updateRetarget = (patch: Partial<RetargetSettings>) => {
    if (patch.kind !== undefined) setRetargetKind(patch.kind);
    if (patch.freqMHz !== undefined) setRetargetFreqMHz(patch.freqMHz);
    if (patch.mod !== undefined) setRetargetMod(patch.mod);
  };

  const renderUniversalImportPanel = () => (
    <SignalImportPanel
      onImported={applyImportedResult}
      onImportedCapture={(imported) => {
        rememberCaptures([imported]);
        setActiveCapture(imported);
        setShowSubImport(false);
        setMainMode('analyze');
        setBanner({ kind: 'success', text: `Imported ${imported.name} (${imported.pulseCount ?? 0} pulses).` });
      }}
      onCancel={() => setShowSubImport(false)}
      setBanner={setBanner}
    />
  );

  // Reusable Flash Slots Section (used in Quickhacks -> Slots tab and Forge)
  const renderFlashSlotsPanel = () => (
    <CyberdeckFlashSlotsPanel
      deckStatus={deckStatus}
      selectedQuickhack={selectedQuickhack}
      displayedCapture={displayedCapture}
      setDeckStatus={setDeckStatus}
      setBanner={setBanner}
    />
  );

  // Reusable Pins Configurator (used in Co-Pilot Drawer)
  const renderPinsPanel = () => (
    <CyberdeckPinsPanel
      activeBoardSpec={activeBoardSpec}
      boards={boards}
      deckStatus={deckStatus}
      handleApplyPinout={handleApplyPinout}
      handleSavePinProfile={handleSavePinProfile}
      hasBlockingPinError={hasBlockingPinError}
      highlightedPins={highlightedPins}
      loadPinProfile={loadPinProfile}
      newPinProfileName={newPinProfileName}
      pinAppliedMsg={pinAppliedMsg}
      pinBoardId={pinBoardId}
      pinDraft={pinDraft}
      pinIssues={pinIssues}
      pinProfiles={pinProfiles}
      pinsDirty={pinsDirty}
      resetPinsToBoardDefaults={resetPinsToBoardDefaults}
      selectPinBoard={selectPinBoard}
      setNewPinProfileName={setNewPinProfileName}
      updatePin={updatePin}
    />
  );

  // Collapsible Context-Sensitive Right Co-Pilot Drawer (Discover / Analyze / Forge)
  const renderCopilotDrawer = () => (
    <CyberdeckCopilotDrawer
      activeScenarioDef={activeScenarioDef}
      analyzeTxPins={analyzeTxPins}
      copilotTab={copilotTab}
      deckStatus={deckStatus}
      displayedCapture={displayedCapture}
      mainMode={mainMode}
      pinBoardId={pinBoardId}
      pinDraft={pinDraft}
      pinsPanel={renderPinsPanel()}
      setCopilotTab={setCopilotTab}
      subGhzFreqMHz={subGhzFreqMHz}
      subGhzModulation={subGhzModulation}
    />
  );

  return (
    <div className="cyberdeck-workspace" role="region" aria-label="Cyberdeck Signal and Hardware Ops">
      {/* Top Tactical HUD Header */}
      <div className="cyber-totp-hud-header cyberdeck-header">
        <div className="cyber-hud-title-block">
          <div className="cyber-hud-tag-line">
            <span className="cyber-hazard-stripes">///</span>
            <span className="cyber-hud-tag">DECK-SIG</span>
            <span className="cyber-hud-delim">//</span>
            <span className="cyber-hud-subtag">HARDWARE &amp; SIGNAL OPS</span>
          </div>
          <h2 className="cyber-hud-title">CYBERDECK</h2>
          <div className="cyber-telemetry-strip">
            <span className={`cyber-telemetry-chip ${deckStatus.connected ? 'chip-green' : 'chip-amber'}`}>
              <span className={`status-led led-sm ${deckStatus.connected ? 'led-active' : 'led-offline'}`} />
              {deckStatus.connected
                ? `${(deckStatus.boardId || 'DECK').toUpperCase()} · ${deckStatus.port}`
                : 'NO DECK CONNECTED'}
            </span>
            <span className="cyber-telemetry-chip chip-cyan">
              SLOTS: <strong>{occupiedSlots}/{deckStatus.slotCapacity || 0}</strong>
            </span>
            <span className="cyber-telemetry-chip chip-cyan">
              SIGNALS: <strong>{recentCaptures.length}</strong>
            </span>
            {deckStatus.captureActive && (
              <span className="cyber-telemetry-chip chip-amber">
                <span className="status-led led-sm led-warn led-pulse" />
                ARMED: {(deckStatus.captureKind || 'IR').toUpperCase()}
              </span>
            )}
          </div>
        </div>

        <div className="cyberdeck-connect-bar">
          {!deckStatus.connected ? (
            <>
              <select
                className="cyber-hud-select cyberdeck-port-select"
                aria-label="Hardware Serial Port"
                value={selectedPort}
                onChange={(e) => setSelectedPort(e.target.value)}
              >
                <option value="">
                  {serialPorts.length === 0 ? 'No Active Serial Ports' : 'Select Serial Port...'}
                </option>
                {serialPorts.map((p) => (
                  <option key={p.port} value={p.port}>
                    {p.port} — {p.description || p.deviceType}{p.isUsb ? ' [USB]' : ''}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="cyber-hud-btn btn-sm"
                onClick={() => void handleRefreshPorts()}
                title="Refresh serial ports"
              >
                <CyberIcon name="refresh" size={12} />
              </button>
              <button
                type="button"
                className="cyber-hud-btn btn-sm btn-primary"
                disabled={busy || !selectedPort}
                onClick={() => void handleConnectSerial()}
              >
                <CyberIcon name="serial" size={12} /> CONNECT
              </button>
              <select
                className="cyber-hud-select cyberdeck-sim-select"
                aria-label="Simulator Board"
                value={selectedSimBoard}
                onChange={(e) => setSelectedSimBoard(e.target.value)}
              >
                {boards.map((b) => (
                  <option key={b.id} value={b.id}>
                    SIM: {b.id.toUpperCase()}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="cyber-hud-btn btn-sm"
                disabled={busy}
                onClick={() => void handleConnectSimulator()}
                title="Connect simulated DA-Deck board for offline workflow testing"
              >
                <CyberIcon name="radar" size={12} /> SIMULATE
              </button>
            </>
          ) : (
            <>
              {deckStatus.simulated && (
                <select
                  className="cyber-hud-select cyberdeck-sim-select"
                  aria-label="Switch Simulator Board"
                  value={deckStatus.boardId || selectedSimBoard}
                  onChange={(e) => void handleConnectSimulator(e.target.value)}
                  title="Switch simulated hardware board (ESP32, ESP32-C6 for Zigbee, Pico for Logic/HID)"
                >
                  {boards.map((b) => (
                    <option key={b.id} value={b.id}>
                      SIM: {b.id.toUpperCase()}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                className="cyber-hud-btn btn-sm btn-danger"
                disabled={busy}
                onClick={() => void handleDisconnect()}
              >
                <CyberIcon name="stop" size={12} /> DISCONNECT DECK
              </button>
            </>
          )}
          <button
            type="button"
            className="cyber-hud-btn btn-sm"
            onClick={() => setShowFlashModal(true)}
            title="Flash DA-Deck or custom firmware (.bin / .uf2)"
          >
            <CyberIcon name="upload" size={12} /> FLASH
          </button>
          {mainMode !== 'quickhacks' && (
            <button
              type="button"
              className={`cyber-hud-btn btn-sm ${showCopilot ? 'btn-primary' : ''}`}
              onClick={() => setShowCopilot((prev) => !prev)}
              title="Toggle Field Guide, Wire Preview & Pinout drawer"
            >
              <CyberIcon name="note" size={12} /> {showCopilot ? 'HIDE GUIDE' : 'GUIDE / PINS'}
            </button>
          )}
        </div>
      </div>

      {/* Primary 4-Stage Pipeline Bar */}
      <div className="cyberdeck-stage-bar" role="tablist" aria-label="Cyberdeck Primary Workflow">
        <button
          type="button"
          role="tab"
          aria-selected={mainMode === 'quickhacks'}
          className={`cyber-tab-btn ${mainMode === 'quickhacks' ? 'active' : ''}`}
          onClick={() => setMainMode('quickhacks')}
        >
          <CyberIcon name="bolt" size={12} /> QUICKHACKS &amp; SLOTS
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mainMode === 'discover'}
          className={`cyber-tab-btn ${mainMode === 'discover' ? 'active' : ''}`}
          onClick={() => setMainMode('discover')}
        >
          <CyberIcon name="radar" size={12} /> 1 · DISCOVER
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mainMode === 'analyze'}
          className={`cyber-tab-btn ${mainMode === 'analyze' ? 'active' : ''}`}
          onClick={() => setMainMode('analyze')}
        >
          <CyberIcon name="wave" size={12} /> 2 · ANALYZE
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mainMode === 'forge'}
          className={`cyber-tab-btn ${mainMode === 'forge' ? 'active' : ''}`}
          onClick={() => setMainMode('forge')}
        >
          <CyberIcon name="terminal" size={12} /> 3 · FORGE
        </button>
      </div>

      {banner && (
        <div
          className={`cyberdeck-toast-overlay cyber-banner ${banner.kind === 'error' ? 'cyber-banner-error' : 'cyber-banner-success'}`}
          role="status"
        >
          <span>{banner.text}</span>
          <button
            type="button"
            className="cyber-hud-btn btn-sm"
            onClick={() => setBanner(null)}
            aria-label="Dismiss notification"
          >
            <CyberIcon name="close" size={12} />
          </button>
        </div>
      )}

      {/* ==================== MODE A: QUICKHACKS & SLOTS (2-COLUMN DECK) ==================== */}
      {mainMode === 'quickhacks' && (
        <div className="cyberdeck-2col-deck">
          <QuickhackLibraryPanel
            activeCapture={activeCapture}
            confirmDeleteQhId={confirmDeleteQhId}
            filteredQuickhacks={filteredQuickhacks}
            getQuickhackStatus={getQuickhackStatus}
            handleDeleteQuickhack={handleDeleteQuickhack}
            handleListKeyDown={handleListKeyDown}
            kindFilter={kindFilter}
            leftTab={leftTab}
            openQuickhackDraft={openQuickhackDraft}
            openSaveCaptureAsQuickhack={openSaveCaptureAsQuickhack}
            quickhacks={quickhacks}
            recentCaptures={recentCaptures}
            searchQuery={searchQuery}
            selectCapture={selectCapture}
            selectQuickhack={selectQuickhack}
            selectedQuickhack={selectedQuickhack}
            setConfirmDeleteQhId={setConfirmDeleteQhId}
            setKindFilter={setKindFilter}
            setLeftTab={setLeftTab}
            setSearchQuery={setSearchQuery}
            setSourceFilter={setSourceFilter}
            sourceFilter={sourceFilter}
          />
          <QuickhackInspectorPanel
            activeCodeText={activeCodeText}
            closeDraft={closeDraft}
            codeBundle={codeBundle}
            codeFormat={codeFormat}
            confirmDeleteQhId={confirmDeleteQhId}
            copiedCode={copiedCode}
            deckStatus={deckStatus}
            displayedCapture={displayedCapture}
            editingDraft={editingDraft}
            flashSlotsPanel={renderFlashSlotsPanel()}
            handleCopyCode={handleCopyCode}
            handleDeleteQuickhack={handleDeleteQuickhack}
            handleExportCodeFile={handleExportCodeFile}
            handleReplayCapture={handleReplayCapture}
            handleSaveDraftQuickhack={handleSaveDraftQuickhack}
            occupiedSlots={occupiedSlots}
            openEditQuickhack={openEditQuickhack}
            openQuickhackInDiscover={openQuickhackInDiscover}
            pinDraft={pinDraft}
            pinsPanel={renderPinsPanel()}
            qhInspectorTab={qhInspectorTab}
            selectCapture={selectCapture}
            selectedQuickhack={selectedQuickhack}
            setCodeFormat={setCodeFormat}
            setConfirmDeleteQhId={setConfirmDeleteQhId}
            setQhInspectorTab={setQhInspectorTab}
            updateDraft={updateDraft}
          />
        </div>
      )}

      {/* ==================== MODE B: 1 · DISCOVER (FULL WIDTH + CO-PILOT) ==================== */}
      {mainMode === 'discover' && (
        <CyberdeckDiscoverStage
          busPreset={busPreset}
          copilotDrawer={showCopilot ? renderCopilotDrawer() : null}
          deckStatus={deckStatus}
          discoverScenario={discoverScenario}
          displayedCapture={displayedCapture}
          goToMode={goToMode}
          goToScenario={goToScenario}
          handleSimulateIRCapture={handleSimulateIRCapture}
          handleSimulateSubGhzCapture={handleSimulateSubGhzCapture}
          handleToggleDirectCapture={handleToggleDirectCapture}
          handleTrimCapture={handleTrimCapture}
          importPanel={showSubImport ? renderUniversalImportPanel() : null}
          ingestCaptures={ingestCaptures}
          onSaveToEvidence={onSaveToEvidence}
          openBusPreset={openBusPreset}
          openQuickhackDraft={openQuickhackDraft}
          openSaveCaptureAsQuickhack={openSaveCaptureAsQuickhack}
          setSubGhzFreqMHz={setSubGhzFreqMHz}
          setSubGhzModulation={setSubGhzModulation}
          setTrimWindow={setTrimWindow}
          subGhzFreqMHz={subGhzFreqMHz}
          subGhzModulation={subGhzModulation}
          toggleImport={toggleImport}
          trimEndIdx={trimEndIdx}
          trimStartIdx={trimStartIdx}
          upsertQuickhack={upsertQuickhack}
        />
      )}

      {/* ==================== MODE C: 2 · ANALYZE (FULL WIDTH + CO-PILOT) ==================== */}
      {mainMode === 'analyze' && (
        <CyberdeckAnalyzeStage
          activeCapture={activeCapture}
          analysis={analysis}
          codeBundle={codeBundle}
          compareCapture={compareCapture}
          compareCaptureId={compareCaptureId}
          copilotDrawer={showCopilot ? renderCopilotDrawer() : null}
          deckStatus={deckStatus}
          decodeInvertBits={decodeInvertBits}
          decodeLsbFirst={decodeLsbFirst}
          demoPreset={demoPreset}
          displayedCapture={displayedCapture}
          handleExtractAllUniqueFrames={handleExtractAllUniqueFrames}
          handleIsolateFrame={handleIsolateFrame}
          handleLoadDemoSignal={handleLoadDemoSignal}
          handleReplayCapture={handleReplayCapture}
          handleTransformSignal={handleTransformSignal}
          handleTrimCapture={handleTrimCapture}
          importPanel={showSubImport ? renderUniversalImportPanel() : null}
          onSaveToEvidence={onSaveToEvidence}
          openSaveCaptureAsQuickhack={openSaveCaptureAsQuickhack}
          recentCaptures={recentCaptures}
          retarget={retarget}
          selectCapture={selectCapture}
          selectedQuickhack={selectedQuickhack}
          setCompareCaptureId={setCompareCaptureId}
          setDecodeInvertBits={setDecodeInvertBits}
          setDecodeLsbFirst={setDecodeLsbFirst}
          setDemoPreset={setDemoPreset}
          setTrimWindow={setTrimWindow}
          toggleImport={toggleImport}
          trimEndIdx={trimEndIdx}
          trimStartIdx={trimStartIdx}
          txButtonLabel={txButtonLabel}
          updateRetarget={updateRetarget}
        />
      )}

      {/* ==================== MODE D: 3 · FORGE (SIGNAL FORGE + ENCODER + FLASH SLOTS) ==================== */}
      {mainMode === 'forge' && (
        <CyberdeckForgeStage
          copilotDrawer={showCopilot ? renderCopilotDrawer() : null}
          deckStatus={deckStatus}
          displayedCapture={displayedCapture}
          flashSlotsPanel={renderFlashSlotsPanel()}
          goToScenario={goToScenario}
          handleReplayCapture={handleReplayCapture}
          importPanel={showSubImport ? renderUniversalImportPanel() : null}
          ingestCaptures={ingestCaptures}
          openQuickhackDraft={openQuickhackDraft}
          openSaveCaptureAsQuickhack={openSaveCaptureAsQuickhack}
          toggleImport={toggleImport}
        />
      )}

      {showFlashModal && <CyberdeckFlashModal onClose={() => setShowFlashModal(false)} />}
    </div>
  );
}
