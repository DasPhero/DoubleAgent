// CyberdeckAnalyzeStage: extracted from CyberdeckView (F-50). Props mirror the parent's state 1:1.
import React from 'react';
import { CyberIcon } from './CyberIcon';
import { SignalAnalyzerView } from './SignalAnalyzerView';
import { BitDiffPanel, BitMatrixPanel, DecodedDataPanel, FrameStructurePanel, TimingTelemetryPanel } from './CyberdeckAnalyzePanels';
import type { DeckDeviceInfo, MultiSignalBitMatrix, PulseDiffResult, QuickhackCodeBundle, QuickhackItem, SignalBitDiffResult, SignalCapture, SignalDecodedData, SignalStructureAnalysis, SignalTimingStats } from '../types/cyberdeck';

export interface CyberdeckAnalyzeStageProps {
  activeCapture: SignalCapture | null;
  bitDiffResult: SignalBitDiffResult | null;
  bitMatrix: MultiSignalBitMatrix | null;
  codeBundle: QuickhackCodeBundle | null;
  compareCapture: SignalCapture | null;
  compareCaptureId: string;
  deckStatus: DeckDeviceInfo;
  decodeInvertBits: boolean;
  decodeLsbFirst: boolean;
  decodedData: SignalDecodedData | null;
  demoPreset: string;
  diffResult: PulseDiffResult | null;
  displayedCapture: SignalCapture | null;
  handleExtractAllUniqueFrames: () => Promise<void>;
  handleIsolateFrame: (frameIdx: number) => Promise<void>;
  handleLoadDemoSignal: (preset: string) => Promise<void>;
  handleReplayCapture: (cap?: SignalCapture | null) => Promise<void>;
  handleTransformSignal: (action: 'invert' | 'demod38k' | 'retarget' | 'redecode') => Promise<void>;
  handleTrimCapture: (auto: boolean) => Promise<void>;
  onSaveToEvidence: ((title: string, category: string, content: string) => void) | undefined;
  openSaveCaptureAsQuickhack: (cap: SignalCapture) => void;
  recentCaptures: SignalCapture[];
  renderCopilotDrawer: () => React.ReactNode;
  renderUniversalImportPanel: () => React.ReactNode;
  retargetFreqMHz: number;
  retargetKind: 'ir' | 'subghz';
  retargetMod: 'OOK' | '2-FSK';
  selectedQuickhack: QuickhackItem | null;
  setActiveCapture: React.Dispatch<React.SetStateAction<SignalCapture | null>>;
  setCompareCaptureId: React.Dispatch<React.SetStateAction<string>>;
  setDecodeInvertBits: React.Dispatch<React.SetStateAction<boolean>>;
  setDecodeLsbFirst: React.Dispatch<React.SetStateAction<boolean>>;
  setDemoPreset: React.Dispatch<React.SetStateAction<string>>;
  setRetargetFreqMHz: React.Dispatch<React.SetStateAction<number>>;
  setRetargetKind: React.Dispatch<React.SetStateAction<'ir' | 'subghz'>>;
  setRetargetMod: React.Dispatch<React.SetStateAction<'OOK' | '2-FSK'>>;
  setShowSubImport: React.Dispatch<React.SetStateAction<boolean>>;
  setTrimEndIdx: React.Dispatch<React.SetStateAction<number>>;
  setTrimStartIdx: React.Dispatch<React.SetStateAction<number>>;
  showCopilot: boolean;
  showSubImport: boolean;
  signalStats: SignalTimingStats | null;
  signalStructure: SignalStructureAnalysis | null;
  trimEndIdx: number;
  trimStartIdx: number;
  txButtonLabel: string;
}

