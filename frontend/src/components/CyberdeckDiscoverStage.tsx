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
import type { DiscoverScenarioId } from './cyberdeckFieldGuides';
import type { BusFramePreset } from './LogicAndBusView';
import type { DeckDeviceInfo, QuickhackItem, SignalCapture } from '../types/cyberdeck';

export interface CyberdeckDiscoverStageProps {
  busPreset: BusFramePreset | null;
  copilotDrawer: React.ReactNode;
  deckStatus: DeckDeviceInfo;
  discoverScenario: DiscoverScenarioId;
  displayedCapture: SignalCapture | null;
  goToMode: (mode: MainMode) => void;
  goToScenario: (id: DiscoverScenarioId) => void;
  handleSimulateIRCapture: () => Promise<void>;
  handleSimulateSubGhzCapture: () => Promise<void>;
  handleToggleDirectCapture: (kind: 'ir' | 'subghz') => Promise<void>;
  handleTrimCapture: (auto: boolean) => Promise<void>;
  importPanel: React.ReactNode;
  ingestCaptures: (caps: SignalCapture[], opts?: { analyze?: boolean; banner?: string }) => void;
  onSaveToEvidence: ((title: string, category: string, content: string) => void) | undefined;
  openBusPreset: (preset: BusFramePreset) => void;
  openQuickhackDraft: (draft: QuickhackDraftForm) => void;
  openSaveCaptureAsQuickhack: (cap: SignalCapture) => void;
  setSubGhzFreqMHz: React.Dispatch<React.SetStateAction<number>>;
  setSubGhzModulation: React.Dispatch<React.SetStateAction<'OOK' | '2-FSK'>>;
  setTrimWindow: (start: number, end: number) => void;
  subGhzFreqMHz: number;
  subGhzModulation: 'OOK' | '2-FSK';
  toggleImport: () => void;
  trimEndIdx: number;
  trimStartIdx: number;
  upsertQuickhack: (qh: QuickhackItem) => void;
}

export function CyberdeckDiscoverStage({
  busPreset,
  copilotDrawer,
  deckStatus,
  discoverScenario,
  displayedCapture,
  goToMode,
  goToScenario,
  handleSimulateIRCapture,
  handleSimulateSubGhzCapture,
  handleToggleDirectCapture,
  handleTrimCapture,
  importPanel,
  ingestCaptures,
  onSaveToEvidence,
  openBusPreset,
  openQuickhackDraft,
  openSaveCaptureAsQuickhack,
  setSubGhzFreqMHz,
  setSubGhzModulation,
  setTrimWindow,
  subGhzFreqMHz,
  subGhzModulation,
  toggleImport,
  trimEndIdx,
  trimStartIdx,
  upsertQuickhack,
}: CyberdeckDiscoverStageProps): React.JSX.Element {
  return (
    <div className={`cyberdeck-workbench-split ${copilotDrawer ? 'with-copilot' : ''}`}>
      <section className="cyberdeck-panel cyberdeck-workbench-main" aria-label="Discover and Capture Workbench">
        <div className="cyberdeck-scenario-bar" role="tablist" aria-label="Discovery Scenarios">
          {DISCOVER_SCENARIOS.map((sc) => (
            <button
              key={sc.id}
              type="button"
              role="tab"
              aria-selected={discoverScenario === sc.id}
              className={`cyber-pill-btn ${discoverScenario === sc.id ? 'active' : ''}`}
              onClick={() => goToScenario(sc.id)}
            >
              <CyberIcon name={sc.icon} size={11} /> {sc.shortLabel}
            </button>
          ))}
        </div>

        <div className="cyberdeck-workbench-scroll">
          {discoverScenario === 'sdr-spectrum' ? (
            <SdrSpectrumView
              onExtractedCapture={(cap) => {
                ingestCaptures([cap], { analyze: true, banner: `Loaded ${cap.name} (${cap.pulseCount ?? 0} pulses) into 2 · ANALYZE.` });
              }}
            />
          ) : discoverScenario === 'blind-probe' || discoverScenario === 'bus-tools' ? (
            <LogicAndBusView
              deckStatus={deckStatus}
              section={discoverScenario === 'bus-tools' ? 'bus' : 'probe'}
              initialBusPreset={busPreset}
              onExtractedSignal={(cap) => {
                ingestCaptures([cap], { analyze: true, banner: `Extracted "${cap.name}" (${cap.protocol || 'RAW'} · ${cap.pulseCount ?? 0} pulses) into 2 · ANALYZE.` });
              }}
              onSendBusPreset={openBusPreset}
              onSaveBusQuickhack={(preset) => {
                openQuickhackDraft({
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
              }}
            />
          ) : discoverScenario === 'rfid-nfc' ? (
            <RfidNfcView
              deckStatus={deckStatus}
              onSavedTagQuickhack={(qh) => {
                upsertQuickhack(qh);
              }}
              onSaveToEvidence={onSaveToEvidence}
            />
          ) : discoverScenario === 'wireless-ble' ? (
            <WirelessAuditView
              deckStatus={deckStatus}
              onSavedQuickhack={(qh) => {
                upsertQuickhack(qh);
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
                ingestCaptures(captures, { analyze: true, banner: summary });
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
                  onClick={() => toggleImport()}
                >
                  <CyberIcon name="download" size={13} /> IMPORT CSV / .SUB
                </button>

                {displayedCapture && (
                  <>
                    <button
                      type="button"
                      className="cyber-hud-btn btn-sm"
                      onClick={() => goToMode('analyze')}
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

              {importPanel}

              <div className="cyberdeck-analyzer-wrap">
                <SignalAnalyzerView
                  mode="pulse"
                  pulseCapture={displayedCapture}
                  onPulseRangeSelect={(s, e) => {
                    setTrimWindow(s, e);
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
                      onChange={(e) => setTrimWindow(Number(e.target.value), trimEndIdx)}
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
                      onChange={(e) => setTrimWindow(trimStartIdx, Number(e.target.value))}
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

      {copilotDrawer}
    </div>
  );
}
