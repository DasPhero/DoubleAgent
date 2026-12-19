// QuickhackInspectorPanel: extracted from CyberdeckView (F-50). Props mirror the parent's state 1:1.
import React from 'react';
import { CyberIcon } from './CyberIcon';
import { SignalAnalyzerView } from './SignalAnalyzerView';
import { kindToDiscoverScenario, type MainMode, type QuickhackDraftForm } from './cyberdeckModel';
import type { DiscoverScenarioId } from './cyberdeckFieldGuides';
import type { DeckDeviceInfo, QuickhackCodeBundle, QuickhackItem, SignalCapture, SignalKind } from '../types/cyberdeck';

export interface QuickhackInspectorPanelProps {
  activeCodeText: string;
  codeBundle: QuickhackCodeBundle | null;
  codeFormat: 'bridge' | 'arduino' | 'flipper' | 'raw';
  confirmDeleteQhId: string;
  copiedCode: boolean;
  deckStatus: DeckDeviceInfo;
  displayedCapture: SignalCapture | null;
  editingDraft: QuickhackDraftForm | null;
  handleCopyCode: () => Promise<void>;
  handleDeleteQuickhack: (id: string) => Promise<void>;
  handleExportCodeFile: () => Promise<void>;
  handleReplayCapture: (cap?: SignalCapture | null) => Promise<void>;
  handleSaveDraftQuickhack: (e: React.FormEvent) => Promise<void>;
  occupiedSlots: number;
  openEditQuickhack: (qh: QuickhackItem) => void;
  pinDraft: Record<string, number>;
  qhInspectorTab: 'briefing' | 'code' | 'slots';
  renderFlashSlotsPanel: () => React.ReactNode;
  renderPinsPanel: () => React.ReactNode;
  selectedQuickhack: QuickhackItem | null;
  setActiveCapture: React.Dispatch<React.SetStateAction<SignalCapture | null>>;
  setCodeFormat: React.Dispatch<React.SetStateAction<'bridge' | 'arduino' | 'flipper' | 'raw'>>;
  setConfirmDeleteQhId: React.Dispatch<React.SetStateAction<string>>;
  setCopilotTab: React.Dispatch<React.SetStateAction<'guide' | 'wire' | 'pins'>>;
  setDiscoverScenario: React.Dispatch<React.SetStateAction<DiscoverScenarioId>>;
  setEditingDraft: React.Dispatch<React.SetStateAction<QuickhackDraftForm | null>>;
  setMainMode: React.Dispatch<React.SetStateAction<MainMode>>;
  setQhInspectorTab: React.Dispatch<React.SetStateAction<'briefing' | 'code' | 'slots'>>;
  setShowCopilot: React.Dispatch<React.SetStateAction<boolean>>;
  setSubGhzFreqMHz: React.Dispatch<React.SetStateAction<number>>;
  setSubGhzModulation: React.Dispatch<React.SetStateAction<'OOK' | '2-FSK'>>;
}

