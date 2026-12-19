import React, { useEffect, useMemo, useState } from 'react';
import { CyberIcon } from './CyberIcon';
import { SignalAnalyzerView } from './SignalAnalyzerView';
import type {
  BusI2CScanResult,
  BusOneWireScanResult,
  BusI2CXferRequest,
  BusI2CXferResult,
  BusSpiTransferRequest,
  BusSpiTransferResult,
  BusUartXferRequest,
  BusUartXferResult,
  DecodedBusFrame,
  DeckDeviceInfo,
  GpioPinState,
  LogicCaptureRequest,
  LogicCaptureResult,
  LogicChannelFingerprint,
  PwmConfig,
  SignalCapture,
} from '../types/cyberdeck';

interface LogicBusWailsApi {
  RunCyberdeckLogicCapture?: (req: LogicCaptureRequest) => Promise<LogicCaptureResult>;
  DecodeCyberdeckLogic?: (
    res: LogicCaptureResult,
    proto: string,
    chA: number,
    chB: number,
    chC: number,
    baudRate: number
  ) => Promise<DecodedBusFrame[]>;
  AnalyzeCyberdeckLogicChannels?: (res: LogicCaptureResult) => Promise<LogicChannelFingerprint[]>;
  CropCyberdeckLogicCapture?: (
    res: LogicCaptureResult,
    startSample: number,
    endSample: number
  ) => Promise<LogicCaptureResult>;
  ExtractCyberdeckLogicChannelToSignal?: (
    res: LogicCaptureResult,
    channel: number,
    startSample: number,
    endSample: number,
    targetKind: string,
    demodulate38kHz: boolean,
    name: string
  ) => Promise<SignalCapture>;
  RunCyberdeckI2CScan?: () => Promise<BusI2CScanResult>;
  RunCyberdeckOneWireScan?: () => Promise<BusOneWireScanResult>;
  RunCyberdeckI2CXfer?: (req: BusI2CXferRequest) => Promise<BusI2CXferResult>;
  RunCyberdeckSpiTransfer?: (req: BusSpiTransferRequest) => Promise<BusSpiTransferResult>;
  RunCyberdeckUartXfer?: (req: BusUartXferRequest) => Promise<BusUartXferResult>;
  SetCyberdeckGpio?: (pin: number, mode: string, value: number) => Promise<GpioPinState>;
  SetCyberdeckPwm?: (cfg: PwmConfig) => Promise<void>;
}

const SPI_PRESETS = [
  { label: 'JEDEC ID (9F)', hex: '9F 00 00 00' },
  { label: 'STATUS (05)', hex: '05 00' },
  { label: 'READ 0x0000 (03)', hex: '03 00 00 00 00 00 00 00' },
];

function getLogicBusApi(): LogicBusWailsApi | undefined {
  const win = window as unknown as { go?: { main?: { App?: LogicBusWailsApi } } };
  return win.go?.main?.App;
}

export interface BusFramePreset {
  protocol: 'UART' | 'I2C' | 'SPI';
  addressHex?: string;
  hexBytes: string;
  asciiText?: string;
  baudRate?: number;
  frameCount: number;
}

export interface LogicAndBusViewProps {
  deckStatus: DeckDeviceInfo;
  section?: 'probe' | 'bus' | 'all';
  initialBusPreset?: BusFramePreset | null;
  onExtractedSignal?: (cap: SignalCapture) => void;
  onSendBusPreset?: (preset: BusFramePreset) => void;
  onSaveBusQuickhack?: (preset: BusFramePreset) => void;
}

