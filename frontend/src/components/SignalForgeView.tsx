import React, { useEffect, useRef, useState } from 'react';
import { CyberIcon } from './CyberIcon';
import { SignalAnalyzerView } from './SignalAnalyzerView';
import type {
  DeckDeviceInfo,
  EncodeMessageRequest,
  EncodeMessageResult,
  ForgeProtocolRequest,
  HidMacroRequest,
  MifareBlock0Result,
  QuickhackItem,
  SignalCapture,
  WiegandFrame,
  WiegandTxRequest,
} from '../types/cyberdeck';

interface ForgeWailsApi {
  ForgeCyberdeckProtocolSignal?: (req: ForgeProtocolRequest) => Promise<SignalCapture>;
  EncodeCyberdeckMessage?: (req: EncodeMessageRequest) => Promise<EncodeMessageResult>;
  BuildCyberdeckMifareBlock0?: (
    uidHex: string,
    sakHex: string,
    atqaHex: string,
    mfgHex: string
  ) => Promise<MifareBlock0Result>;
  ExecuteCyberdeckHidMacro?: (req: HidMacroRequest) => Promise<void>;
  UploadCyberdeckSlot?: (slot: number, qh: QuickhackItem) => Promise<DeckDeviceInfo>;
  EncodeCyberdeckWiegand?: (bitLen: number, fc: number, card: number) => Promise<WiegandFrame>;
  SendCyberdeckWiegand?: (req: WiegandTxRequest) => Promise<WiegandFrame>;
}

const DUCKY_SNIPPETS = [
  { label: 'STRING', text: 'STRING ' },
  { label: 'ENTER', text: 'ENTER' },
  { label: 'DELAY 500', text: 'DELAY 500' },
  { label: 'GUI r', text: 'GUI r' },
  { label: 'CTRL c', text: 'CTRL c' },
  { label: 'ALT F4', text: 'ALT F4' },
  { label: 'TAB', text: 'TAB' },
];

function getForgeApi(): ForgeWailsApi | undefined {
  const win = window as unknown as { go?: { main?: { App?: ForgeWailsApi } } };
  return win.go?.main?.App;
}

export interface SignalForgeViewProps {
  deckStatus: DeckDeviceInfo;
  onSignalForged: (cap: SignalCapture, openAnalyze: boolean) => void;
  onReplayCapture: (cap: SignalCapture) => void;
  onSaveAsQuickhack: (cap: SignalCapture) => void;
  onOpenRfidMagic: () => void;
}

