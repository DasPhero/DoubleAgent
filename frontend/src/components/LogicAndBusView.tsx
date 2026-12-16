import React, { useState } from 'react';
import { CyberIcon } from './CyberIcon';
import { SignalAnalyzerView } from './SignalAnalyzerView';
import type {
  BusI2CScanResult,
  BusSpiTransferRequest,
  BusSpiTransferResult,
  DecodedBusFrame,
  DeckDeviceInfo,
  GpioPinState,
  HidMacroRequest,
  LogicCaptureRequest,
  LogicCaptureResult,
  PwmConfig,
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
  RunCyberdeckI2CScan?: () => Promise<BusI2CScanResult>;
  RunCyberdeckSpiTransfer?: (req: BusSpiTransferRequest) => Promise<BusSpiTransferResult>;
  SetCyberdeckGpio?: (pin: number, mode: string, value: number) => Promise<GpioPinState>;
  SetCyberdeckPwm?: (cfg: PwmConfig) => Promise<void>;
  ExecuteCyberdeckHidMacro?: (req: HidMacroRequest) => Promise<void>;
}

function getLogicBusApi(): LogicBusWailsApi | undefined {
  const win = window as unknown as { go?: { main?: { App?: LogicBusWailsApi } } };
  return win.go?.main?.App;
}

export interface LogicAndBusViewProps {
  deckStatus: DeckDeviceInfo;
}

export function LogicAndBusView({ deckStatus }: LogicAndBusViewProps): React.JSX.Element {
  const [channels, setChannels] = useState<number>(8);
  const [sampleRateHz, setSampleRateHz] = useState<number>(1000000);
  const [triggerCh, setTriggerCh] = useState<number>(0);
  const [triggerEdge, setTriggerEdge] = useState<'none' | 'rising' | 'falling' | 'any'>('falling');
  const [logicCapture, setLogicCapture] = useState<LogicCaptureResult | null>(null);

  const [decodeProto, setDecodeProto] = useState<'UART' | 'I2C' | 'SPI'>('UART');
  const [decodeChA, setDecodeChA] = useState<number>(0);
  const [decodeChB, setDecodeChB] = useState<number>(1);
  const [decodeChC, setDecodeChC] = useState<number>(5);
  const [decodeBaud, setDecodeBaud] = useState<number>(115200);

  const [i2cScan, setI2cScan] = useState<BusI2CScanResult | null>(null);
  const [spiTxHex, setSpiTxHex] = useState<string>('9F 00 00 00');
  const [spiResult, setSpiResult] = useState<BusSpiTransferResult | null>(null);

  const [gpioPin, setGpioPin] = useState<number>(25);
  const [gpioMode, setGpioMode] = useState<'output' | 'input' | 'input_pullup'>('output');
  const [gpioVal, setGpioVal] = useState<number>(1);
  const [gpioLast, setGpioLast] = useState<GpioPinState | null>(null);

  const [hidScript, setHidScript] = useState<string>('STRING echo doubleagent\nENTER');
  const [hidArmed, setHidArmed] = useState<boolean>(false);

  const [msg, setMsg] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const [busy, setBusy] = useState<boolean>(false);

  const hasHid = (deckStatus.modules || []).includes('hid');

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
      setMsg({
        kind: 'success',
        text: `Captured ${cap.channelCount}ch (${cap.samples.length} samples @ ${cap.sampleRateHz / 1000} kHz). Click to place T1, Shift+Click for T2.`,
      });
    } catch (err: unknown) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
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

  const handleRunHid = async () => {
    const api = getLogicBusApi();
    if (!api?.ExecuteCyberdeckHidMacro) return;
    setMsg(null);
    try {
      await api.ExecuteCyberdeckHidMacro({
        name: 'Cyberdeck HID Macro',
        script: hidScript,
        keyDelayMs: 15,
        confirmArmed: hidArmed,
      });
      setMsg({ kind: 'success', text: 'USB-HID macro executed on Pi Pico.' });
    } catch (err: unknown) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  return (
    <div className="cyberdeck-logic-wrap" role="region" aria-label="Logic Analyzer and Hardware Bus Tools">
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
              const p = e.target.value as 'UART' | 'I2C' | 'SPI';
              setDecodeProto(p);
              if (p === 'UART') {
                setDecodeChA(0);
              } else if (p === 'I2C') {
                setDecodeChA(1);
                setDecodeChB(2);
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
          </select>
          <label className="cyberdeck-labeled-field">
            <span>{decodeProto === 'UART' ? 'RX' : decodeProto === 'I2C' ? 'SDA' : 'SCK'}</span>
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
              <span>{decodeProto === 'I2C' ? 'SCL' : 'MOSI'}</span>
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

      {msg && (
        <div className={`cyber-banner ${msg.kind === 'error' ? 'cyber-banner-error' : 'cyber-banner-success'}`}>
          <span>{msg.text}</span>
        </div>
      )}

      {/* Multi-Channel Digital Waveform Canvas */}
      <div className="cyberdeck-logic-canvas-wrap">
        <SignalAnalyzerView mode="logic" logicCapture={logicCapture} />
      </div>

      {/* Hardware Bus & USB-HID Deck */}
      <div className="cyberdeck-subgrid">
        {/* I2C Scanner */}
        <div className="cyber-hud-card cyberdeck-subcard">
          <div className="cyberdeck-subcard-title">
            <CyberIcon name="serial" size={12} /> I2C BUS SCANNER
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
                  <div key={d.addressHex} className="cyberdeck-slot-chip occupied">
                    <span className="slot-idx">{d.addressHex}</span>
                    <span className="slot-name">{d.knownChip}</span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* SPI + GPIO */}
        <div className="cyber-hud-card cyberdeck-subcard">
          <div className="cyberdeck-subcard-title">
            <CyberIcon name="bolt" size={12} /> SPI HEX TRANSFER &amp; GPIO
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
              XFER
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
              SET
            </button>
          </div>
          {gpioLast && (
            <span className="cyberdeck-muted-note">
              Last GPIO {gpioLast.pin}: {gpioLast.mode} = {gpioLast.value}
            </span>
          )}
        </div>

        {/* USB-HID Macro Runner (Pi Pico only) */}
        <div className="cyber-hud-card cyberdeck-subcard">
          <div className="cyberdeck-subcard-title">
            <CyberIcon name="keyboard" size={12} /> USB-HID MACRO (RP2040)
          </div>
          <textarea
            className="cyber-textarea"
            rows={2}
            aria-label="USB-HID Macro Script"
            value={hidScript}
            onChange={(e) => setHidScript(e.target.value)}
          />
          <label className="cyberdeck-flash-checkbox">
            <input
              type="checkbox"
              checked={hidArmed}
              onChange={(e) => setHidArmed(e.target.checked)}
            />
            <span>ARM USB-HID keystrokes (authorized lab only)</span>
          </label>
          <button
            type="button"
            className="cyber-hud-btn btn-sm btn-danger"
            disabled={!deckStatus.connected || !hasHid || !hidArmed}
            onClick={() => void handleRunHid()}
          >
            <CyberIcon name="play" size={12} /> RUN HID MACRO
          </button>
          {!hasHid && deckStatus.connected && (
            <span className="cyberdeck-muted-note">
              Requires Raspberry Pi Pico (RP2040 native USB-HID).
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
