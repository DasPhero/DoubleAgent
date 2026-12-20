// QuickhackLibraryPanel: extracted from CyberdeckView (F-50). Props mirror the parent's state 1:1.
import React from 'react';
import { CyberIcon } from './CyberIcon';
import { emptyDraftForm, kindToIcon, SIGNAL_KIND_FILTERS, type QuickhackDraftForm } from './cyberdeckModel';
import type { QuickhackItem, SignalCapture, SignalKind } from '../types/cyberdeck';

export interface QuickhackLibraryPanelProps {
  activeCapture: SignalCapture | null;
  confirmDeleteQhId: string;
  filteredQuickhacks: QuickhackItem[];
  getQuickhackStatus: (qh: QuickhackItem) => { label: string; led: string; ready: boolean };
  handleDeleteQuickhack: (id: string) => Promise<void>;
  handleListKeyDown: (e: React.KeyboardEvent) => void;
  kindFilter: 'all' | SignalKind;
  leftTab: 'quickhacks' | 'signals';
  openQuickhackDraft: (draft: QuickhackDraftForm) => void;
  openSaveCaptureAsQuickhack: (cap: SignalCapture) => void;
  quickhacks: QuickhackItem[];
  recentCaptures: SignalCapture[];
  searchQuery: string;
  selectCapture: (cap: SignalCapture | null, opts?: { analyze?: boolean }) => void;
  selectQuickhack: (id: string) => void;
  selectedQuickhack: QuickhackItem | null;
  setConfirmDeleteQhId: React.Dispatch<React.SetStateAction<string>>;
  setKindFilter: React.Dispatch<React.SetStateAction<'all' | SignalKind>>;
  setLeftTab: React.Dispatch<React.SetStateAction<'quickhacks' | 'signals'>>;
  setSearchQuery: React.Dispatch<React.SetStateAction<string>>;
  setSourceFilter: React.Dispatch<React.SetStateAction<'all' | 'custom' | 'builtin'>>;
  sourceFilter: 'all' | 'custom' | 'builtin';
}