export function SignalForgeView({
  deckStatus,
  onSignalForged,
  onReplayCapture,
  onSaveAsQuickhack,
  onOpenRfidMagic,
}: SignalForgeViewProps): React.JSX.Element {
  const [forgeTab, setForgeTab] = useState<'protocol' | 'message' | 'mifare' | 'hid' | 'wiegand'>('protocol');
  const [msg, setMsg] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);

  useEffect(() => {
    if (!msg || msg.kind !== 'success') return;
    const timer = window.setTimeout(() => setMsg(null), 4500);
    return () => window.clearTimeout(timer);
  }, [msg]);

  // Tab A: Protocol Frame Builder
  type ForgeProto = 'NEC' | 'SAMSUNG32' | 'SONY_SIRC12' | 'RC5' | 'EV1527' | 'CAME12' | 'CAME24' | 'NICE_FLO12' | 'NICE_FLO24';
  const [proto, setProto] = useState<ForgeProto>('NEC');
  const isSubGhzProto = proto === 'EV1527' || proto === 'CAME12' || proto === 'CAME24' || proto === 'NICE_FLO12' || proto === 'NICE_FLO24';
  const [addrHex, setAddrHex] = useState<string>('0x00');
  const [cmdHex, setCmdHex] = useState<string>('0x45');
  const [evCodeHex, setEvCodeHex] = useState<string>('0xA1B2C3');
  const [evFreqMHz, setEvFreqMHz] = useState<number>(433.92);
  const [evTeUs, setEvTeUs] = useState<number>(350);
  const [rc5Toggle, setRc5Toggle] = useState<boolean>(false);
  const [forgeName, setForgeName] = useState<string>('');
  const [forgedCapture, setForgedCapture] = useState<SignalCapture | null>(null);

  // Tab B: Multi-Carrier Message Encoder
  const [carrier, setCarrier] = useState<'subghz_ook' | 'ir_nec_stream' | 'uart_8n1' | 'spi_hex' | 'nfc_ndef'>('subghz_ook');
  const [inputFormat, setInputFormat] = useState<'text' | 'hex'>('text');
  const [messageInput, setMessageInput] = useState<string>('DOUBLEAGENT');
  const [encFreqMHz, setEncFreqMHz] = useState<number>(433.92);
  const [encBitUs, setEncBitUs] = useState<number>(450);
  const [encIrAddr, setEncIrAddr] = useState<string>('0x00');
  const [encNdefType, setEncNdefType] = useState<'text' | 'uri'>('text');
  const [encodedResult, setEncodedResult] = useState<EncodeMessageResult | null>(null);
  const [copiedHex, setCopiedHex] = useState<boolean>(false);

  // Tab C: MIFARE Block 0 Live-BCC Builder
  const [uidHex, setUidHex] = useState<string>('04 A2 3F 11');
  const [sakHex, setSakHex] = useState<string>('08');
  const [atqaHex, setAtqaHex] = useState<string>('0400');
  const [mfgHex, setMfgHex] = useState<string>('6263646566676869');
  const [block0Res, setBlock0Res] = useState<MifareBlock0Result | null>(null);
  const [copiedBlock0, setCopiedBlock0] = useState<boolean>(false);

  // Tab D: USB-HID DuckyScript (RP2040)
  const [hidScript, setHidScript] = useState<string>('STRING echo doubleagent\nENTER');
  const [hidArmed, setHidArmed] = useState<boolean>(false);
  const [txBusy, setTxBusy] = useState<boolean>(false);
  const txBusyRef = useRef<boolean>(false);
  const [hidSlotNum, setHidSlotNum] = useState<number>(1);
  const [hidSlotTrigger, setHidSlotTrigger] = useState<'button' | 'boot' | 'interval'>('button');
  const hasHid = (deckStatus.modules || []).includes('hid');

  // Tab E: Wiegand 26 / 34-bit Builder & GPIO TX
  const [wiegandBits, setWiegandBits] = useState<26 | 34>(26);
  const [wiegandFC, setWiegandFC] = useState<number>(123);
  const [wiegandCN, setWiegandCN] = useState<number>(45678);
  const [wiegandFrame, setWiegandFrame] = useState<WiegandFrame | null>(null);

  const handleEncodeWiegand = async () => {
    const api = getForgeApi();
    if (!api?.EncodeCyberdeckWiegand) return;
    setMsg(null);
    try {
      const f = await api.EncodeCyberdeckWiegand(wiegandBits, wiegandFC, wiegandCN);
      setWiegandFrame(f);
      setMsg({ kind: 'success', text: f.summary });
    } catch (err: unknown) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleSendWiegand = async () => {
    const api = getForgeApi();
    if (!api?.SendCyberdeckWiegand || txBusyRef.current) return;
    txBusyRef.current = true;
    setTxBusy(true);
    setMsg(null);
    try {
      const f = await api.SendCyberdeckWiegand({
        bitLength: wiegandBits,
        facilityCode: wiegandFC,
        cardNumber: wiegandCN,
        pulseUs: 50,
        intervalUs: 2000,
      });
      setWiegandFrame(f);
      setMsg({ kind: 'success', text: `Transmitted Wiegand D0/D1: ${f.summary}` });
    } catch (err: unknown) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      txBusyRef.current = false;
      setTxBusy(false);
    }
  };

  const appendDuckySnippet = (snippet: string) => {
    setHidScript((prev) => (prev.trim() ? `${prev.trimEnd()}\n${snippet}` : snippet));
  };

  const handleRunHid = async () => {
    const api = getForgeApi();
    if (!api?.ExecuteCyberdeckHidMacro || txBusyRef.current) return;
    txBusyRef.current = true;
    setTxBusy(true);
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
    } finally {
      // One arm = one run: keystroke injection always needs a fresh confirmation.
      setHidArmed(false);
      txBusyRef.current = false;
      setTxBusy(false);
    }
  };

  const handleLoadHidToPicoSlot = async () => {
    const api = getForgeApi();
    if (!api?.UploadCyberdeckSlot) return;
    setMsg(null);
    try {
      await api.UploadCyberdeckSlot(hidSlotNum, {
        id: `qh-hid-slot-${hidSlotNum}`,
        name: `HID Slot #${hidSlotNum}`,
        kind: 'hid',
        category: 'USB-HID',
        description: 'Standalone RP2040 USB-HID DuckyScript macro.',
        howItWorks: 'Persisted in RP2040 LittleFS and replayed over native USB-HID.',
        requiredModules: ['hid'],
        action: 'hid_run',
        triggerMode: hidSlotTrigger,
        intervalSec: hidSlotTrigger === 'interval' ? 60 : 0,
        parameters: {
          script: hidScript,
          key_delay_ms: '15',
        },
      });
      setMsg({
        kind: 'success',
        text: `Loaded USB-HID DuckyScript into Pico Flash Slot #${hidSlotNum} (${hidSlotTrigger}).`,
      });
    } catch (err: unknown) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleBuildProtocol = async () => {
    const api = getForgeApi();
    if (!api?.ForgeCyberdeckProtocolSignal) return;
    setMsg(null);
    try {
      const cap = await api.ForgeCyberdeckProtocolSignal({
        protocol: proto,
        addressHex: addrHex,
        commandHex: cmdHex,
        codeHex: isSubGhzProto ? evCodeHex : undefined,
        frequencyMHz: isSubGhzProto ? evFreqMHz : undefined,
        teUs: isSubGhzProto ? evTeUs : undefined,
        toggleBit: rc5Toggle,
        name: forgeName.trim() || undefined,
      });
      setForgedCapture(cap);
      onSignalForged(cap, false);
      setMsg({
        kind: 'success',
        text: `Forged ${cap.protocol || proto} signal (${cap.pulseCount ?? cap.rawTimingsUs?.length ?? 0} pulses). Ready to replay, inspect, or save.`,
      });
    } catch (err: unknown) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleEncodeMessage = async () => {
    const api = getForgeApi();
    if (!api?.EncodeCyberdeckMessage) return;
    setMsg(null);
    try {
      const res = await api.EncodeCyberdeckMessage({
        carrier,
        input: messageInput,
        inputFormat,
        frequencyMHz: encFreqMHz,
        bitUs: encBitUs,
        addressHex: encIrAddr,
        ndefType: encNdefType,
      });
      setEncodedResult(res);
      if (res.capture) {
        onSignalForged(res.capture, false);
      }
      setMsg({ kind: 'success', text: res.summary });
    } catch (err: unknown) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleBuildBlock0 = async () => {
    const api = getForgeApi();
    if (!api?.BuildCyberdeckMifareBlock0) return;
    setMsg(null);
    try {
      const res = await api.BuildCyberdeckMifareBlock0(uidHex, sakHex, atqaHex, mfgHex);
      setBlock0Res(res);
      setMsg({ kind: 'success', text: res.summary });
    } catch (err: unknown) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const copyText = async (text: string, setFlag: (v: boolean) => void) => {
    try {
      await navigator.clipboard.writeText(text);
      setFlag(true);
      setTimeout(() => setFlag(false), 1400);
    } catch {
      setMsg({ kind: 'error', text: 'Clipboard write unavailable.' });
    }
  };

  return (
    <div className="cyber-hud-card cyberdeck-subcard cyberdeck-forge-card" role="region" aria-label="Signal Forge and Multi-Carrier Encoder">
      <div className="cyberdeck-subcard-title">
        <CyberIcon name="bolt" size={12} /> SIGNAL FORGE &amp; MULTI-CARRIER ENCODER
        <div className="cyberdeck-subtab-row" role="tablist" aria-label="Forge Builders">
          <button
            type="button"
            role="tab"
            aria-selected={forgeTab === 'protocol'}
            className={`cyber-pill-btn ${forgeTab === 'protocol' ? 'active' : ''}`}
            onClick={() => setForgeTab('protocol')}
          >
            PROTOCOL BUILDER
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={forgeTab === 'message'}
            className={`cyber-pill-btn ${forgeTab === 'message' ? 'active' : ''}`}
            onClick={() => setForgeTab('message')}
          >
            MESSAGE ENCODER
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={forgeTab === 'mifare'}
            className={`cyber-pill-btn ${forgeTab === 'mifare' ? 'active' : ''}`}
            onClick={() => setForgeTab('mifare')}
          >
            MIFARE BLOCK 0 (BCC)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={forgeTab === 'hid'}
            className={`cyber-pill-btn ${forgeTab === 'hid' ? 'active' : ''}`}
            onClick={() => setForgeTab('hid')}
          >
            USB-HID DUCKYSCRIPT
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={forgeTab === 'wiegand'}
            className={`cyber-pill-btn ${forgeTab === 'wiegand' ? 'active' : ''}`}
            onClick={() => setForgeTab('wiegand')}
          >
            WIEGAND 26 / 34
          </button>
        </div>
      </div>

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

      {/* TAB A: PROTOCOL FRAME BUILDER */}
      {forgeTab === 'protocol' && (
        <div className="cyberdeck-forge-section">
          <div className="cyberdeck-sdr-inputs">
            <label className="cyberdeck-labeled-field">
              <span>Protocol</span>
              <select
                className="cyber-hud-select"
                aria-label="Forge Protocol"
                value={proto}
                onChange={(e) => {
                  const next = e.target.value as ForgeProto;
                  setProto(next);
                  if (next === 'EV1527') {
                    setEvTeUs(350);
                    setEvCodeHex('0xA1B2C3');
                  } else if (next === 'CAME12') {
                    setEvTeUs(320);
                    setEvCodeHex('0x5A3');
                  } else if (next === 'CAME24') {
                    setEvTeUs(320);
                    setEvCodeHex('0xA1B2C3');
                  } else if (next === 'NICE_FLO12') {
                    setEvTeUs(700);
                    setEvCodeHex('0x5A3');
                  } else if (next === 'NICE_FLO24') {
                    setEvTeUs(700);
                    setEvCodeHex('0xA1B2C3');
                  }
                }}
              >
                <option value="NEC">IR: NEC (38 kHz)</option>
                <option value="SAMSUNG32">IR: Samsung 32-bit (38 kHz)</option>
                <option value="SONY_SIRC12">IR: Sony SIRC 12-bit (40 kHz)</option>
                <option value="RC5">IR: Philips RC5 (36 kHz)</option>
                <option value="EV1527">Sub-GHz: EV1527 / PT2262 (OOK)</option>
                <option value="CAME12">Sub-GHz: CAME 12-bit Gate (OOK, 320 us)</option>
                <option value="CAME24">Sub-GHz: CAME 24-bit Gate (OOK, 320 us)</option>
                <option value="NICE_FLO12">Sub-GHz: NICE FLO 12-bit Gate (OOK, 700 us)</option>
                <option value="NICE_FLO24">Sub-GHz: NICE FLO 24-bit Gate (OOK, 700 us)</option>
              </select>
            </label>

            {isSubGhzProto ? (
              <>
                <label className="cyberdeck-labeled-field">
                  <span>{proto === 'CAME12' || proto === 'NICE_FLO12' ? '12-bit Code' : '24-bit Code'}</span>
                  <input
                    type="text"
                    className="cyber-hud-input sdr-freq-input"
                    aria-label="EV1527 24-bit Code"
                    value={evCodeHex}
                    onChange={(e) => setEvCodeHex(e.target.value)}
                  />
                </label>
                <label className="cyberdeck-labeled-field">
                  <span>Freq MHz</span>
                  <input
                    type="number"
                    step="0.01"
                    className="cyber-hud-input sdr-freq-input"
                    aria-label="EV1527 Frequency MHz"
                    value={evFreqMHz}
                    onChange={(e) => setEvFreqMHz(Number(e.target.value))}
                  />
                </label>
                <label className="cyberdeck-labeled-field">
                  <span>Te (us)</span>
                  <input
                    type="number"
                    min={150}
                    max={1500}
                    className="cyber-hud-input pin-input"
                    aria-label="EV1527 Pulse Te us"
                    value={evTeUs}
                    onChange={(e) => setEvTeUs(Number(e.target.value))}
                  />
                </label>
              </>
            ) : (
              <>
                <label className="cyberdeck-labeled-field">
                  <span>Address</span>
                  <input
                    type="text"
                    className="cyber-hud-input pin-input"
                    aria-label="Protocol Address Hex"
                    value={addrHex}
                    onChange={(e) => setAddrHex(e.target.value)}
                  />
                </label>
                <label className="cyberdeck-labeled-field">
                  <span>Command</span>
                  <input
                    type="text"
                    className="cyber-hud-input pin-input"
                    aria-label="Protocol Command Hex"
                    value={cmdHex}
                    onChange={(e) => setCmdHex(e.target.value)}
                  />
                </label>
                {proto === 'RC5' && (
                  <label className="cyberdeck-flash-checkbox">
                    <input
                      type="checkbox"
                      checked={rc5Toggle}
                      onChange={(e) => setRc5Toggle(e.target.checked)}
                    />
                    <span>Toggle Bit</span>
                  </label>
                )}
              </>
            )}

            <label className="cyberdeck-labeled-field">
              <span>Label</span>
              <input
                type="text"
                className="cyber-hud-input"
                aria-label="Forged Signal Name"
                placeholder="Optional signal name..."
                value={forgeName}
                onChange={(e) => setForgeName(e.target.value)}
              />
            </label>

            <button
              type="button"
              className="cyber-hud-btn btn-sm btn-primary"
              onClick={() => void handleBuildProtocol()}
            >
              <CyberIcon name="bolt" size={12} /> SYNTHESIZE FRAME
            </button>
          </div>

          {forgedCapture && (
            <>
              <div className="cyberdeck-analyzer-wrap">
                <SignalAnalyzerView mode="pulse" pulseCapture={forgedCapture} />
              </div>
              <div className="cyberdeck-action-bar">
                <button
                  type="button"
                  className="cyber-btn cyber-btn-sm cyber-btn-primary"
                  disabled={!deckStatus.connected}
                  onClick={() => onReplayCapture(forgedCapture)}
                >
                  <CyberIcon name="play" size={12} /> REPLAY NOW
                </button>
                <button
                  type="button"
                  className="cyber-hud-btn btn-sm"
                  onClick={() => onSignalForged(forgedCapture, true)}
                >
                  <CyberIcon name="wave" size={12} /> OPEN IN 2 · ANALYZE
                </button>
                <button
                  type="button"
                  className="cyber-hud-btn btn-sm"
                  onClick={() => onSaveAsQuickhack(forgedCapture)}
                >
                  <CyberIcon name="save" size={12} /> SAVE AS QUICKHACK
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB B: MULTI-CARRIER MESSAGE ENCODER */}
      {forgeTab === 'message' && (
        <div className="cyberdeck-forge-section">
          <div className="cyberdeck-sdr-inputs">
            <label className="cyberdeck-labeled-field">
              <span>Target Carrier</span>
              <select
                className="cyber-hud-select"
                aria-label="Message Target Carrier"
                value={carrier}
                onChange={(e) =>
                  setCarrier(
                    e.target.value as 'subghz_ook' | 'ir_nec_stream' | 'uart_8n1' | 'spi_hex' | 'nfc_ndef'
                  )
                }
              >
                <option value="subghz_ook">Sub-GHz OOK PWM Pulses</option>
                <option value="ir_nec_stream">IR 38 kHz NEC Byte Stream</option>
                <option value="uart_8n1">UART 8N1 Serial Frame</option>
                <option value="spi_hex">SPI Hex Byte Stream</option>
                <option value="nfc_ndef">NFC Forum Type 2 NDEF TLV</option>
              </select>
            </label>

            <select
              className="cyber-hud-select"
              aria-label="Message Input Format"
              value={inputFormat}
              onChange={(e) => setInputFormat(e.target.value as 'text' | 'hex')}
            >
              <option value="text">Input: UTF-8 Text</option>
              <option value="hex">Input: Hex Bytes</option>
            </select>

            {carrier === 'subghz_ook' && (
              <>
                <label className="cyberdeck-labeled-field">
                  <span>Freq MHz</span>
                  <input
                    type="number"
                    step="0.01"
                    className="cyber-hud-input sdr-freq-input"
                    aria-label="Encoder Frequency MHz"
                    value={encFreqMHz}
                    onChange={(e) => setEncFreqMHz(Number(e.target.value))}
                  />
                </label>
                <label className="cyberdeck-labeled-field">
                  <span>Bit (us)</span>
                  <input
                    type="number"
                    min={120}
                    max={4000}
                    className="cyber-hud-input pin-input"
                    aria-label="Encoder Bit Duration us"
                    value={encBitUs}
                    onChange={(e) => setEncBitUs(Number(e.target.value))}
                  />
                </label>
              </>
            )}

            {carrier === 'ir_nec_stream' && (
              <label className="cyberdeck-labeled-field">
                <span>NEC Addr</span>
                <input
                  type="text"
                  className="cyber-hud-input pin-input"
                  aria-label="Encoder NEC Address"
                  value={encIrAddr}
                  onChange={(e) => setEncIrAddr(e.target.value)}
                />
              </label>
            )}

            {carrier === 'nfc_ndef' && (
              <select
                className="cyber-hud-select"
                aria-label="Encoder NDEF Record Type"
                value={encNdefType}
                onChange={(e) => setEncNdefType(e.target.value as 'text' | 'uri')}
              >
                <option value="text">NDEF Text</option>
                <option value="uri">NDEF URI</option>
              </select>
            )}
          </div>

          <div className="cyberdeck-slot-upload-row">
            <input
              type="text"
              className="cyber-hud-input"
              aria-label="Message Payload Input"
              placeholder={inputFormat === 'hex' ? '44 41 00 FF' : 'Type message or URI to encode...'}
              value={messageInput}
              onChange={(e) => setMessageInput(e.target.value)}
            />
            <button
              type="button"
              className="cyber-hud-btn btn-sm btn-primary"
              onClick={() => void handleEncodeMessage()}
            >
              <CyberIcon name="wave" size={12} /> ENCODE MESSAGE
            </button>
          </div>

          {encodedResult && (
            <div className="cyberdeck-forge-output">
              <div className="cyberdeck-diff-summary">{encodedResult.summary}</div>
              <div className="cyberdeck-slot-upload-row">
                <code className="cyberdeck-mono-chip">HEX: {encodedResult.hexPayload}</code>
                <button
                  type="button"
                  className="cyber-hud-btn btn-sm"
                  onClick={() => void copyText(encodedResult.hexPayload, setCopiedHex)}
                >
                  <CyberIcon name={copiedHex ? 'check' : 'copy'} size={11} />{' '}
                  {copiedHex ? 'COPIED' : 'COPY HEX'}
                </button>
              </div>
              <div className="cyberdeck-muted-note">BITS: {encodedResult.bitPreview}</div>

              {encodedResult.capture && (
                <>
                  <div className="cyberdeck-analyzer-wrap">
                    <SignalAnalyzerView mode="pulse" pulseCapture={encodedResult.capture} />
                  </div>
                  <div className="cyberdeck-action-bar">
                    <button
                      type="button"
                      className="cyber-btn cyber-btn-sm cyber-btn-primary"
                      disabled={!deckStatus.connected}
                      onClick={() => encodedResult.capture && onReplayCapture(encodedResult.capture)}
                    >
                      <CyberIcon name="play" size={12} /> REPLAY NOW
                    </button>
                    <button
                      type="button"
                      className="cyber-hud-btn btn-sm"
                      onClick={() => encodedResult.capture && onSignalForged(encodedResult.capture, true)}
                    >
                      <CyberIcon name="wave" size={12} /> OPEN IN 2 · ANALYZE
                    </button>
                    <button
                      type="button"
                      className="cyber-hud-btn btn-sm"
                      onClick={() => encodedResult.capture && onSaveAsQuickhack(encodedResult.capture)}
                    >
                      <CyberIcon name="save" size={12} /> SAVE AS QUICKHACK
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB C: MIFARE BLOCK 0 LIVE-BCC BUILDER */}
      {forgeTab === 'mifare' && (
        <div className="cyberdeck-forge-section">
          <div className="cyberdeck-muted-note">
            Automatically computes the XOR Block Check Character (BCC = UID0 ^ UID1 ^ UID2 ^ UID3) so Gen2 CUID / Gen1A Magic Cards are never bricked by a bad Block 0 write.
          </div>
          <div className="cyberdeck-sdr-inputs">
            <label className="cyberdeck-labeled-field">
              <span>4-Byte UID</span>
              <input
                type="text"
                className="cyber-hud-input"
                aria-label="MIFARE 4-Byte UID"
                value={uidHex}
                onChange={(e) => setUidHex(e.target.value)}
              />
            </label>
            <label className="cyberdeck-labeled-field">
              <span>SAK</span>
              <input
                type="text"
                className="cyber-hud-input pin-input"
                aria-label="MIFARE SAK Hex"
                value={sakHex}
                onChange={(e) => setSakHex(e.target.value)}
              />
            </label>
            <label className="cyberdeck-labeled-field">
              <span>ATQA</span>
              <input
                type="text"
                className="cyber-hud-input pin-input"
                aria-label="MIFARE ATQA Hex"
                value={atqaHex}
                onChange={(e) => setAtqaHex(e.target.value)}
              />
            </label>
            <label className="cyberdeck-labeled-field">
              <span>Mfg (8B)</span>
              <input
                type="text"
                className="cyber-hud-input"
                aria-label="MIFARE Manufacturer Hex"
                value={mfgHex}
                onChange={(e) => setMfgHex(e.target.value)}
              />
            </label>
            <button
              type="button"
              className="cyber-hud-btn btn-sm btn-primary"
              onClick={() => void handleBuildBlock0()}
            >
              <CyberIcon name="key" size={12} /> COMPUTE BCC &amp; BLOCK 0
            </button>
          </div>

          {block0Res && (
            <div className="cyberdeck-forge-output">
              <div className="cyberdeck-diff-summary">
                UID: {block0Res.uidHex} · BCC: <strong>0x{block0Res.bccHex}</strong> · SAK: 0x{block0Res.sakHex} · ATQA: {block0Res.atqaHex}
              </div>
              <div className="cyberdeck-slot-upload-row">
                <code className="cyberdeck-mono-chip">{block0Res.block0Hex}</code>
                <button
                  type="button"
                  className="cyber-hud-btn btn-sm"
                  onClick={() => void copyText(block0Res.block0Hex, setCopiedBlock0)}
                >
                  <CyberIcon name={copiedBlock0 ? 'check' : 'copy'} size={11} />{' '}
                  {copiedBlock0 ? 'COPIED' : 'COPY BLOCK 0'}
                </button>
                <button
                  type="button"
                  className="cyber-hud-btn btn-sm btn-primary"
                  onClick={onOpenRfidMagic}
                >
                  <CyberIcon name="key" size={11} /> OPEN MAGIC WRITER
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB D: USB-HID DUCKYSCRIPT (RP2040) */}
      {forgeTab === 'hid' && (
        <div className="cyberdeck-forge-section">
          <div className="cyberdeck-muted-note">
            Author DuckyScript keystroke payloads for a Raspberry Pi Pico (RP2040 native USB-HID). Test live or persist into a Pico Flash Slot (S1-S6) for standalone execution on another USB host.
          </div>
          <div className="cyberdeck-sdr-presets">
            {DUCKY_SNIPPETS.map((sn) => (
              <button
                key={sn.label}
                type="button"
                className="cyber-pill-btn"
                onClick={() => appendDuckySnippet(sn.text)}
              >
                + {sn.label}
              </button>
            ))}
          </div>
          <textarea
            className="cyber-textarea"
            rows={5}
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
            <span>ARM USB-HID keystrokes</span>
          </label>
          <div className="cyberdeck-slot-upload-row">
            <button
              type="button"
              className="cyber-hud-btn btn-sm btn-danger"
              disabled={!deckStatus.connected || !hasHid || !hidArmed || txBusy}
              onClick={() => void handleRunHid()}
            >
              <CyberIcon name="play" size={12} /> RUN HID MACRO
            </button>
            <select
              className="cyber-hud-select"
              aria-label="Pico HID Flash Slot"
              value={hidSlotNum}
              onChange={(e) => setHidSlotNum(Number(e.target.value))}
            >
              {[1, 2, 3, 4, 5, 6].map((s) => (
                <option key={s} value={s}>
                  Slot #{s}
                </option>
              ))}
            </select>
            <select
              className="cyber-hud-select"
              aria-label="Pico HID Trigger Mode"
              value={hidSlotTrigger}
              onChange={(e) => setHidSlotTrigger(e.target.value as 'button' | 'boot' | 'interval')}
            >
              <option value="button">Trigger: Button</option>
              <option value="boot">Trigger: On Boot</option>
              <option value="interval">Trigger: Interval</option>
            </select>
            <button
              type="button"
              className="cyber-hud-btn btn-sm btn-primary"
              disabled={!deckStatus.connected || !hasHid}
              onClick={() => void handleLoadHidToPicoSlot()}
            >
              <CyberIcon name="upload" size={12} /> LOAD TO PICO FLASH SLOT
            </button>
          </div>
          {!hasHid && deckStatus.connected && (
            <span className="cyberdeck-muted-note">
              Requires Raspberry Pi Pico (RP2040 native USB-HID).
            </span>
          )}
        </div>
      )}

      {/* TAB E: WIEGAND 26 / 34-BIT ACCESS CONTROL BUILDER & GPIO TX */}
      {forgeTab === 'wiegand' && (
        <div className="cyberdeck-forge-section">
          <div className="cyberdeck-muted-note">
            Generate parity-valid H10301 Wiegand-26 or Wiegand-34 access-control frames and emulate a card reader over D0/D1 active-low GPIOs on Pico or ESP32.
          </div>
          <div className="cyberdeck-sdr-inputs">
            <label className="cyberdeck-labeled-field">
              <span>Format</span>
              <select
                className="cyber-hud-select"
                aria-label="Wiegand Format"
                value={wiegandBits}
                onChange={(e) => setWiegandBits(Number(e.target.value) as 26 | 34)}
              >
                <option value={26}>Wiegand-26 (H10301: 8b FC + 16b CN)</option>
                <option value={34}>Wiegand-34 (16b FC + 16b CN)</option>
              </select>
            </label>
            <label className="cyberdeck-labeled-field">
              <span>Facility Code</span>
              <input
                type="number"
                min={0}
                max={wiegandBits === 26 ? 255 : 65535}
                className="cyber-hud-input pin-input"
                aria-label="Wiegand Facility Code"
                value={wiegandFC}
                onChange={(e) => setWiegandFC(Number(e.target.value))}
              />
            </label>
            <label className="cyberdeck-labeled-field">
              <span>Card Number</span>
              <input
                type="number"
                min={0}
                max={65535}
                className="cyber-hud-input"
                style={{ width: '96px' }}
                aria-label="Wiegand Card Number"
                value={wiegandCN}
                onChange={(e) => setWiegandCN(Number(e.target.value))}
              />
            </label>
            <button type="button" className="cyber-btn cyber-btn-sm cyber-btn-primary" onClick={() => void handleEncodeWiegand()}>
              <CyberIcon name="key" size={12} /> COMPUTE PARITY &amp; FRAME
            </button>
            <button
              type="button"
              className="cyber-hud-btn btn-sm btn-primary"
              disabled={!deckStatus.connected || txBusy}
              onClick={() => void handleSendWiegand()}
            >
              <CyberIcon name="play" size={12} /> TX VIA D0/D1 GPIOS
            </button>
          </div>
          {wiegandFrame && (
            <div className="cyberdeck-raw-box">
              {wiegandFrame.summary} · BITS: {wiegandFrame.rawBits}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