export function CyberdeckAnalyzeStage({
  activeCapture,
  bitDiffResult,
  bitMatrix,
  codeBundle,
  compareCapture,
  compareCaptureId,
  deckStatus,
  decodeInvertBits,
  decodeLsbFirst,
  decodedData,
  demoPreset,
  diffResult,
  displayedCapture,
  handleExtractAllUniqueFrames,
  handleIsolateFrame,
  handleLoadDemoSignal,
  handleReplayCapture,
  handleTransformSignal,
  handleTrimCapture,
  onSaveToEvidence,
  openSaveCaptureAsQuickhack,
  recentCaptures,
  renderCopilotDrawer,
  renderUniversalImportPanel,
  retargetFreqMHz,
  retargetKind,
  retargetMod,
  selectedQuickhack,
  setActiveCapture,
  setCompareCaptureId,
  setDecodeInvertBits,
  setDecodeLsbFirst,
  setDemoPreset,
  setRetargetFreqMHz,
  setRetargetKind,
  setRetargetMod,
  setShowSubImport,
  setTrimEndIdx,
  setTrimStartIdx,
  showCopilot,
  showSubImport,
  signalStats,
  signalStructure,
  trimEndIdx,
  trimStartIdx,
  txButtonLabel,
}: CyberdeckAnalyzeStageProps): React.JSX.Element {
  return (
    <div className={`cyberdeck-workbench-split ${showCopilot ? 'with-copilot' : ''}`}>
      <section className="cyberdeck-panel cyberdeck-workbench-main" aria-label="Signal Analysis and Decoding">
        <div className="cyberdeck-workbench-scroll">
          <div className="cyberdeck-sdr-toolbar">
            <div className="cyberdeck-sdr-inputs">
              <label className="cyberdeck-labeled-field">
                <span>Signal</span>
                <select
                  className="cyber-hud-select"
                  aria-label="Active Signal Capture"
                  value={activeCapture?.id || ''}
                  onChange={(e) => {
                    const found = recentCaptures.find((c) => c.id === e.target.value) || null;
                    setActiveCapture(found);
                  }}
                >
                  <option value="">
                    {selectedQuickhack?.capture
                      ? `Quickhack: ${selectedQuickhack.capture.name}`
                      : 'Select captured signal...'}
                  </option>
                  {recentCaptures.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.protocol || 'RAW'} · {c.pulseCount ?? 0}p)
                    </option>
                  ))}
                </select>
              </label>
              <label className="cyberdeck-labeled-field">
                <span>Compare Diff</span>
                <select
                  className="cyber-hud-select"
                  aria-label="Compare Capture"
                  value={compareCaptureId}
                  onChange={(e) => setCompareCaptureId(e.target.value)}
                >
                  <option value="">None</option>
                  {recentCaptures.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.pulseCount ?? 0}p)
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="cyber-hud-btn btn-sm"
                onClick={() => setShowSubImport((prev) => !prev)}
                title="Import Saleae CSV, PulseView CSV, Flipper .sub, or raw microsecond pulse list"
              >
                <CyberIcon name="download" size={12} /> IMPORT CSV / .SUB
              </button>
              <select
                className="cyber-hud-select"
                aria-label="Demo Signal Preset"
                value={demoPreset}
                onChange={(e) => setDemoPreset(e.target.value)}
              >
                <option value="433-multibutton">Demo: 433 MHz 4-Button OOK</option>
                <option value="ir-nec-multikey">Demo: 38 kHz NEC IR 3-Key</option>
                <option value="rf-manchester">Demo: 433 MHz Manchester Sensor</option>
                <option value="ir-raw-38k-tap">Demo: Raw 38 kHz IR LED Tap (Active-Low)</option>
                <option value="keeloq-rolling">Demo: KeeLoq 66-bit Rolling Code (3 Presses)</option>
              </select>
              <button
                type="button"
                className="cyber-hud-btn btn-sm btn-primary"
                onClick={() => void handleLoadDemoSignal(demoPreset)}
                title="Load a synthetic multi-button Saleae CSV bundle to test Auto-Isolate, Decoding, and Bit Diff"
              >
                <CyberIcon name="bolt" size={12} /> LOAD DEMO
              </button>
              {displayedCapture && (
                <>
                  <span className="file-backed-badge">{displayedCapture.protocol || 'RAW'}</span>
                  {displayedCapture.address && (
                    <span className="cyberdeck-kv-badge">ADDR {displayedCapture.address}</span>
                  )}
                  {displayedCapture.command && (
                    <span className="cyberdeck-kv-badge">CMD {displayedCapture.command}</span>
                  )}
                </>
              )}
            </div>
          </div>

          {showSubImport && <div style={{ padding: '0 0.65rem 0.5rem' }}>{renderUniversalImportPanel()}</div>}

          <div className="cyberdeck-analyzer-wrap">
            <SignalAnalyzerView
              mode="pulse"
              pulseCapture={displayedCapture}
              compareCapture={compareCapture}
              onPulseRangeSelect={(s, e) => {
                setTrimStartIdx(s);
                setTrimEndIdx(e);
              }}
            />
          </div>

          {displayedCapture && (displayedCapture.rawTimingsUs?.length || 0) >= 4 && (
            <>
              <div className="cyberdeck-trim-row">
                <span className="cyberdeck-labeled-field">
                  <CyberIcon name="wave" size={11} /> TRIM PULSES:
                </span>
                <label className="cyberdeck-labeled-field">
                  <span>Start</span>
                  <input
                    type="number"
                    min={0}
                    max={Math.max(0, (displayedCapture.rawTimingsUs?.length || 1) - 2)}
                    className="cyber-hud-input pin-input"
                    aria-label="Trim Start Pulse"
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
                    aria-label="Trim End Pulse"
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
                {signalStructure && signalStructure.frames.length > 0 && (
                  <button
                    type="button"
                    className="cyber-hud-btn btn-sm btn-primary"
                    onClick={() => void handleIsolateFrame(-1)}
                    title="Automatically detect preamble, sync gap, and repeating bursts to crop 1 clean frame"
                  >
                    <CyberIcon name="target" size={11} /> AUTO-ISOLATE FRAME
                  </button>
                )}
              </div>

              {/* Signal Post-Processors & Carrier Retargeting */}
              <div className="cyberdeck-trim-row">
                <span className="cyberdeck-labeled-field">
                  <CyberIcon name="bolt" size={11} /> POST-PROCESS:
                </span>
                <button
                  type="button"
                  className="cyber-hud-btn btn-sm"
                  onClick={() => void handleTransformSignal('invert')}
                  title="Swap positive marks and negative spaces (useful for active-low sensors)"
                >
                  INVERT POLARITY
                </button>
                <button
                  type="button"
                  className={`cyber-hud-btn btn-sm ${signalStats?.has38kHzCarrier ? 'btn-primary' : ''}`}
                  onClick={() => void handleTransformSignal('demod38k')}
                  title="Merge <= 45 us carrier gaps from a raw 38 kHz IR LED tap into baseband marks"
                >
                  DEMOD 38 KHZ
                </button>
                <button
                  type="button"
                  className="cyber-hud-btn btn-sm"
                  onClick={() => void handleTransformSignal('redecode')}
                  title="Re-run NEC / Samsung32 / Sony SIRC / RC5 / EV1527 protocol decoders"
                >
                  RE-DECODE
                </button>
                <select
                  className="cyber-hud-select"
                  aria-label="Analyze Target Carrier"
                  value={retargetKind}
                  onChange={(e) => setRetargetKind(e.target.value as 'ir' | 'subghz')}
                >
                  <option value="ir">Carrier: IR (38 kHz)</option>
                  <option value="subghz">Carrier: Sub-GHz (CC1101)</option>
                </select>
                {retargetKind === 'subghz' && (
                  <>
                    <input
                      type="number"
                      step="0.01"
                      min="300"
                      max="928"
                      className="cyber-hud-input sdr-freq-input"
                      aria-label="Analyze Target Frequency MHz"
                      value={retargetFreqMHz}
                      onChange={(e) => setRetargetFreqMHz(Number(e.target.value))}
                    />
                    <select
                      className="cyber-hud-select"
                      aria-label="Analyze Target Modulation"
                      value={retargetMod}
                      onChange={(e) => setRetargetMod(e.target.value as 'OOK' | '2-FSK')}
                    >
                      <option value="OOK">OOK</option>
                      <option value="2-FSK">2-FSK</option>
                    </select>
                  </>
                )}
                <button
                  type="button"
                  className="cyber-hud-btn btn-sm"
                  onClick={() => void handleTransformSignal('retarget')}
                >
                  APPLY CARRIER
                </button>
              </div>
            </>
          )}

          <div className="cyberdeck-action-bar">
            <button
              type="button"
              className="cyber-btn cyber-btn-sm cyber-btn-primary"
              disabled={!deckStatus.connected || !displayedCapture}
              onClick={() => void handleReplayCapture(displayedCapture)}
            >
              <CyberIcon name="play" size={13} /> {txButtonLabel}
            </button>
            <button
              type="button"
              className="cyber-btn cyber-btn-sm cyber-btn-secondary"
              disabled={!displayedCapture}
              onClick={() => displayedCapture && openSaveCaptureAsQuickhack(displayedCapture)}
            >
              <CyberIcon name="save" size={13} /> SAVE AS QUICKHACK
            </button>
            {onSaveToEvidence && displayedCapture && (
              <button
                type="button"
                className="cyber-btn cyber-btn-sm cyber-btn-secondary"
                onClick={() =>
                  onSaveToEvidence(
                    `Signal Capture: ${displayedCapture.name}`,
                    'Hardware & Signals',
                    codeBundle?.rawSummary || JSON.stringify(displayedCapture, null, 2)
                  )
                }
              >
                <CyberIcon name="shield" size={13} /> EVIDENCE
              </button>
            )}
          </div>

          {diffResult && <div className="cyberdeck-diff-summary">{diffResult.summary}</div>}

          <BitDiffPanel result={bitDiffResult} />

          <BitMatrixPanel
            matrix={bitMatrix}
            activeCaptureId={displayedCapture?.id}
            compareCaptureId={compareCaptureId}
            onSelectCapture={(id) => {
              const found = recentCaptures.find((c) => c.id === id);
              if (found) setActiveCapture(found);
            }}
            onToggleCompare={(id) => setCompareCaptureId((prev) => (prev === id ? '' : id))}
          />

          {displayedCapture && (
            <>
              <DecodedDataPanel
                data={decodedData}
                lsbFirst={decodeLsbFirst}
                invertBits={decodeInvertBits}
                onLsbFirstChange={setDecodeLsbFirst}
                onInvertBitsChange={setDecodeInvertBits}
              />
              <FrameStructurePanel
                structure={signalStructure}
                onIsolate={(idx) => void handleIsolateFrame(idx)}
                onExtractAll={() => void handleExtractAllUniqueFrames()}
              />
              <TimingTelemetryPanel stats={signalStats} rawTimingsUs={displayedCapture.rawTimingsUs || []} />
            </>
          )}
        </div>
      </section>

      {showCopilot && renderCopilotDrawer()}
    </div>
  );
}