export function QuickhackInspectorPanel({
  activeCodeText,
  codeBundle,
  codeFormat,
  confirmDeleteQhId,
  copiedCode,
  deckStatus,
  displayedCapture,
  editingDraft,
  handleCopyCode,
  handleDeleteQuickhack,
  handleExportCodeFile,
  handleReplayCapture,
  handleSaveDraftQuickhack,
  occupiedSlots,
  openEditQuickhack,
  pinDraft,
  qhInspectorTab,
  renderFlashSlotsPanel,
  renderPinsPanel,
  selectedQuickhack,
  setActiveCapture,
  setCodeFormat,
  setConfirmDeleteQhId,
  setCopilotTab,
  setDiscoverScenario,
  setEditingDraft,
  setMainMode,
  setQhInspectorTab,
  setShowCopilot,
  setSubGhzFreqMHz,
  setSubGhzModulation,
}: QuickhackInspectorPanelProps): React.JSX.Element {
  return (
    <section className="cyberdeck-panel cyberdeck-deck-detail" aria-label="Quickhack Inspector">
      {editingDraft ? (
        <form className="cyberdeck-editor-form" onSubmit={(e) => void handleSaveDraftQuickhack(e)}>
          <div className="cyberdeck-panel-header">
            <span className="cyberdeck-panel-title">
              <CyberIcon name="edit" size={13} />{' '}
              {editingDraft.id ? 'EDIT QUICKHACK' : 'NEW CUSTOM QUICKHACK'}
            </span>
            <button
              type="button"
              className="cyber-hud-btn btn-sm btn-cancel"
              onClick={() => setEditingDraft(null)}
            >
              CANCEL
            </button>
          </div>

          <div className="cyberdeck-editor-body">
            <div className="cyberdeck-editor-grid">
              <label className="cyber-field-group">
                <span className="cyber-label">NAME *</span>
                <input
                  type="text"
                  className="cyber-hud-input"
                  aria-label="Quickhack Name"
                  placeholder="e.g. SUB-GHZ: GATE 868 CH1"
                  value={editingDraft.name}
                  onChange={(e) => setEditingDraft({ ...editingDraft, name: e.target.value })}
                  required
                />
              </label>
              <label className="cyber-field-group">
                <span className="cyber-label">SIGNAL KIND</span>
                <select
                  className="cyber-hud-select"
                  aria-label="Quickhack Kind"
                  value={editingDraft.kind}
                  onChange={(e) => setEditingDraft({ ...editingDraft, kind: e.target.value as SignalKind })}
                >
                  <option value="ir">IR (38 kHz)</option>
                  <option value="subghz">SUB-GHZ (CC1101)</option>
                  <option value="rfid">RFID (125 kHz)</option>
                  <option value="nfc">NFC (13.56 MHz)</option>
                  <option value="ble">BLE GATT</option>
                  <option value="wifi">WI-FI</option>
                  <option value="logic">LOGIC</option>
                  <option value="bus">BUS (I2C/SPI)</option>
                  <option value="hid">USB-HID (DuckyScript)</option>
                  <option value="zigbee">802.15.4 / ZIGBEE</option>
                </select>
              </label>
              <label className="cyber-field-group">
                <span className="cyber-label">DIRECTION</span>
                <select
                  className="cyber-hud-select"
                  aria-label="Quickhack Direction"
                  value={editingDraft.direction}
                  onChange={(e) =>
                    setEditingDraft({ ...editingDraft, direction: e.target.value as 'tx' | 'rx' })
                  }
                >
                  <option value="tx">TX (Replay / Transmit)</option>
                  <option value="rx">RX (Capture / Scan)</option>
                </select>
              </label>
              {editingDraft.kind === 'subghz' && (
                <>
                  <label className="cyber-field-group">
                    <span className="cyber-label">FREQUENCY (MHZ)</span>
                    <input
                      type="text"
                      className="cyber-hud-input"
                      aria-label="Quickhack Frequency MHz"
                      placeholder="433.92 or 868.35"
                      value={editingDraft.freqMHz}
                      onChange={(e) => setEditingDraft({ ...editingDraft, freqMHz: e.target.value })}
                    />
                  </label>
                  <label className="cyber-field-group">
                    <span className="cyber-label">MODULATION</span>
                    <select
                      className="cyber-hud-select"
                      aria-label="Quickhack Modulation"
                      value={editingDraft.modulation || 'OOK'}
                      onChange={(e) => setEditingDraft({ ...editingDraft, modulation: e.target.value })}
                    >
                      <option value="OOK">OOK / ASK</option>
                      <option value="2-FSK">2-FSK</option>
                    </select>
                  </label>
                </>
              )}
              <label className="cyber-field-group">
                <span className="cyber-label">REQUIRED PINS (CSV)</span>
                <input
                  type="text"
                  className="cyber-hud-input"
                  aria-label="Required Pins"
                  placeholder="e.g. ir_tx or cc1101_cs, cc1101_gdo0"
                  value={editingDraft.requiredPinsCsv}
                  onChange={(e) => setEditingDraft({ ...editingDraft, requiredPinsCsv: e.target.value })}
                />
              </label>
            </div>

            <label className="cyber-field-group">
              <span className="cyber-label">DESCRIPTION</span>
              <input
                type="text"
                className="cyber-hud-input"
                aria-label="Quickhack Description"
                placeholder="Short summary of what this quickhack does..."
                value={editingDraft.description}
                onChange={(e) => setEditingDraft({ ...editingDraft, description: e.target.value })}
              />
            </label>

            <label className="cyber-field-group">
              <span className="cyber-label">HOW IT WORKS</span>
              <textarea
                className="cyber-textarea"
                rows={2}
                aria-label="How It Works"
                placeholder="Technical behavior, protocol details, timing notes..."
                value={editingDraft.howItWorks}
                onChange={(e) => setEditingDraft({ ...editingDraft, howItWorks: e.target.value })}
              />
            </label>

            <label className="cyber-field-group">
              <span className="cyber-label">SETUP &amp; WIRING NOTES</span>
              <textarea
                className="cyber-textarea"
                rows={2}
                aria-label="Setup and Wiring"
                placeholder="Sensor wiring, voltage warnings (3.3V), antenna length..."
                value={editingDraft.setupNotes}
                onChange={(e) => setEditingDraft({ ...editingDraft, setupNotes: e.target.value })}
              />
            </label>

            {(displayedCapture || selectedQuickhack?.capture) && (
              <label className="cyberdeck-flash-checkbox">
                <input
                  type="checkbox"
                  checked={editingDraft.attachActiveCapture}
                  onChange={(e) =>
                    setEditingDraft({ ...editingDraft, attachActiveCapture: e.target.checked })
                  }
                />
                <span>
                  Attach active capture ({(displayedCapture || selectedQuickhack?.capture)?.name} ·{' '}
                  {(displayedCapture || selectedQuickhack?.capture)?.pulseCount ?? 0} pulses)
                </span>
              </label>
            )}

            <div className="cyberdeck-action-bar">
              <button type="submit" className="cyber-btn cyber-btn-sm cyber-btn-primary">
                <CyberIcon name="check" size={12} /> SAVE TO VAULT
              </button>
              <button
                type="button"
                className="cyber-hud-btn btn-sm btn-cancel"
                onClick={() => setEditingDraft(null)}
              >
                CANCEL
              </button>
            </div>
          </div>
        </form>
      ) : (
        <>
          <div className="cyberdeck-inspector-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={qhInspectorTab === 'briefing'}
              className={`cyber-tab-btn ${qhInspectorTab === 'briefing' ? 'active' : ''}`}
              onClick={() => setQhInspectorTab('briefing')}
            >
              BRIEFING &amp; RUN
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={qhInspectorTab === 'code'}
              className={`cyber-tab-btn ${qhInspectorTab === 'code' ? 'active' : ''}`}
              onClick={() => setQhInspectorTab('code')}
            >
              CODE
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={qhInspectorTab === 'slots'}
              className={`cyber-tab-btn ${qhInspectorTab === 'slots' ? 'active' : ''}`}
              onClick={() => setQhInspectorTab('slots')}
            >
              FLASH SLOTS ({occupiedSlots}/{deckStatus.slotCapacity || 8})
            </button>
          </div>

          <div className="cyberdeck-inspector-body">
            {qhInspectorTab === 'briefing' && selectedQuickhack && (
              <div className="cyberdeck-briefing">
                <div className="cyberdeck-briefing-head">
                  <h3 className="cyberdeck-briefing-title">{selectedQuickhack.name}</h3>
                  <span className="cyberdeck-type-badge">
                    {selectedQuickhack.builtIn ? 'STARTER BLUEPRINT' : 'VAULT QUICKHACK'} ·{' '}
                    {selectedQuickhack.category}
                  </span>
                </div>

                <div className="cyberdeck-action-bar">
                  {selectedQuickhack.capture ? (
                    <button
                      type="button"
                      className="cyber-btn cyber-btn-sm cyber-btn-primary"
                      disabled={!deckStatus.connected}
                      onClick={() => void handleReplayCapture(selectedQuickhack.capture)}
                    >
                      <CyberIcon name="play" size={12} /> EXECUTE / REPLAY
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="cyber-btn cyber-btn-sm cyber-btn-primary"
                      onClick={() => {
                        setDiscoverScenario(kindToDiscoverScenario(selectedQuickhack.kind));
                        if (selectedQuickhack.parameters?.freq_mhz) {
                          const parsed = Number(selectedQuickhack.parameters.freq_mhz);
                          if (!Number.isNaN(parsed) && parsed > 0) setSubGhzFreqMHz(parsed);
                        }
                        if (selectedQuickhack.parameters?.modulation === '2-FSK') {
                          setSubGhzModulation('2-FSK');
                        } else if (selectedQuickhack.parameters?.modulation === 'OOK') {
                          setSubGhzModulation('OOK');
                        }
                        setMainMode('discover');
                        setShowCopilot(true);
                        setCopilotTab('guide');
                      }}
                    >
                      <CyberIcon name="radar" size={12} /> OPEN IN 1 · DISCOVER
                    </button>
                  )}
                  {selectedQuickhack.capture && (
                    <button
                      type="button"
                      className="cyber-hud-btn btn-sm"
                      onClick={() => {
                        setActiveCapture(selectedQuickhack.capture || null);
                        setMainMode('analyze');
                      }}
                    >
                      <CyberIcon name="wave" size={12} /> OPEN IN 2 · ANALYZE
                    </button>
                  )}
                  <button
                    type="button"
                    className="cyber-hud-btn btn-sm"
                    onClick={() => openEditQuickhack(selectedQuickhack)}
                  >
                    <CyberIcon name="edit" size={12} />{' '}
                    {selectedQuickhack.builtIn ? 'CLONE & EDIT' : 'EDIT'}
                  </button>
                  <button
                    type="button"
                    className="cyber-hud-btn btn-sm"
                    onClick={() => setQhInspectorTab('slots')}
                  >
                    <CyberIcon name="upload" size={12} /> FLASH SLOT
                  </button>
                  {!selectedQuickhack.builtIn && (
                    <button
                      type="button"
                      className="cyber-hud-btn btn-sm btn-danger"
                      onClick={() => {
                        if (confirmDeleteQhId === selectedQuickhack.id) {
                          void handleDeleteQuickhack(selectedQuickhack.id);
                        } else {
                          setConfirmDeleteQhId(selectedQuickhack.id);
                        }
                      }}
                    >
                      <CyberIcon name="trash" size={12} />{' '}
                      {confirmDeleteQhId === selectedQuickhack.id ? 'CONFIRM DELETE' : 'DELETE'}
                    </button>
                  )}
                </div>

                {selectedQuickhack.capture && (
                  <div className="cyberdeck-analyzer-wrap">
                    <SignalAnalyzerView mode="pulse" pulseCapture={selectedQuickhack.capture} />
                  </div>
                )}

                <div className="cyberdeck-spec-table">
                  <div className="spec-row">
                    <span className="spec-key">Action</span>
                    <span className="spec-val">{selectedQuickhack.action.toUpperCase()}</span>
                  </div>
                  <div className="spec-row">
                    <span className="spec-key">Protocol</span>
                    <span className="spec-val">
                      {selectedQuickhack.capture?.protocol || selectedQuickhack.kind.toUpperCase()}
                      {selectedQuickhack.parameters?.freq_mhz
                        ? ` · ${selectedQuickhack.parameters.freq_mhz} MHz`
                        : ''}
                      {selectedQuickhack.parameters?.modulation
                        ? ` (${selectedQuickhack.parameters.modulation})`
                        : ''}
                    </span>
                  </div>
                  <div className="spec-row">
                    <span className="spec-key">Required Pins</span>
                    <span className="spec-val">
                      {(selectedQuickhack.requiredPins || []).length > 0
                        ? (selectedQuickhack.requiredPins || [])
                            .map((r) => `${r.toUpperCase()}:${pinDraft[r] ?? '-'}`)
                            .join(' · ')
                        : 'NONE (ON-CHIP)'}
                    </span>
                  </div>
                </div>

                <div className="cyberdeck-explain-box">
                  <div className="cyberdeck-section-kicker">HOW IT WORKS</div>
                  <p>{selectedQuickhack.howItWorks}</p>
                </div>

                {selectedQuickhack.setupNotes && (
                  <div className="dialog-warning-banner cyberdeck-setup-box">
                    <div className="cyberdeck-section-kicker">
                      <CyberIcon name="warning" size={12} /> SETUP &amp; WIRING
                    </div>
                    <p>{selectedQuickhack.setupNotes}</p>
                  </div>
                )}

                <div className="cyber-hud-card cyberdeck-subcard">
                  <div className="cyberdeck-subcard-title">
                    <CyberIcon name="gear" size={12} /> BOARD PINOUT &amp; LIVE GPIO MAPPING
                  </div>
                  {renderPinsPanel()}
                </div>
              </div>
            )}

            {qhInspectorTab === 'code' && (
              <div className="cyberdeck-code-panel">
                <div className="cyberdeck-code-format-row">
                  {(
                    [
                      { id: 'bridge', label: 'DA-BRIDGE JSON' },
                      { id: 'arduino', label: 'ARDUINO .INO' },
                      { id: 'flipper', label: `FLIPPER ${codeBundle?.flipperExt || '.IR'}`.toUpperCase() },
                      { id: 'raw', label: 'RAW US' },
                    ] as const
                  ).map((fmt) => (
                    <button
                      key={fmt.id}
                      type="button"
                      className={`cyber-pill-btn ${codeFormat === fmt.id ? 'active' : ''}`}
                      onClick={() => setCodeFormat(fmt.id)}
                    >
                      {fmt.label}
                    </button>
                  ))}
                </div>
                <pre className="cyberdeck-code-block">
                  {activeCodeText || '// Select a quickhack to inspect generated code.'}
                </pre>
                <div className="cyberdeck-code-actions">
                  <button
                    type="button"
                    className={`cyber-btn cyber-btn-sm cyber-btn-copy ${copiedCode ? 'is-copied' : ''}`}
                    onClick={() => void handleCopyCode()}
                    disabled={!activeCodeText}
                  >
                    <CyberIcon name={copiedCode ? 'check' : 'copy'} size={12} />
                    {copiedCode ? 'COPIED' : 'COPY CODE'}
                  </button>
                  <button
                    type="button"
                    className="cyber-btn cyber-btn-sm cyber-btn-secondary"
                    onClick={() => void handleExportCodeFile()}
                    disabled={!activeCodeText}
                  >
                    <CyberIcon name="download" size={12} /> EXPORT FILE
                  </button>
                </div>
              </div>
            )}

            {qhInspectorTab === 'slots' && renderFlashSlotsPanel()}
          </div>
        </>
      )}
    </section>
  );
}