export function QuickhackLibraryPanel({
  activeCapture,
  confirmDeleteQhId,
  filteredQuickhacks,
  getQuickhackStatus,
  handleDeleteQuickhack,
  handleListKeyDown,
  kindFilter,
  leftTab,
  openQuickhackDraft,
  openSaveCaptureAsQuickhack,
  quickhacks,
  recentCaptures,
  searchQuery,
  selectCapture,
  selectQuickhack,
  selectedQuickhack,
  setConfirmDeleteQhId,
  setKindFilter,
  setLeftTab,
  setSearchQuery,
  setSourceFilter,
  sourceFilter,
}: QuickhackLibraryPanelProps): React.JSX.Element {
  return (
    <section
      className="cyberdeck-panel cyberdeck-library"
      aria-label="Quickhacks and Signal Library"
      onKeyDown={handleListKeyDown}
    >
      <div className="cyberdeck-panel-header">
        <div className="cyberdeck-subtab-row">
          <button
            type="button"
            className={`cyber-pill-btn ${leftTab === 'quickhacks' ? 'active' : ''}`}
            onClick={() => setLeftTab('quickhacks')}
          >
            QUICKHACKS ({quickhacks.length})
          </button>
          <button
            type="button"
            className={`cyber-pill-btn ${leftTab === 'signals' ? 'active' : ''}`}
            onClick={() => setLeftTab('signals')}
          >
            SIGNALS ({recentCaptures.length})
          </button>
        </div>
        <button
          type="button"
          className="cyber-hud-btn btn-sm btn-primary"
          onClick={() => openQuickhackDraft(emptyDraftForm('ir', false))}
          title="Create a new custom Quickhack with full description, wiring & parameters"
        >
          <CyberIcon name="plus" size={11} /> NEW
        </button>
      </div>

      {leftTab === 'quickhacks' ? (
        <>
          <div className="cyberdeck-library-controls">
            <div className="cyber-search-reticle">
              <span className="search-prefix">&gt;</span>
              <input
                type="text"
                className="cyber-search-input"
                placeholder="Filter quickhacks..."
                aria-label="Filter quickhacks"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
            <div className="cyberdeck-filter-pills">
              {(
                [
                  { id: 'all', label: 'ALL' },
                  { id: 'custom', label: 'MY VAULT' },
                  { id: 'builtin', label: 'STARTERS' },
                ] as const
              ).map((src) => (
                <button
                  key={src.id}
                  type="button"
                  className={`cyber-pill-btn ${sourceFilter === src.id ? 'active' : ''}`}
                  onClick={() => setSourceFilter(src.id)}
                >
                  {src.label}
                </button>
              ))}
            </div>
            <div className="cyberdeck-filter-pills">
              {SIGNAL_KIND_FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={`cyber-pill-btn ${kindFilter === f.id ? 'active' : ''}`}
                  onClick={() => setKindFilter(f.id)}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="cyberdeck-qh-list" role="listbox" aria-label="Quickhack List">
            {filteredQuickhacks.length === 0 ? (
              <div className="cyber-empty-state">
                <div className="cyber-empty-icon">
                  <CyberIcon name="radar" size={28} />
                </div>
                <div className="cyber-empty-title">NO MATCHING QUICKHACKS</div>
                <div className="cyber-empty-desc">
                  Adjust filters, click + NEW, or capture a signal in 1 · DISCOVER.
                </div>
              </div>
            ) : (
              filteredQuickhacks.map((qh) => {
                const isSelected = selectedQuickhack?.id === qh.id;
                const st = getQuickhackStatus(qh);
                return (
                  <div
                    key={qh.id}
                    role="option"
                    aria-selected={isSelected}
                    tabIndex={0}
                    className={`cyberdeck-qh-card ${isSelected ? 'is-selected' : ''}`}
                    onClick={() => {
                      selectQuickhack(qh.id);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        selectQuickhack(qh.id);
                      }
                    }}
                  >
                    <div className="cyberdeck-qh-card-main">
                      <div className="cyberdeck-qh-name">{qh.name}</div>
                      <div className="cyberdeck-qh-meta-row">
                        <span className="cyberdeck-qh-status">
                          <span className={`status-led led-sm ${st.led}`} />
                          {st.label}
                        </span>
                        <span className="cyberdeck-qh-cat">
                          {qh.builtIn ? 'STARTER' : 'CUSTOM'} · {qh.category}
                        </span>
                      </div>
                    </div>
                    <div className="cyberdeck-qh-card-right">
                      <span className="cyberdeck-qh-slot-tag">
                        {qh.deckSlot ? `S${qh.deckSlot}` : qh.activeTx ? 'TX' : 'RX'}
                      </span>
                      {!qh.builtIn && (
                        <button
                          type="button"
                          className="cyber-hud-btn btn-sm btn-danger"
                          title="Delete quickhack"
                          aria-label={`Delete ${qh.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (confirmDeleteQhId === qh.id) {
                              void handleDeleteQuickhack(qh.id);
                            } else {
                              setConfirmDeleteQhId(qh.id);
                            }
                          }}
                        >
                          <CyberIcon name={confirmDeleteQhId === qh.id ? 'check' : 'trash'} size={10} />
                        </button>
                      )}
                      <span className="cyberdeck-qh-icon-box">
                        <CyberIcon name={kindToIcon(qh.kind)} size={15} />
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </>
      ) : (
        <div className="cyberdeck-qh-list" aria-label="Signal Library">
          {recentCaptures.length === 0 ? (
            <div className="cyber-empty-state">
              <div className="cyber-empty-title">SIGNAL LIBRARY EMPTY</div>
              <div className="cyber-empty-desc">
                Capture IR, Sub-GHz, SDR OOK, or import a .sub file in 1 · DISCOVER.
              </div>
            </div>
          ) : (
            recentCaptures.map((cap) => (
              <div
                key={cap.id}
                className={`cyberdeck-qh-card ${activeCapture?.id === cap.id ? 'is-selected' : ''}`}
                onClick={() => selectCapture(cap)}
              >
                <div className="cyberdeck-qh-card-main">
                  <div className="cyberdeck-qh-name">{cap.name}</div>
                  <div className="cyberdeck-qh-meta-row">
                    <span className="cyberdeck-qh-cat">
                      {cap.protocol || 'RAW'} · {cap.pulseCount ?? 0}p · {cap.durationMs ?? 0} ms
                    </span>
                  </div>
                </div>
                <div className="cyberdeck-qh-card-right">
                  <button
                    type="button"
                    className="cyber-hud-btn btn-sm"
                    title="Inspect in 2 · ANALYZE"
                    onClick={(e) => {
                      e.stopPropagation();
                      selectCapture(cap, { analyze: true });
                    }}
                  >
                    ANALYZE
                  </button>
                  <button
                    type="button"
                    className="cyber-hud-btn btn-sm btn-primary"
                    title="Save as Quickhack"
                    onClick={(e) => {
                      e.stopPropagation();
                      openSaveCaptureAsQuickhack(cap);
                    }}
                  >
                    <CyberIcon name="save" size={10} />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </section>
  );
}
