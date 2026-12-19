import React, { useState } from 'react';
import { CyberIcon } from './CyberIcon';
import type {
  MultiSignalBitMatrix,
  SignalBitDiffResult,
  SignalDecodedData,
  SignalStructureAnalysis,
  SignalTimingStats,
} from '../types/cyberdeck';

// Presentational panels of the 2 · ANALYZE stage (F-50), split out of CyberdeckView.

/** Bit string with changed bits ('^' in mask) highlighted, grouped by nibble. */
export function BitStrip({ bits, mask }: { bits: string; mask: string }): React.JSX.Element {
  const elements: React.ReactNode[] = [];
  for (let i = 0; i < bits.length; i++) {
    if (i > 0 && i % 4 === 0) {
      elements.push(
        <span key={`sp-${i}`} className="cyberdeck-bit-gap">
          {i % 8 === 0 ? '  ' : ' '}
        </span>,
      );
    }
    const changed = i < mask.length && mask[i] === '^';
    elements.push(
      <span
        key={`b-${i}`}
        className={changed ? 'cyberdeck-bit-changed' : 'cyberdeck-bit-static'}
        title={`Bit ${i}${changed ? ' (CHANGED)' : ' (STATIC)'}`}
      >
        {bits[i]}
      </span>,
    );
  }
  return <span className="cyberdeck-bit-strip">{elements}</span>;
}

