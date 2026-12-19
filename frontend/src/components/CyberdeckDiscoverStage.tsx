// CyberdeckDiscoverStage: extracted from CyberdeckView (F-50). Props mirror the parent's state 1:1.
import React from 'react';
import { CyberIcon } from './CyberIcon';
import { SignalAnalyzerView } from './SignalAnalyzerView';
import { SdrSpectrumView } from './SdrSpectrumView';
import { LogicAndBusView } from './LogicAndBusView';
import { RfidNfcView } from './RfidNfcView';
import { WirelessAuditView } from './WirelessAuditView';
import { IotProtocolsView } from './IotProtocolsView';
import { CollectorView } from './CollectorView';
import { DISCOVER_SCENARIOS } from './cyberdeckFieldGuides';
import { SUBGHZ_FREQ_PRESETS, type MainMode, type QuickhackDraftForm } from './cyberdeckModel';
import type { BannerMessage } from './cyberdeckHooks';
import type { DiscoverScenarioId } from './cyberdeckFieldGuides';
import type { BusFramePreset } from './LogicAndBusView';
import type { DeckDeviceInfo, QuickhackItem, SignalCapture } from '../types/cyberdeck';

export interface CyberdeckDiscoverStageProps {
  busPreset: BusFramePreset | null;
  deckStatus: DeckDeviceInfo;
  discoverScenario: DiscoverScenarioId;
  displayedCapture: SignalCapture | null;
  handleSimulateIRCapture: () => Promise<void>;
  handleSimulateSubGhzCapture: () => Promise<void>;
  handleToggleDirectCapture: (kind: 'ir' | 'subghz') => Promise<void>;
  handleTrimCapture: (auto: boolean) => Promise<void>;
  onSaveToEvidence: ((title: string, category: string, content: string) => void) | undefined;
  openSaveCaptureAsQuickhack: (cap: SignalCapture) => void;
  renderCopilotDrawer: () => React.ReactNode;
  renderUniversalImportPanel: () => React.ReactNode;
  setActiveCapture: React.Dispatch<React.SetStateAction<SignalCapture | null>>;
  setBanner: React.Dispatch<React.SetStateAction<BannerMessage | null>>;
  setBusPreset: React.Dispatch<React.SetStateAction<BusFramePreset | null>>;
  setDiscoverScenario: React.Dispatch<React.SetStateAction<DiscoverScenarioId>>;
  setEditingDraft: React.Dispatch<React.SetStateAction<QuickhackDraftForm | null>>;
  setMainMode: React.Dispatch<React.SetStateAction<MainMode>>;
  setQuickhacks: React.Dispatch<React.SetStateAction<QuickhackItem[]>>;
  setRecentCaptures: React.Dispatch<React.SetStateAction<SignalCapture[]>>;
  setShowSubImport: React.Dispatch<React.SetStateAction<boolean>>;
  setSubGhzFreqMHz: React.Dispatch<React.SetStateAction<number>>;
  setSubGhzModulation: React.Dispatch<React.SetStateAction<'OOK' | '2-FSK'>>;
  setTrimEndIdx: React.Dispatch<React.SetStateAction<number>>;
  setTrimStartIdx: React.Dispatch<React.SetStateAction<number>>;
  showCopilot: boolean;
  showSubImport: boolean;
  subGhzFreqMHz: number;
  subGhzModulation: 'OOK' | '2-FSK';
  trimEndIdx: number;
  trimStartIdx: number;
}