export function LogicAndBusView({
  deckStatus,
  section = 'all',
  initialBusPreset,
  onExtractedSignal,
  onSendBusPreset,
  onSaveBusQuickhack,
}: LogicAndBusViewProps): React.JSX.Element {
  const showProbe = section === 'probe' || section === 'all';
  const showBus = section === 'bus' || section === 'all';
  const [channels, setChannels] = useState<number>(8);
  const [sampleRateHz, setSampleRateHz] = useState<number>(1000000);
  const [triggerCh, setTriggerCh] = useState<number>(0);
  const [triggerEdge, setTriggerEdge] = useState<'none' | 'rising' | 'falling' | 'any'>('falling');
  const [logicCapture, setLogicCapture] = useState<LogicCaptureResult | null>(null);
  const [fingerprints, setFingerprints] = useState<LogicChannelFingerprint[]>([]);
  const [hiddenChannels, setHiddenChannels] = useState<number[]>([]);
  const [soloChannel, setSoloChannel] = useState<number | null>(null);
  const [selectedRange, setSelectedRange] = useState<{ start: number; end: number } | null>(null);
  const [extractCh, setExtractCh] = useState<number>(0);
  const [extractKind, setExtractKind] = useState<'ir' | 'subghz'>('ir');
  const [demod38kHz, setDemod38kHz] = useState<boolean>(false);
  const [copiedFrames, setCopiedFrames] = useState<boolean>(false);

  const [decodeProto, setDecodeProto] = useState<'UART' | 'I2C' | 'SPI' | 'WIEGAND'>('UART');
  const [decodeChA, setDecodeChA] = useState<number>(0);
  const [decodeChB, setDecodeChB] = useState<number>(1);
  const [decodeChC, setDecodeChC] = useState<number>(5);
  const [decodeBaud, setDecodeBaud] = useState<number>(115200);

  const [i2cScan, setI2cScan] = useState<BusI2CScanResult | null>(null);
  const [oneWireScan, setOneWireScan] = useState<BusOneWireScanResult | null>(null);
  const [i2cAddrHex, setI2cAddrHex] = useState<string>('0x76');
  const [i2cWriteHex, setI2cWriteHex] = useState<string>('D0');
  const [i2cReadLen, setI2cReadLen] = useState<number>(1);
  const [i2cXferResult, setI2cXferResult] = useState<BusI2CXferResult | null>(null);

  const [spiTxHex, setSpiTxHex] = useState<string>('9F 00 00 00');
  const [spiResult, setSpiResult] = useState<BusSpiTransferResult | null>(null);

  const [uartInput, setUartInput] = useState<string>('AT\\r\\n');
  const [uartBaud, setUartBaud] = useState<number>(115200);
  const [uartAsHex, setUartAsHex] = useState<boolean>(false);
  const [uartResult, setUartResult] = useState<BusUartXferResult | null>(null);

  const [gpioPin, setGpioPin] = useState<number>(25);
  const [gpioMode, setGpioMode] = useState<'output' | 'input' | 'input_pullup'>('output');
  const [gpioVal, setGpioVal] = useState<number>(1);
  const [gpioLast, setGpioLast] = useState<GpioPinState | null>(null);

  const [msg, setMsg] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const [busy, setBusy] = useState<boolean>(false);

  useEffect(() => {
    if (!msg || msg.kind !== 'success') return;
    const timer = window.setTimeout(() => setMsg(null), 4500);
    return () => window.clearTimeout(timer);
  }, [msg]);

  // Apply incoming decoded bus preset when jumping from BLIND PROBE -> BUS TOOLS
  useEffect(() => {
    if (!initialBusPreset) return;
    if (initialBusPreset.protocol === 'I2C') {
      if (initialBusPreset.addressHex) setI2cAddrHex(initialBusPreset.addressHex);
      if (initialBusPreset.hexBytes) setI2cWriteHex(initialBusPreset.hexBytes);
    } else if (initialBusPreset.protocol === 'SPI') {
      if (initialBusPreset.hexBytes) setSpiTxHex(initialBusPreset.hexBytes);
    } else if (initialBusPreset.protocol === 'UART') {
      if (initialBusPreset.baudRate) setUartBaud(initialBusPreset.baudRate);
      if (initialBusPreset.asciiText && !initialBusPreset.asciiText.includes('.')) {
        setUartAsHex(false);
        setUartInput(initialBusPreset.asciiText);
      } else if (initialBusPreset.hexBytes) {
        setUartAsHex(true);
        setUartInput(initialBusPreset.hexBytes);
      }
    }
  }, [initialBusPreset]);

  const decodedBusPresets = useMemo<BusFramePreset[]>(() => {
    const frames = logicCapture?.decodedFrames || [];
    if (frames.length === 0) return [];
    const out: BusFramePreset[] = [];

    const cleanByte = (fr: DecodedBusFrame): string => {
      const h = (fr.hexValue || '').trim().replace(/^0x/i, '').toUpperCase();
      if (/^[0-9A-F]{2}$/.test(h)) return h;
      const m = fr.label.match(/0x([0-9A-Fa-f]{2})/);
      return m ? m[1].toUpperCase() : '';
    };

    // UART
    const uartFrames = frames.filter((f) => f.protocol.toUpperCase() === 'UART');
    if (uartFrames.length > 0) {
      const bytes = uartFrames.map(cleanByte).filter(Boolean);
      const ascii = bytes
        .map((hx) => {
          const code = parseInt(hx, 16);
          return code >= 32 && code <= 126 ? String.fromCharCode(code) : '.';
        })
        .join('');
      if (bytes.length > 0) {
        out.push({
          protocol: 'UART',
          hexBytes: bytes.join(' '),
          asciiText: ascii,
          baudRate: decodeBaud,
          frameCount: uartFrames.length,
        });
      }
    }

    // I2C
    const i2cFrames = frames.filter((f) => f.protocol.toUpperCase() === 'I2C');
    if (i2cFrames.length > 0) {
      const addrFrame = i2cFrames.find((f) => f.kind === 'addr' || /\b[WR]\s+(ACK|NACK)/i.test(f.label));
      const addrByte = addrFrame ? cleanByte(addrFrame) : '';
      const dataBytes = i2cFrames
        .filter((f) => f !== addrFrame && f.kind !== 'start' && f.kind !== 'stop')
        .map(cleanByte)
        .filter(Boolean);
      if (addrByte || dataBytes.length > 0) {
        out.push({
          protocol: 'I2C',
          addressHex: addrByte ? `0x${addrByte}` : '0x3C',
          hexBytes: dataBytes.join(' '),
          frameCount: i2cFrames.length,
        });
      }
    }

    // SPI
    const spiFrames = frames.filter((f) => f.protocol.toUpperCase() === 'SPI');
    if (spiFrames.length > 0) {
      const bytes = spiFrames.map(cleanByte).filter(Boolean);
      if (bytes.length > 0) {
        out.push({
          protocol: 'SPI',
          hexBytes: bytes.join(' '),
          frameCount: spiFrames.length,
        });
      }
    }
    return out;
  }, [logicCapture?.decodedFrames, decodeBaud]);

  const runChannelFingerprints = async (cap: LogicCaptureResult) => {
    const api = getLogicBusApi();
    if (!api?.AnalyzeCyberdeckLogicChannels) {
      setFingerprints([]);
      return;
    }
    try {
      const fps = await api.AnalyzeCyberdeckLogicChannels(cap);
      setFingerprints(fps || []);
      const carrier = (fps || []).find((f) => f.likelyType === 'CARRIER_38KHZ');
      if (carrier) {
        setExtractCh(carrier.channel);
        setExtractKind('ir');
        setDemod38kHz(true);
      }
    } catch {
      setFingerprints([]);
    }
  };

  const handleCaptureLogic = async () => {
    const api = getLogicBusApi();
    if (!api?.RunCyberdeckLogicCapture) return;
    setBusy(true);
    setMsg(null);
    try {
      const cap = await api.RunCyberdeckLogicCapture({
        channels,
        sampleRateHz,
        sampleCount: 1024,
        triggerChannel: triggerEdge === 'none' ? -1 : triggerCh,
        triggerEdge,
      });
      setLogicCapture(cap);
      setSelectedRange(null);
      setSoloChannel(null);
      setHiddenChannels([]);
      await runChannelFingerprints(cap);
      setMsg({
        kind: 'success',
        text: `Captured ${cap.channelCount}ch (${cap.samples.length} samples @ ${cap.sampleRateHz / 1000} kHz). Drag on canvas to select T1..T2 for crop or channel extraction.`,
      });
    } catch (err: unknown) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleCropLogic = async () => {
    const api = getLogicBusApi();
    if (!api?.CropCyberdeckLogicCapture || !logicCapture || !selectedRange) return;
    setMsg(null);
    try {
      const cropped = await api.CropCyberdeckLogicCapture(
        logicCapture,
        selectedRange.start,
        selectedRange.end
      );
      setLogicCapture(cropped);
      setSelectedRange(null);
      await runChannelFingerprints(cropped);
      setMsg({
        kind: 'success',
        text: `Cropped logic capture to ${cropped.samples.length} samples (${cropped.durationUs} us).`,
      });
    } catch (err: unknown) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleExtractChannelToTx = async () => {
    const api = getLogicBusApi();
    if (!api?.ExtractCyberdeckLogicChannelToSignal || !logicCapture) return;
    setMsg(null);
    const startSample = selectedRange ? selectedRange.start : 0;
    const endSample = selectedRange ? selectedRange.end : logicCapture.samples.length - 1;
    const chLabel = logicCapture.channelNames?.[extractCh] || `CH${extractCh}`;
    try {
      const extracted = await api.ExtractCyberdeckLogicChannelToSignal(
        logicCapture,
        extractCh,
        startSample,
        endSample,
        extractKind,
        demod38kHz,
        `${chLabel} (${extractKind.toUpperCase()})`
      );
      setMsg({
        kind: 'success',
        text: `Extracted ${chLabel} -> ${extracted.protocol || 'RAW'} (${extracted.pulseCount ?? extracted.rawTimingsUs?.length ?? 0} pulses). Ready in 2 · ANALYZE.`,
      });
      onExtractedSignal?.(extracted);
    } catch (err: unknown) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const toggleChannelVisible = (ch: number) => {
    setHiddenChannels((prev) =>
      prev.includes(ch) ? prev.filter((c) => c !== ch) : [...prev, ch]
    );
  };

  const handleSelectSolo = (ch: number) => {
    if (soloChannel === ch) {
      setSoloChannel(null);
      return;
    }
    setSoloChannel(ch);
    setExtractCh(ch);
    const fp = fingerprints.find((f) => f.channel === ch);
    if (fp?.likelyType === 'CARRIER_38KHZ') {
      setExtractKind('ir');
      setDemod38kHz(true);
    }
  };

  const handleCopyDecodedFrames = async () => {
    const frames = logicCapture?.decodedFrames || [];
    if (frames.length === 0) return;
    const text = frames
      .map((f) => `[${f.protocol} CH${f.channel} S${f.startSample}..${f.endSample}] ${f.label}${f.hexValue ? ` (${f.hexValue})` : ''}`)
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedFrames(true);
      setTimeout(() => setCopiedFrames(false), 1400);
    } catch {
      setMsg({ kind: 'error', text: 'Clipboard write unavailable.' });
    }
  };

  const handleDecodeUartFromFingerprint = async (ch: number, hint: string) => {
    const api = getLogicBusApi();
    if (!api?.DecodeCyberdeckLogic || !logicCapture) return;
    const m = hint.match(/~(\d+)\s*baud/i);
    const baud = m ? Number(m[1]) : 115200;
    setDecodeProto('UART');
    setDecodeChA(ch);
    setDecodeBaud(baud);
    try {
      const frames = await api.DecodeCyberdeckLogic(logicCapture, 'UART', ch, decodeChB, decodeChC, baud);
      setLogicCapture((prev) => (prev ? { ...prev, decodedFrames: frames || [] } : prev));
      setMsg({
        kind: 'success',
        text: `Decoded ${(frames || []).length} UART frame(s) on CH${ch} @ ${baud} baud.`,
      });
    } catch (err: unknown) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleDecodeProtocol = async () => {
    const api = getLogicBusApi();
    if (!api?.DecodeCyberdeckLogic || !logicCapture) return;
    try {
      const frames = await api.DecodeCyberdeckLogic(
        logicCapture,
        decodeProto,
        decodeChA,
        decodeChB,
        decodeChC,
        decodeBaud
      );
      setLogicCapture((prev) => (prev ? { ...prev, decodedFrames: frames || [] } : prev));
      setMsg({
        kind: 'success',
        text: `Decoded ${(frames || []).length} ${decodeProto} frame(s).`,
      });
    } catch (err: unknown) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleI2CScan = async () => {
    const api = getLogicBusApi();
    if (!api?.RunCyberdeckI2CScan) return;
    setMsg(null);
    try {
      const res = await api.RunCyberdeckI2CScan();
      setI2cScan(res);
      setMsg({ kind: 'success', text: `I2C scan complete: ${res.devices.length} device(s) found.` });
    } catch (err: unknown) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleOneWireScan = async () => {
    const api = getLogicBusApi();
    if (!api?.RunCyberdeckOneWireScan) return;
    setMsg(null);
    try {
      const res = await api.RunCyberdeckOneWireScan();
      setOneWireScan(res);
      const bad = res.devices.filter((d) => !d.crcOk).length;
      setMsg({
        kind: bad > 0 ? 'error' : 'success',
        text: `1-Wire scan on GP${res.pin}: ${res.devices.length} device(s)${bad > 0 ? `, ${bad} with CRC errors (check the 4.7k pull-up and wiring)` : ''}.`,
      });
    } catch (err: unknown) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleI2CXfer = async () => {
    const api = getLogicBusApi();
    if (!api?.RunCyberdeckI2CXfer) return;
    setMsg(null);
    const cleaned = i2cAddrHex.trim().replace(/^0x/i, '');
    const addr = parseInt(cleaned, 16);
    if (Number.isNaN(addr) || addr < 0x08 || addr > 0x77) {
      setMsg({ kind: 'error', text: 'Invalid 7-bit I2C address (expected 0x08..0x77).' });
      return;
    }
    try {
      const res = await api.RunCyberdeckI2CXfer({
        address: addr,
        writeHex: i2cWriteHex.trim(),
        readLen: i2cReadLen,
        clockHz: 100000,
      });
      setI2cXferResult(res);
      setMsg({ kind: 'success', text: res.summary });
    } catch (err: unknown) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleUartXfer = async () => {
    const api = getLogicBusApi();
    if (!api?.RunCyberdeckUartXfer) return;
    setMsg(null);
    try {
      const textResolved = uartInput.replace(/\\r/g, '\r').replace(/\\n/g, '\n');
      const res = await api.RunCyberdeckUartXfer({
        txHex: uartAsHex ? uartInput.trim() : undefined,
        txText: uartAsHex ? undefined : textResolved,
        baudRate: uartBaud,
        timeoutMs: 250,
      });
      setUartResult(res);
      setMsg({ kind: 'success', text: res.summary });
    } catch (err: unknown) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleSpiTransfer = async () => {
    const api = getLogicBusApi();
    if (!api?.RunCyberdeckSpiTransfer) return;
    setMsg(null);
    try {
      const res = await api.RunCyberdeckSpiTransfer({ txHex: spiTxHex, clockHz: 1000000, mode: 0, csPin: -1 });
      setSpiResult(res);
      setMsg({ kind: 'success', text: res.summary || `SPI transferred ${res.length} byte(s).` });
    } catch (err: unknown) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleApplyGpio = async () => {
    const api = getLogicBusApi();
    if (!api?.SetCyberdeckGpio) return;
    setMsg(null);
    try {
      const st = await api.SetCyberdeckGpio(gpioPin, gpioMode, gpioVal);
      setGpioLast(st);
      setMsg({ kind: 'success', text: `GPIO ${st.pin} (${st.mode}) = ${st.value}.` });
    } catch (err: unknown) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  return (
    <div className="cyberdeck-logic-wrap" role="region" aria-label="Logic Analyzer and Hardware Bus Tools">
      {showProbe && (
        <>
          {/* Logic Capture Controls */}
          <div className="cyberdeck-sdr-toolbar">
        <div className="cyberdeck-sdr-inputs">
          <select
            className="cyber-hud-select"
            aria-label="Logic Channels"
            value={channels}
            onChange={(e) => setChannels(Number(e.target.value))}
          >
            <option value={8}>8 CH (GP2..GP9)</option>
            <option value={16}>16 CH</option>
          </select>
          <select
            className="cyber-hud-select"
            aria-label="Logic Sample Rate"
            value={sampleRateHz}
            onChange={(e) => setSampleRateHz(Number(e.target.value))}
          >
            <option value={100000}>100 kHz</option>
            <option value={1000000}>1 MHz</option>
            <option value={4000000}>4 MHz</option>
            <option value={10000000}>10 MHz</option>
          </select>
          <select
            className="cyber-hud-select"
            aria-label="Trigger Edge"
            value={triggerEdge}
            onChange={(e) => setTriggerEdge(e.target.value as 'none' | 'rising' | 'falling' | 'any')}
          >
            <option value="falling">Trigger: Falling</option>
            <option value="rising">Trigger: Rising</option>
            <option value="any">Trigger: Any Edge</option>
            <option value="none">Trigger: Immediate</option>
          </select>
          {triggerEdge !== 'none' && (
            <label className="cyberdeck-labeled-field">
              <span>Trig CH</span>
              <input
                type="number"
                min={0}
                max={channels - 1}
                className="cyber-hud-input pin-input"
                aria-label="Trigger Channel"
                value={triggerCh}
                onChange={(e) => setTriggerCh(Number(e.target.value))}
              />
            </label>
          )}
          <button
            type="button"
            className="cyber-hud-btn btn-sm btn-primary"
            disabled={!deckStatus.connected || busy}
            onClick={() => void handleCaptureLogic()}
          >
            <CyberIcon name="chart" size={12} /> CAPTURE LOGIC
          </button>
        </div>

        {/* Protocol Decoder Bar */}
        <div className="cyberdeck-sdr-inputs">
          <select
            className="cyber-hud-select"
            aria-label="Decoder Protocol"
            value={decodeProto}
            onChange={(e) => {
              const p = e.target.value as 'UART' | 'I2C' | 'SPI' | 'WIEGAND';
              setDecodeProto(p);
              if (p === 'UART') {
                setDecodeChA(0);
              } else if (p === 'I2C') {
                setDecodeChA(1);
                setDecodeChB(2);
              } else if (p === 'WIEGAND') {
                setDecodeChA(0);
                setDecodeChB(1);
              } else {
                setDecodeChA(3);
                setDecodeChB(4);
                setDecodeChC(5);
              }
            }}
          >
            <option value="UART">Decode: UART</option>
            <option value="I2C">Decode: I2C</option>
            <option value="SPI">Decode: SPI</option>
            <option value="WIEGAND">Decode: Wiegand (D0/D1)</option>
          </select>
          <label className="cyberdeck-labeled-field">
            <span>
              {decodeProto === 'UART'
                ? 'RX'
                : decodeProto === 'I2C'
                  ? 'SDA'
                  : decodeProto === 'WIEGAND'
                    ? 'D0'
                    : 'SCK'}
            </span>
            <input
              type="number"
              min={0}
              max={15}
              className="cyber-hud-input pin-input"
              aria-label="Decoder Channel A"
              value={decodeChA}
              onChange={(e) => setDecodeChA(Number(e.target.value))}
            />
          </label>
          {decodeProto !== 'UART' && (
            <label className="cyberdeck-labeled-field">
              <span>{decodeProto === 'I2C' ? 'SCL' : decodeProto === 'WIEGAND' ? 'D1' : 'MOSI'}</span>
              <input
                type="number"
                min={0}
                max={15}
                className="cyber-hud-input pin-input"
                aria-label="Decoder Channel B"
                value={decodeChB}
                onChange={(e) => setDecodeChB(Number(e.target.value))}
              />
            </label>
          )}
          {decodeProto === 'SPI' && (
            <label className="cyberdeck-labeled-field">
              <span>CS</span>
              <input
                type="number"
                min={-1}
                max={15}
                className="cyber-hud-input pin-input"
                aria-label="Decoder CS Channel"
                value={decodeChC}
                onChange={(e) => setDecodeChC(Number(e.target.value))}
              />
            </label>
          )}
          {decodeProto === 'UART' && (
            <label className="cyberdeck-labeled-field">
              <span>Baud</span>
              <input
                type="number"
                className="cyber-hud-input sdr-freq-input"
                aria-label="UART Baud Rate"
                value={decodeBaud}
                onChange={(e) => setDecodeBaud(Number(e.target.value))}
              />
            </label>
          )}
          <button
            type="button"
            className="cyber-hud-btn btn-sm"
            disabled={!logicCapture}
            onClick={() => void handleDecodeProtocol()}
          >
            DECODE
          </button>
        </div>
      </div>
        </>
      )}

      {msg && (
        <div className={`cyberdeck-subview-toast cyber-banner ${msg.kind === 'error' ? 'cyber-banner-error' : 'cyber-banner-success'}`}>
          <span>{msg.text}</span>
          <button
            type="button"
            className="cyber-hud-btn btn-sm"
            onClick={() => setMsg(null)}
            aria-label="Dismiss message"
          >
            <CyberIcon name="close" size={11} />
          </button>
        </div>
      )}

      {showProbe && (
        <>
          {/* Multi-Channel Digital Waveform Canvas */}
          <div className="cyberdeck-logic-canvas-wrap">
        <SignalAnalyzerView
          mode="logic"
          logicCapture={logicCapture}
          soloChannel={soloChannel}
          visibleChannels={
            logicCapture
              ? Array.from({ length: logicCapture.channelCount || 8 }, (_, idx) => idx).filter(
                  (idx) => !hiddenChannels.includes(idx)
                )
              : undefined
          }
          onLogicRangeSelect={(start, end) => setSelectedRange({ start, end })}
        />
      </div>

      {/* Logic Selection Crop + Wired Channel -> TX Signal Extraction Bar */}
      {logicCapture && logicCapture.samples.length > 0 && (
        <div className="cyberdeck-trim-row cyberdeck-logic-extract-bar">
          <span className="cyberdeck-labeled-field">
            <CyberIcon name="target" size={11} />
            {selectedRange
              ? `RANGE: S${selectedRange.start}..S${selectedRange.end} (${selectedRange.end - selectedRange.start + 1} pts)`
              : `RANGE: ALL (${logicCapture.samples.length} pts)`}
          </span>
          <button
            type="button"
            className="cyber-hud-btn btn-sm"
            disabled={!selectedRange || selectedRange.end - selectedRange.start < 3}
            onClick={() => void handleCropLogic()}
            title="Crop all logic channels to the selected T1..T2 sample window"
          >
            CROP LOGIC
          </button>
          {selectedRange && (
            <button
              type="button"
              className="cyber-hud-btn btn-sm"
              onClick={() => setSelectedRange(null)}
            >
              FULL SPAN
            </button>
          )}
          <label className="cyberdeck-labeled-field">
            <span>CH</span>
            <select
              className="cyber-hud-select"
              aria-label="Extract Channel"
              value={extractCh}
              onChange={(e) => {
                const nextCh = Number(e.target.value);
                setExtractCh(nextCh);
                const fp = fingerprints.find((f) => f.channel === nextCh);
                if (fp?.likelyType === 'CARRIER_38KHZ') {
                  setExtractKind('ir');
                  setDemod38kHz(true);
                }
              }}
            >
              {Array.from({ length: logicCapture.channelCount || 8 }, (_, idx) => (
                <option key={idx} value={idx}>
                  {logicCapture.channelNames?.[idx] || `CH${idx}`}
                </option>
              ))}
            </select>
          </label>
          <select
            className="cyber-hud-select"
            aria-label="Extract Target Carrier"
            value={extractKind}
            onChange={(e) => setExtractKind(e.target.value as 'ir' | 'subghz')}
          >
            <option value="ir">Target: IR (38 kHz)</option>
            <option value="subghz">Target: Sub-GHz (OOK)</option>
          </select>
          <label className="cyberdeck-flash-checkbox">
            <input
              type="checkbox"
              checked={demod38kHz}
              onChange={(e) => setDemod38kHz(e.target.checked)}
            />
            <span>Demod 38 kHz IR LED</span>
          </label>
          <button
            type="button"
            className="cyber-hud-btn btn-sm btn-primary"
            onClick={() => void handleExtractChannelToTx()}
          >
            <CyberIcon name="bolt" size={12} /> EXTRACT CH → TX SIGNAL
          </button>
        </div>
      )}

      {/* Auto Channel Fingerprinting (Blind Pin Probe) */}
      {fingerprints.length > 0 && (
        <div className="cyber-hud-card cyberdeck-subcard">
          <div className="cyberdeck-subcard-title">
            <CyberIcon name="radar" size={12} /> AUTO CHANNEL FINGERPRINT ({fingerprints.filter((f) => f.active).length}/{fingerprints.length} ACTIVE)
            {soloChannel !== null && (
              <button
                type="button"
                className="cyber-pill-btn active"
                onClick={() => setSoloChannel(null)}
              >
                EXIT SOLO (CH{soloChannel})
              </button>
            )}
          </div>
          <div className="cyberdeck-muted-note">
            Classifies every probed pin automatically (clocks, UART baud candidates, 38 kHz IR LED carriers, idle lines). Click SOLO to zoom one pin or HIDE to declutter noisy channels.
          </div>
          <div className="cyberdeck-fingerprint-grid">
            {fingerprints.map((fp) => {
              const isHidden = hiddenChannels.includes(fp.channel);
              const isSolo = soloChannel === fp.channel;
              return (
                <div
                  key={fp.channel}
                  className={`cyberdeck-fp-row ${fp.active ? 'active' : 'idle'} ${isSolo ? 'is-solo' : ''}`}
                >
                  <div className="cyberdeck-fp-head">
                    <span className={`cyberdeck-fp-dot ${fp.active ? 'on' : ''}`} />
                    <span className="cyberdeck-fp-name">{fp.name}</span>
                    <span className="cyberdeck-kv-badge">{fp.likelyType}</span>
                    <div className="cyberdeck-fp-actions">
                      {fp.likelyType === 'UART_CANDIDATE' && (
                        <button
                          type="button"
                          className="cyber-pill-btn"
                          onClick={() => void handleDecodeUartFromFingerprint(fp.channel, fp.hint)}
                          title="Run UART decoder on this channel using estimated baud"
                        >
                          DECODE UART
                        </button>
                      )}
                      <button
                        type="button"
                        className={`cyber-pill-btn ${isSolo ? 'active' : ''}`}
                        onClick={() => handleSelectSolo(fp.channel)}
                        title={`Solo ${fp.name} at full waveform height`}
                      >
                        SOLO
                      </button>
                      <button
                        type="button"
                        className="cyber-pill-btn"
                        onClick={() => toggleChannelVisible(fp.channel)}
                        title={isHidden ? 'Show channel' : 'Hide channel'}
                      >
                        {isHidden ? 'SHOW' : 'HIDE'}
                      </button>
                    </div>
                  </div>
                  <div className="cyberdeck-fp-meta">
                    <span>{fp.transitions} edges · {fp.dutyPercent}% high</span>
                    {fp.estFreqHz > 0 && (
                      <span>
                        ~{fp.estFreqHz >= 1000 ? `${(fp.estFreqHz / 1000).toFixed(1)} kHz` : `${fp.estFreqHz.toFixed(0)} Hz`}
                      </span>
                    )}
                    <span className="cyberdeck-fp-hint">{fp.hint}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Copyable Decoded Protocol Frames Table */}
      {logicCapture && (logicCapture.decodedFrames || []).length > 0 && (
        <div className="cyber-hud-card cyberdeck-subcard">
          <div className="cyberdeck-subcard-title">
            <CyberIcon name="terminal" size={12} /> DECODED FRAMES ({(logicCapture.decodedFrames || []).length})
            <button
              type="button"
              className="cyber-hud-btn btn-sm"
              onClick={() => void handleCopyDecodedFrames()}
            >
              <CyberIcon name={copiedFrames ? 'check' : 'copy'} size={11} />{' '}
              {copiedFrames ? 'COPIED' : 'COPY FRAMES'}
            </button>
          </div>
          <div className="cyberdeck-muted-note">
            Protocol bytes extracted by the UART / I2C / SPI decoders from the captured samples above.
          </div>
          {decodedBusPresets.length > 0 && (
            <div className="cyberdeck-bus-handoff-row">
              {decodedBusPresets.map((p) => (
                <div key={p.protocol} className="cyberdeck-bus-handoff-chip">
                  <span className="cyberdeck-kv-badge">{p.protocol}</span>
                  <span className="cyberdeck-mono-inline">
                    {p.addressHex ? `${p.addressHex} -> ` : ''}
                    {p.hexBytes || '(scan)'}
                    {p.asciiText ? ` "${p.asciiText}"` : ''}
                  </span>
                  {onSendBusPreset && (
                    <button
                      type="button"
                      className="cyber-pill-btn active"
                      onClick={() => onSendBusPreset(p)}
                      title={`Load ${p.protocol} bytes into BUS TOOLS console`}
                    >
                      SEND {p.protocol} TO BUS TOOLS
                    </button>
                  )}
                  {onSaveBusQuickhack && (
                    <button
                      type="button"
                      className="cyber-pill-btn"
                      onClick={() => onSaveBusQuickhack(p)}
                      title={`Save ${p.protocol} command as a Vault Quickhack`}
                    >
                      SAVE QUICKHACK
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
          <div className="cyberdeck-decoded-table">
            {(logicCapture.decodedFrames || []).slice(0, 64).map((fr, idx) => (
              <div key={`${fr.protocol}-${fr.startSample}-${idx}`} className="cyberdeck-decoded-row">
                <span className="cyberdeck-kv-badge">{fr.protocol}</span>
                <span>CH{fr.channel}</span>
                <span className="cyberdeck-muted-note">
                  S{fr.startSample}..{fr.endSample}
                </span>
                <strong>{fr.label}</strong>
                {fr.hexValue && <span className="cyberdeck-muted-note">{fr.hexValue}</span>}
              </div>
            ))}
          </div>
        </div>
      )}
        </>
      )}

      {/* Hardware Bus Deck (I2C, SPI, UART, GPIO) */}
      {showBus && (
      <div className="cyberdeck-subgrid">
        {/* 1-Wire / iButton ROM scanner (Pico, EXT2 pin 12) */}
        <div className="cyber-hud-card cyberdeck-subcard">
          <div className="cyberdeck-subcard-title">
            <CyberIcon name="serial" size={12} /> 1-WIRE / IBUTTON ROM SCANNER
          </div>
          <button
            type="button"
            className="cyber-hud-btn btn-sm btn-primary"
            disabled={!deckStatus.connected}
            onClick={() => void handleOneWireScan()}
          >
            SEARCH ROM (EXT2 PIN 12)
          </button>
          {oneWireScan && (
            <div className="cyberdeck-recent-list">
              {oneWireScan.devices.length === 0 ? (
                <span className="cyberdeck-muted-note">No 1-Wire device answered the reset pulse.</span>
              ) : (
                oneWireScan.devices.map((d) => (
                  <div key={d.romHex} className="cyberdeck-slot-chip occupied" title={`ROM ${d.romHex}`}>
                    <span className="slot-idx">{d.familyHex}</span>
                    <span className="slot-name">
                      {d.knownDevice} · {d.serialHex} · {d.crcOk ? 'CRC OK' : 'CRC ERROR'}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* I2C Scanner + Register Read/Write */}
        <div className="cyber-hud-card cyberdeck-subcard">
          <div className="cyberdeck-subcard-title">
            <CyberIcon name="serial" size={12} /> I2C BUS SCANNER &amp; REGISTER R/W
          </div>
          <button
            type="button"
            className="cyber-hud-btn btn-sm btn-primary"
            disabled={!deckStatus.connected}
            onClick={() => void handleI2CScan()}
          >
            SCAN I2C (0x08..0x77)
          </button>
          {i2cScan && (
            <div className="cyberdeck-recent-list">
              {i2cScan.devices.length === 0 ? (
                <span className="cyberdeck-muted-note">No I2C slave devices responded.</span>
              ) : (
                i2cScan.devices.map((d) => (
                  <button
                    key={d.addressHex}
                    type="button"
                    className="cyberdeck-slot-chip occupied cyberdeck-clickable-chip"
                    onClick={() => setI2cAddrHex(d.addressHex)}
                    title={`Select ${d.addressHex} (${d.knownChip}) for register R/W`}
                  >
                    <span className="slot-idx">{d.addressHex}</span>
                    <span className="slot-name">{d.knownChip}</span>
                  </button>
                ))
              )}
            </div>
          )}
          <div className="cyberdeck-slot-upload-row">
            <label className="cyberdeck-labeled-field">
              <span>Addr</span>
              <input
                type="text"
                className="cyber-hud-input pin-input"
                aria-label="I2C Target Address"
                value={i2cAddrHex}
                onChange={(e) => setI2cAddrHex(e.target.value)}
              />
            </label>
            <label className="cyberdeck-labeled-field">
              <span>Write/Reg</span>
              <input
                type="text"
                className="cyber-hud-input sdr-freq-input"
                aria-label="I2C Write Hex"
                placeholder="D0"
                value={i2cWriteHex}
                onChange={(e) => setI2cWriteHex(e.target.value)}
              />
            </label>
            <label className="cyberdeck-labeled-field">
              <span>Read B</span>
              <input
                type="number"
                min={0}
                max={128}
                className="cyber-hud-input pin-input"
                aria-label="I2C Read Length"
                value={i2cReadLen}
                onChange={(e) => setI2cReadLen(Number(e.target.value))}
              />
            </label>
            <button
              type="button"
              className="cyber-hud-btn btn-sm"
              disabled={!deckStatus.connected}
              onClick={() => void handleI2CXfer()}
            >
              I2C XFER
            </button>
          </div>
          {i2cXferResult && (
            <div className="cyberdeck-diff-summary">
              {i2cXferResult.addressHex} RX: {i2cXferResult.rxHex || '(none)'}
              {i2cXferResult.rxAscii ? ` · ASCII "${i2cXferResult.rxAscii}"` : ''}
            </div>
          )}
        </div>

        {/* SPI + UART + GPIO */}
        <div className="cyber-hud-card cyberdeck-subcard">
          <div className="cyberdeck-subcard-title">
            <CyberIcon name="bolt" size={12} /> SPI / UART CONSOLE &amp; GPIO
          </div>
          <div className="cyberdeck-sdr-presets">
            {SPI_PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                className="cyber-pill-btn"
                onClick={() => setSpiTxHex(p.hex)}
              >
                {p.label}
              </button>
            ))}
          </div>
          <div className="cyberdeck-slot-upload-row">
            <input
              type="text"
              className="cyber-hud-input"
              aria-label="SPI TX Hex"
              value={spiTxHex}
              onChange={(e) => setSpiTxHex(e.target.value)}
            />
            <button
              type="button"
              className="cyber-hud-btn btn-sm btn-primary"
              disabled={!deckStatus.connected}
              onClick={() => void handleSpiTransfer()}
            >
              SPI XFER
            </button>
          </div>
          {spiResult && (
            <div className="cyberdeck-diff-summary">
              RX: {spiResult.rxHex}
              {spiResult.summary ? ` · ${spiResult.summary}` : ''}
            </div>
          )}
          <div className="cyberdeck-slot-upload-row">
            <input
              type="text"
              className="cyber-hud-input"
              aria-label="UART Raw Payload"
              placeholder={uartAsHex ? '41 54 0D 0A' : 'AT\\r\\n'}
              value={uartInput}
              onChange={(e) => setUartInput(e.target.value)}
            />
            <input
              type="number"
              className="cyber-hud-input sdr-freq-input"
              aria-label="UART Transfer Baud"
              value={uartBaud}
              onChange={(e) => setUartBaud(Number(e.target.value))}
            />
            <label className="cyberdeck-flash-checkbox">
              <input
                type="checkbox"
                checked={uartAsHex}
                onChange={(e) => setUartAsHex(e.target.checked)}
              />
              <span>Hex</span>
            </label>
            <button
              type="button"
              className="cyber-hud-btn btn-sm"
              disabled={!deckStatus.connected}
              onClick={() => void handleUartXfer()}
            >
              UART XFER
            </button>
          </div>
          {uartResult && (
            <div className="cyberdeck-diff-summary">
              UART RX: {uartResult.rxAscii || '(empty)'} [{uartResult.rxHex || '-'}]
            </div>
          )}
          <div className="cyberdeck-slot-upload-row">
            <input
              type="number"
              className="cyber-hud-input pin-input"
              aria-label="GPIO Pin"
              value={gpioPin}
              onChange={(e) => setGpioPin(Number(e.target.value))}
            />
            <select
              className="cyber-hud-select"
              aria-label="GPIO Mode"
              value={gpioMode}
              onChange={(e) => setGpioMode(e.target.value as 'output' | 'input' | 'input_pullup')}
            >
              <option value="output">OUT</option>
              <option value="input">IN</option>
              <option value="input_pullup">IN_PU</option>
            </select>
            {gpioMode === 'output' && (
              <select
                className="cyber-hud-select"
                aria-label="GPIO Level"
                value={gpioVal}
                onChange={(e) => setGpioVal(Number(e.target.value))}
              >
                <option value={1}>HIGH</option>
                <option value={0}>LOW</option>
              </select>
            )}
            <button
              type="button"
              className="cyber-hud-btn btn-sm"
              disabled={!deckStatus.connected}
              onClick={() => void handleApplyGpio()}
            >
              SET GPIO
            </button>
          </div>
          {gpioLast && (
            <span className="cyberdeck-muted-note">
              Last GPIO {gpioLast.pin}: {gpioLast.mode} = {gpioLast.value}
            </span>
          )}
        </div>
      </div>
      )}
    </div>
  );
}