export function BitDiffPanel({ result }: { result: SignalBitDiffResult | null }): React.JSX.Element | null {
  if (!result || result.comparedBits <= 0) return null;
  return (
    <div className="cyber-hud-card cyberdeck-subcard" style={{ margin: '0 0.65rem 0.65rem' }}>
      <div className="cyberdeck-subcard-title">
        <CyberIcon name="radar" size={12} /> BIT-LEVEL DIFF ({result.comparedBits} BITS ·{' '}
        {result.changedBitCount} CHANGED)
        <span className="cyberdeck-kv-badge" style={{ marginLeft: 'auto' }}>
          XOR {result.xorHex}
        </span>
      </div>
      <div className="cyberdeck-muted-note">{result.summary}</div>
      <div className="cyberdeck-bitdiff-rows">
        <div className="cyberdeck-bitdiff-row">
          <span className="cyberdeck-bitdiff-label" title={result.labelA}>
            A · {result.hexA}
          </span>
          <BitStrip bits={result.bitsA} mask={result.diffMask} />
        </div>
        <div className="cyberdeck-bitdiff-row">
          <span className="cyberdeck-bitdiff-label" title={result.labelB}>
            B · {result.hexB}
          </span>
          <BitStrip bits={result.bitsB} mask={result.diffMask} />
        </div>
      </div>
      {result.ranges && result.ranges.length > 0 && (
        <div className="cyberdeck-bitrange-list">
          {result.ranges.map((r, idx) => (
            <span
              key={`rg-${idx}`}
              className={`cyberdeck-bitrange-chip ${r.changed ? 'changed' : 'static'}`}
              title={r.hint}
            >
              Bits {r.startBit}..{r.endBit} {r.changed ? 'CHANGED' : 'STATIC'}:{' '}
              {r.changed ? `${r.hexA || r.bitsA} -> ${r.hexB || r.bitsB}` : r.hexA || r.bitsA}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export interface BitMatrixPanelProps {
  matrix: MultiSignalBitMatrix | null;
  activeCaptureId?: string;
  compareCaptureId: string;
  onSelectCapture: (captureId: string) => void;
  onToggleCompare: (captureId: string) => void;
}

export function BitMatrixPanel({
  matrix,
  activeCaptureId,
  compareCaptureId,
  onSelectCapture,
  onToggleCompare,
}: BitMatrixPanelProps): React.JSX.Element | null {
  if (!matrix || matrix.rows.length < 2) return null;
  return (
    <div className="cyber-hud-card cyberdeck-subcard" style={{ margin: '0 0.65rem 0.65rem' }}>
      <div className="cyberdeck-subcard-title">
        <CyberIcon name="chart" size={12} /> MULTI-SIGNAL BIT MATRIX ({matrix.rows.length} CAPTURES ·{' '}
        {matrix.bitCount} BITS)
        <span className="cyberdeck-kv-badge" style={{ marginLeft: 'auto' }}>
          {matrix.staticCount} STATIC · {matrix.dynamicCount} DYNAMIC
        </span>
      </div>
      <div className="cyberdeck-muted-note">
        {matrix.summary} · Highlighted bits vary across captures (Button / Key / Counter); muted bits are constant (Device ID / Header).
      </div>
      {matrix.rollingNote && (
        <div
          className={`cyberdeck-rolling-verdict ${
            matrix.rollingVerdict === 'ROLLING_CODE' || matrix.rollingVerdict === 'ENCRYPTED_OR_ROLLING'
              ? 'rolling'
              : 'fixed'
          }`}
        >
          <CyberIcon name="shield" size={12} /> {matrix.rollingNote}
        </div>
      )}
      <div className="cyberdeck-bitmatrix-table">
        {matrix.rows.map((row) => {
          const isActive = activeCaptureId === row.captureId;
          const isComp = compareCaptureId === row.captureId;
          return (
            <div
              key={row.captureId}
              className={`cyberdeck-bitmatrix-row ${isActive ? 'active' : ''}`}
            >
              <button
                type="button"
                className="cyberdeck-bitmatrix-name"
                onClick={() => onSelectCapture(row.captureId)}
                title={`Select ${row.name}`}
              >
                {row.name}
              </button>
              <span className="cyberdeck-bitmatrix-hex">{row.hexBytes}</span>
              <BitStrip bits={row.bits} mask={matrix.changedColumns} />
              <button
                type="button"
                className={`cyber-hud-btn btn-sm ${isComp ? 'btn-primary' : ''}`}
                onClick={() => onToggleCompare(row.captureId)}
                title="Use this capture in Compare Diff"
              >
                {isComp ? 'DIFFING' : 'DIFF'}
              </button>
            </div>
          );
        })}
      </div>
      {matrix.ranges && matrix.ranges.length > 0 && (
        <div className="cyberdeck-bitrange-list">
          {matrix.ranges.map((r, idx) => (
            <span
              key={`mrg-${idx}`}
              className={`cyberdeck-bitrange-chip ${r.changed ? 'changed' : 'static'}`}
              title={r.hint}
            >
              Bits {r.startBit}..{r.endBit} {r.changed ? 'DYNAMIC' : 'STATIC'}:{' '}
              {r.changed ? r.hint : r.hexA || r.bitsA}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export interface DecodedDataPanelProps {
  data: SignalDecodedData | null;
  lsbFirst: boolean;
  invertBits: boolean;
  onLsbFirstChange: (v: boolean) => void;
  onInvertBitsChange: (v: boolean) => void;
}

export function DecodedDataPanel({
  data,
  lsbFirst,
  invertBits,
  onLsbFirstChange,
  onInvertBitsChange,
}: DecodedDataPanelProps): React.JSX.Element | null {
  const [copied, setCopied] = useState<string>('');
  if (!data) return null;
  return (
    <div className="cyber-hud-card cyberdeck-subcard" style={{ margin: '0 0.65rem 0.65rem' }}>
      <div className="cyberdeck-subcard-title">
        <CyberIcon name="terminal" size={12} /> DECODED DATA ({data.bitCount} BITS · {data.protocol})
        <label className="cyberdeck-flash-checkbox" style={{ paddingBottom: 0 }}>
          <input
            type="checkbox"
            checked={lsbFirst}
            onChange={(e) => onLsbFirstChange(e.target.checked)}
          />
          <span>LSB-first</span>
        </label>
        <label className="cyberdeck-flash-checkbox" style={{ paddingBottom: 0 }}>
          <input
            type="checkbox"
            checked={invertBits}
            onChange={(e) => onInvertBitsChange(e.target.checked)}
          />
          <span>Invert (0/1)</span>
        </label>
        {data.hexBytes && (
          <button
            type="button"
            className="cyber-hud-btn btn-sm"
            style={{ marginLeft: 'auto' }}
            onClick={() => {
              void navigator.clipboard.writeText(data.hexBytes).then(() => {
                setCopied('hex');
                window.setTimeout(() => setCopied(''), 1400);
              });
            }}
          >
            <CyberIcon name={copied === 'hex' ? 'check' : 'copy'} size={11} />{' '}
            {copied === 'hex' ? 'COPIED' : 'COPY HEX'}
          </button>
        )}
        {data.asciiText && (
          <button
            type="button"
            className="cyber-hud-btn btn-sm"
            onClick={() => {
              void navigator.clipboard.writeText(data.asciiText).then(() => {
                setCopied('ascii');
                window.setTimeout(() => setCopied(''), 1400);
              });
            }}
          >
            <CyberIcon name={copied === 'ascii' ? 'check' : 'copy'} size={11} />{' '}
            {copied === 'ascii' ? 'COPIED' : 'COPY ASCII'}
          </button>
        )}
      </div>
      <div className="cyberdeck-muted-note">
        {data.encoding}
        {data.note ? ` · ${data.note}` : ''}
      </div>
      {(data.bit0Timing || data.bit1Timing || data.headerTiming) && (
        <div className="cyberdeck-telemetry-grid">
          {data.bit0Timing && (
            <div className="cyberdeck-telem-cell">
              <span>BIT 0 (+HIGH / -LOW)</span>
              <strong>{data.bit0Timing}</strong>
            </div>
          )}
          {data.bit1Timing && (
            <div className="cyberdeck-telem-cell">
              <span>BIT 1 (+HIGH / -LOW)</span>
              <strong>{data.bit1Timing}</strong>
            </div>
          )}
          {data.bitPeriodUs ? (
            <div className="cyberdeck-telem-cell">
              <span>BIT PERIOD</span>
              <strong>~{data.bitPeriodUs} us</strong>
            </div>
          ) : null}
          {data.headerTiming && (
            <div className="cyberdeck-telem-cell">
              <span>PREAMBLE / HEADER</span>
              <strong>{data.headerTiming}</strong>
            </div>
          )}
        </div>
      )}
      <div className="cyberdeck-telemetry-grid">
        {data.addressSummary && (
          <div className="cyberdeck-telem-cell">
            <span>ADDRESS</span>
            <strong>{data.addressSummary}</strong>
          </div>
        )}
        {data.commandSummary && (
          <div className="cyberdeck-telem-cell">
            <span>COMMAND / KEY</span>
            <strong>{data.commandSummary}</strong>
          </div>
        )}
        <div className="cyberdeck-telem-cell">
          <span>HEX BYTES</span>
          <strong>{data.hexBytes || '-'}</strong>
        </div>
        <div className="cyberdeck-telem-cell">
          <span>DECIMAL</span>
          <strong>{data.decimalValues || '-'}</strong>
        </div>
        <div className="cyberdeck-telem-cell">
          <span>ASCII TEXT</span>
          <strong>{data.asciiText || '-'}</strong>
        </div>
      </div>
      {data.bits && (
        <div className="cyberdeck-raw-box">BITS: {data.bits}</div>
      )}
    </div>
  );
}

export interface FrameStructurePanelProps {
  structure: SignalStructureAnalysis | null;
  onIsolate: (frameIdx: number) => void;
  onExtractAll: () => void;
}

export function FrameStructurePanel({ structure, onIsolate, onExtractAll }: FrameStructurePanelProps): React.JSX.Element | null {
  if (!structure || structure.frames.length === 0) return null;
  return (
    <div className="cyber-hud-card cyberdeck-subcard" style={{ margin: '0 0.65rem 0.65rem' }}>
      <div className="cyberdeck-subcard-title">
        <CyberIcon name="wave" size={12} /> FRAME STRUCTURE &amp; PREAMBLE ({structure.totalFrames}{' '}
        FRAMES · {structure.uniqueFrameCount} UNIQUE)
        <div style={{ marginLeft: 'auto', display: 'flex', gap: '0.35rem' }}>
          <button
            type="button"
            className="cyber-hud-btn btn-sm btn-primary"
            onClick={() => onIsolate(-1)}
          >
            <CyberIcon name="target" size={11} /> AUTO-ISOLATE BEST
          </button>
          {structure.uniqueFrameCount > 1 && (
            <button
              type="button"
              className="cyber-hud-btn btn-sm"
              onClick={() => onExtractAll()}
            >
              <CyberIcon name="download" size={11} /> EXTRACT ALL UNIQUE ({structure.uniqueFrameCount})
            </button>
          )}
        </div>
      </div>
      <div className="cyberdeck-telemetry-grid">
        <div className="cyberdeck-telem-cell">
          <span>UNIT TIME (Te)</span>
          <strong>{structure.unitTimeUs > 0 ? `~${structure.unitTimeUs} us` : '-'}</strong>
        </div>
        <div className="cyberdeck-telem-cell">
          <span>PREAMBLE / HEADER</span>
          <strong>{structure.preambleSummary || 'None'}</strong>
        </div>
        <div className="cyberdeck-telem-cell">
          <span>SYNC / FRAME GAP</span>
          <strong>{structure.syncGapUs > 0 ? `${structure.syncGapUs} us` : 'None'}</strong>
        </div>
        <div className="cyberdeck-telem-cell">
          <span>BURSTS / ENCODING</span>
          <strong>
            {structure.totalBursts} burst(s) · {structure.encodingHint}
          </strong>
        </div>
      </div>
      <div className="cyberdeck-frame-table">
        {structure.frames.slice(0, 8).map((fr) => (
          <div
            key={`fr-${fr.index}`}
            className={`cyberdeck-frame-row ${fr.index === structure.bestFrameIndex ? 'best' : ''}`}
          >
            <span className="cyberdeck-kv-badge">#{fr.index + 1}</span>
            <span className="cyberdeck-kv-badge">x{fr.repeatCount}</span>
            <span className="file-backed-badge">
              {fr.isRepeatStub ? 'REPEAT STUB' : fr.protocol || 'RAW'}
            </span>
            <span className="cyberdeck-frame-hex">
              {fr.hexBytes || `${fr.pulseCount} pulses`} ({fr.bitCount}b · {fr.pulseCount}p)
            </span>
            <span className="cyberdeck-frame-pre">{fr.preambleInfo}</span>
            <button
              type="button"
              className="cyber-hud-btn btn-sm"
              onClick={() => onIsolate(fr.index)}
            >
              ISOLATE
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

export function TimingTelemetryPanel({
  stats,
  rawTimingsUs,
}: {
  stats: SignalTimingStats | null;
  rawTimingsUs: number[];
}): React.JSX.Element | null {
  const [copied, setCopied] = useState<boolean>(false);
  if (!stats) return null;
  return (
    <div className="cyber-hud-card cyberdeck-subcard" style={{ margin: '0 0.65rem 0.65rem' }}>
      <div className="cyberdeck-subcard-title">
        <CyberIcon name="chart" size={12} /> TIMING TELEMETRY &amp; RAW PULSES
        {stats.has38kHzCarrier && (
          <span className="file-backed-badge">38 KHZ CARRIER DETECTED</span>
        )}
        <button
          type="button"
          className="cyber-hud-btn btn-sm"
          style={{ marginLeft: 'auto' }}
          onClick={() => {
            const rawText = rawTimingsUs.join(' ');
            void navigator.clipboard.writeText(rawText).then(() => {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1400);
            });
          }}
        >
          <CyberIcon name={copied ? 'check' : 'copy'} size={11} />{' '}
          {copied ? 'COPIED' : 'COPY RAW US'}
        </button>
      </div>
      <div className="cyberdeck-telemetry-grid">
        <div className="cyberdeck-telem-cell">
          <span>PULSES / DUR</span>
          <strong>
            {stats.pulseCount}p · {stats.durationMs} ms
          </strong>
        </div>
        <div className="cyberdeck-telem-cell">
          <span>MARK (+HIGH) MIN / AVG / MAX</span>
          <strong>
            {stats.markMinUs} / {stats.markAvgUs} / {stats.markMaxUs} us
          </strong>
        </div>
        <div className="cyberdeck-telem-cell">
          <span>SPACE (-LOW) MIN / AVG / MAX</span>
          <strong>
            {stats.spaceMinUs} / {stats.spaceAvgUs} / {stats.spaceMaxUs} us
          </strong>
        </div>
        <div className="cyberdeck-telem-cell">
          <span>DUTY / EST RATE</span>
          <strong>
            {stats.dutyPercent}% ·{' '}
            {stats.estBitrateBps >= 1000
              ? `${(stats.estBitrateBps / 1000).toFixed(1)} kbps`
              : `${stats.estBitrateBps} bps`}
          </strong>
        </div>
      </div>
      <div className="cyberdeck-raw-box">{stats.rawPreview}</div>
    </div>
  );
}