export function CyberdeckDiscoverStage({
  busPreset,
  deckStatus,
  discoverScenario,
  displayedCapture,
  handleSimulateIRCapture,
  handleSimulateSubGhzCapture,
  handleToggleDirectCapture,
  handleTrimCapture,
  onSaveToEvidence,
  openSaveCaptureAsQuickhack,
  renderCopilotDrawer,
  renderUniversalImportPanel,
  setActiveCapture,
  setBanner,
  setBusPreset,
  setDiscoverScenario,
  setEditingDraft,
  setMainMode,
  setQuickhacks,
  setRecentCaptures,
  setShowSubImport,
  setSubGhzFreqMHz,
  setSubGhzModulation,
  setTrimEndIdx,
  setTrimStartIdx,
  showCopilot,
  showSubImport,
  subGhzFreqMHz,
  subGhzModulation,
  trimEndIdx,
  trimStartIdx,
}: CyberdeckDiscoverStageProps): React.JSX.Element {
  return (
    <div className={`cyberdeck-workbench-split ${showCopilot ? 'with-copilot' : ''}`}>
      <section className="cyberdeck-panel cyberdeck-workbench-main" aria-label="Discover and Capture Workbench">
        <div className="cyberdeck-scenario-bar" role="tablist" aria-label="Discovery Scenarios">
          {DISCOVER_SCENARIOS.map((sc) => (
            <button
              key={sc.id}
              type="button"
              role="tab"
              aria-selected={discoverScenario === sc.id}
              className={`cyber-pill-btn ${discoverScenario === sc.id ? 'active' : ''}`}
              onClick={() => setDiscoverScenario(sc.id)}
            >
              <CyberIcon name={sc.icon} size={11} /> {sc.shortLabel}
            </button>
          ))}
        </div>

        <div className="cyberdeck-workbench-scroll">
          {discoverScenario === 'sdr-spectrum' ? (
            <SdrSpectrumView
              onExtractedCapture={(cap) => {
                setRecentCaptures((prev) => [cap, ...prev.filter((c) => c.id !== cap.id)].slice(0, 64));
                setActiveCapture(cap);
                setMainMode('analyze');
                setBanner({
                  kind: 'success',
                  text: `Loaded ${cap.name} (${cap.pulseCount ?? 0} pulses) into 2 · ANALYZE.`,
                });
              }}
            />
          ) : discoverScenario === 'blind-probe' || discoverScenario === 'bus-tools' ? (
            <LogicAndBusView
              deckStatus={deckStatus}
              section={discoverScenario === 'bus-tools' ? 'bus' : 'probe'}
              initialBusPreset={busPreset}
              onExtractedSignal={(cap) => {
                setRecentCaptures((prev) => [cap, ...prev.filter((c) => c.id !== cap.id)].slice(0, 64));
                setActiveCapture(cap);
                setMainMode('analyze');
                setBanner({
                  kind: 'success',
                  text: `Extracted "${cap.name}" (${cap.protocol || 'RAW'} · ${cap.pulseCount ?? 0} pulses) into 2 · ANALYZE.`,
                });
              }}
              onSendBusPreset={(preset) => {
                setBusPreset({ ...preset });
                setDiscoverScenario('bus-tools');
                setBanner({
                  kind: 'success',
                  text: `Loaded decoded ${preset.protocol} bytes (${preset.addressHex ? `${preset.addressHex} -> ` : ''}${preset.hexBytes}) into BUS TOOLS.`,
                });
              }}
              onSaveBusQuickhack={(preset) => {
                setEditingDraft({
                  id: '',
                  name: `${preset.protocol}: ${preset.addressHex ? `${preset.addressHex} ` : ''}${preset.hexBytes || 'CMD'}`.slice(0, 48),
                  kind: 'bus',
                  direction: 'tx',
                  freqMHz: '',
                  modulation: '',
                  description: `Captured ${preset.protocol} command (${preset.hexBytes}${preset.asciiText ? ` / "${preset.asciiText}"` : ''}).`,
                  howItWorks: `Replays decoded ${preset.protocol} payload (${preset.addressHex ? `addr ${preset.addressHex}, ` : ''}hex: ${preset.hexBytes}${preset.baudRate ? ` @ ${preset.baudRate} baud` : ''}) over the connected deck hardware bus.`,
                  setupNotes:
                    preset.protocol === 'I2C'
                      ? 'Wire SDA/SCL with 4.7k pull-ups and common GND (3.3V only).'
                      : preset.protocol === 'SPI'
                        ? 'Wire SCK, MOSI, MISO, CS and common GND (3.3V only).'
                        : 'Wire Deck TX -> Target RX, Deck RX -> Target TX, and common GND (3.3V only).',
                  requiredPinsCsv:
                    preset.protocol === 'I2C'
                      ? 'i2c_sda, i2c_scl'
                      : preset.protocol === 'SPI'
                        ? 'spi_sck, spi_miso, spi_mosi'
                        : '',
                  attachActiveCapture: false,
                });
                setMainMode('quickhacks');
              }}
            />
          ) : discoverScenario === 'rfid-nfc' ? (
            <RfidNfcView
              deckStatus={deckStatus}
              onSavedTagQuickhack={(qh) => {
                setQuickhacks((prev) => [...prev.filter((x) => x.id !== qh.id), qh]);
              }}
              onSaveToEvidence={onSaveToEvidence}
            />
          ) : discoverScenario === 'wireless-ble' ? (
            <WirelessAuditView
              deckStatus={deckStatus}
              onSavedQuickhack={(qh) => {
                setQuickhacks((prev) => [...prev.filter((x) => x.id !== qh.id), qh]);
              }}
              onSaveToEvidence={onSaveToEvidence}
            />
          ) : discoverScenario === 'iot-discovery' || discoverScenario === 'lora-nrf24' ? (
            <IotProtocolsView
              mode={discoverScenario}
              deckStatus={deckStatus}
              onSaveToEvidence={onSaveToEvidence}
            />
          ) : discoverScenario === 'sd-collector' ? (
            <CollectorView
              deckStatus={deckStatus}
              onImportedCaptures={(captures, summary) => {
                if (captures.length > 0) {
                  setRecentCaptures((prev) => {
                    const ids = new Set(captures.map((c) => c.id));
                    return [...captures, ...prev.filter((c) => !ids.has(c.id))].slice(0, 64);
                  });
                  setActiveCapture(captures[0]);
                  setMainMode('analyze');
                  setBanner({ kind: 'success', text: summary });
                }
              }}
              onSaveToEvidence={onSaveToEvidence}
            />
          ) : (
            <div className="cyberdeck-direct-capture">
              {discoverScenario === 'subghz-rx' && (
                <div className="cyberdeck-sdr-toolbar">
                  <div className="cyberdeck-sdr-presets">
                    {SUBGHZ_FREQ_PRESETS.map((p) => (
                      <button
                        key={p.label}
                        type="button"
                        className={`cyber-pill-btn ${Math.abs(subGhzFreqMHz - p.mhz) < 0.05 ? 'active' : ''}`}
                        onClick={() => setSubGhzFreqMHz(p.mhz)}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                  <div className="cyberdeck-sdr-inputs">
                    <label className="cyberdeck-labeled-field">
                      <span>Freq MHz</span>
                      <input
                        type="number"
                        step="0.01"
                        min="300"
                        max="928"
                        className="cyber-hud-input sdr-freq-input"
                        aria-label="Sub-GHz Frequency MHz"
                        value={subGhzFreqMHz}
                        onChange={(e) => setSubGhzFreqMHz(Number(e.target.value))}
                      />
                    </label>
                    <select
                      className="cyber-hud-select"
                      aria-label="Sub-GHz Modulation"
                      value={subGhzModulation}
                      onChange={(e) => setSubGhzModulation(e.target.value as 'OOK' | '2-FSK')}
                    >
                      <option value="OOK">CC1101: OOK / ASK</option>
                      <option value="2-FSK">CC1101: 2-FSK</option>
                    </select>
                  </div>
                </div>
              )}

              <div className="cyberdeck-action-bar">
                <button
                  type="button"
                  className={`cyber-btn cyber-btn-sm ${deckStatus.captureActive ? 'cyber-btn-danger' : 'cyber-btn-primary'}`}
                  disabled={!deckStatus.connected}
                  onClick={() =>
                    void handleToggleDirectCapture(discoverScenario === 'subghz-rx' ? 'subghz' : 'ir')
                  }
                >
                  <CyberIcon name={deckStatus.captureActive ? 'stop' : 'record'} size={13} />
                  {deckStatus.captureActive
                    ? 'STOP CAPTURE'
                    : discoverScenario === 'subghz-rx'
                      ? `ARM SUB-GHZ RX (${subGhzFreqMHz} MHZ)`
                      : 'ARM IR CAPTURE'}
                </button>

                {deckStatus.connected && deckStatus.simulated && (
                  <button
                    type="button"
                    className="cyber-btn cyber-btn-sm cyber-btn-accent"
                    onClick={() =>
                      void (discoverScenario === 'subghz-rx'
                        ? handleSimulateSubGhzCapture()
                        : handleSimulateIRCapture())
                    }
                  >
                    <CyberIcon name="bolt" size={13} />{' '}
                    {discoverScenario === 'subghz-rx'
                      ? `SIMULATE SUB-GHZ (${subGhzFreqMHz} MHZ)`
                      : 'SIMULATE IR PULSE'}
                  </button>
                )}

                <button
                  type="button"
                  className="cyber-btn cyber-btn-sm cyber-btn-secondary"
                  onClick={() => setShowSubImport((prev) => !prev)}
                >
                  <CyberIcon name="download" size={13} /> IMPORT CSV / .SUB
                </button>

                {displayedCapture && (
                  <>
                    <button
                      type="button"
                      className="cyber-hud-btn btn-sm"
                      onClick={() => setMainMode('analyze')}
                    >
                      <CyberIcon name="wave" size={12} /> INSPECT IN 2 · ANALYZE
                    </button>
                    <button
                      type="button"
                      className="cyber-hud-btn btn-sm btn-primary"
                      onClick={() => openSaveCaptureAsQuickhack(displayedCapture)}
                    >
                      <CyberIcon name="save" size={12} /> SAVE QUICKHACK
                    </button>
                  </>
                )}
              </div>

              {showSubImport && renderUniversalImportPanel()}

              <div className="cyberdeck-analyzer-wrap">
                <SignalAnalyzerView
                  mode="pulse"
                  pulseCapture={displayedCapture}
                  onPulseRangeSelect={(s, e) => {
                    setTrimStartIdx(s);
                    setTrimEndIdx(e);
                  }}
                />
              </div>

              {displayedCapture && (displayedCapture.rawTimingsUs?.length || 0) >= 4 && (
                <div className="cyberdeck-trim-row">
                  <span className="cyberdeck-labeled-field">
                    <CyberIcon name="wave" size={11} /> CROP WINDOW:
                  </span>
                  <label className="cyberdeck-labeled-field">
                    <span>Start</span>
                    <input
                      type="number"
                      min={0}
                      max={Math.max(0, (displayedCapture.rawTimingsUs?.length || 1) - 2)}
                      className="cyber-hud-input pin-input"
                      aria-label="Discover Crop Start Pulse"
                      value={trimStartIdx}
                      onChange={(e) => setTrimStartIdx(Number(e.target.value))}
                    />
                  </label>
                  <label className="cyberdeck-labeled-field">
                    <span>End</span>
                    <input
                      type="number"
                      min={1}
                      max={Math.max(1, (displayedCapture.rawTimingsUs?.length || 1) - 1)}
                      className="cyber-hud-input pin-input"
                      aria-label="Discover Crop End Pulse"
                      value={trimEndIdx}
                      onChange={(e) => setTrimEndIdx(Number(e.target.value))}
                    />
                  </label>
                  <button
                    type="button"
                    className="cyber-hud-btn btn-sm"
                    onClick={() => void handleTrimCapture(false)}
                  >
                    CROP RANGE
                  </button>
                  <button
                    type="button"
                    className="cyber-hud-btn btn-sm"
                    onClick={() => void handleTrimCapture(true)}
                  >
                    AUTO-TRIM NOISE
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {showCopilot && renderCopilotDrawer()}
    </div>
  );
}
