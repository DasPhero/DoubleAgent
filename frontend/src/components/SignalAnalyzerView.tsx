import React, { useEffect, useRef, useState, useCallback } from 'react';
import { CyberIcon } from './CyberIcon';
import type { LogicCaptureResult, SignalCapture } from '../types/cyberdeck';

export interface DecodedByte {
  byte: number;
  timeMs: number;
  channel: 'rx' | 'tx';
}

export interface PinTransition {
  pin: 'dtr' | 'rts';
  state: boolean;
  timeMs: number;
}

export interface SignalFeedChunk {
  seq: number;
  data: string;
}

export interface SignalAnalyzerProps {
  sessionId?: string;
  mode?: 'uart' | 'pulse' | 'logic';
  port?: string;
  baudRate?: number;
  dtr?: boolean;
  rts?: boolean;
  rxDataFeed?: string;
  rxDataSeq?: number;
  rxFeedChunks?: SignalFeedChunk[];
  txDataFeed?: string;
  txDataSeq?: number;
  txFeedChunks?: SignalFeedChunk[];
  pulseCapture?: SignalCapture | null;
  compareCapture?: SignalCapture | null;
  logicCapture?: LogicCaptureResult | null;
  visibleChannels?: number[];
  soloChannel?: number | null;
  onLogicRangeSelect?: (startSample: number, endSample: number) => void;
  onPulseRangeSelect?: (startPulseIdx: number, endPulseIdx: number) => void;
  onClose?: () => void;
}

const MAX_PACKETS = 2000;
const CHANNEL_HEIGHT = 58;
const LABEL_WIDTH = 90;

function resolveThemeColor(el: HTMLElement | null, varName: string, fallback: string): string {
  if (!el || typeof window === 'undefined' || !window.getComputedStyle) {
    return fallback;
  }
  const val = window.getComputedStyle(el).getPropertyValue(varName).trim();
  return val || fallback;
}

export function SignalAnalyzerView({
  mode = 'uart',
  port = 'UART',
  baudRate = 115200,
  dtr = true,
  rts = true,
  rxDataFeed,
  rxDataSeq,
  rxFeedChunks,
  txDataFeed,
  txDataSeq,
  txFeedChunks,
  pulseCapture,
  compareCapture,
  logicCapture,
  visibleChannels,
  soloChannel = null,
  onLogicRangeSelect,
  onPulseRangeSelect,
  onClose,
}: SignalAnalyzerProps): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  // UART capture buffer state
  const bytesRef = useRef<DecodedByte[]>([]);
  const pinEventsRef = useRef<PinTransition[]>([]);
  const startTimeRef = useRef<number>(Date.now());

  // Interactive controls
  const [isLive, setIsLive] = useState<boolean>(mode === 'uart');
  const [zoom, setZoom] = useState<number>(1.0); // 0.2x to 12.0x
  const [scrollOffsetMs, setScrollOffsetMs] = useState<number>(0);
  const [cursorAUs, setCursorAUs] = useState<number | null>(null);
  const [cursorBUs, setCursorBUs] = useState<number | null>(null);
  const [hoverInfo, setHoverInfo] = useState<string>('');
  const [enabledChannels, setEnabledChannels] = useState<{
    rx: boolean;
    tx: boolean;
    dtr: boolean;
    rts: boolean;
  }>({
    rx: true,
    tx: true,
    dtr: true,
    rts: true,
  });

  const [packetStats, setPacketStats] = useState<{ total: number; rx: number; tx: number }>({
    total: 0,
    rx: 0,
    tx: 0,
  });
  const baudRateRef = useRef<number>(baudRate);
  baudRateRef.current = baudRate;
  const lastRxSeqRef = useRef<number>(0);
  const lastTxSeqRef = useRef<number>(0);
  const [interactionMode, setInteractionMode] = useState<'pan' | 'select'>('select');
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const dragStartXRef = useRef<number>(0);
  const dragStartOffsetRef = useRef<number>(0);
  const dragMovedRef = useRef<boolean>(false);

  const emitRangeCallbacks = useCallback(
    (aUs: number | null, bUs: number | null) => {
      if (aUs === null || bUs === null) return;
      const loUs = Math.min(aUs, bUs);
      const hiUs = Math.max(aUs, bUs);

      if (mode === 'logic' && logicCapture && logicCapture.samples.length > 0 && onLogicRangeSelect) {
        const rateHz = logicCapture.sampleRateHz || 1000000;
        const maxIdx = logicCapture.samples.length - 1;
        const s0 = Math.max(0, Math.min(maxIdx, Math.floor((loUs * rateHz) / 1_000_000)));
        const s1 = Math.max(s0, Math.min(maxIdx, Math.ceil((hiUs * rateHz) / 1_000_000)));
        onLogicRangeSelect(s0, s1);
      } else if (
        mode === 'pulse' &&
        pulseCapture?.rawTimingsUs &&
        pulseCapture.rawTimingsUs.length > 0 &&
        onPulseRangeSelect
      ) {
        const timings = pulseCapture.rawTimingsUs;
        let acc = 0;
        let startIdx = 0;
        let endIdx = timings.length - 1;
        let foundStart = false;
        for (let i = 0; i < timings.length; i++) {
          const dur = Math.abs(timings[i]);
          const nextAcc = acc + dur;
          if (!foundStart && nextAcc >= loUs) {
            startIdx = i;
            foundStart = true;
          }
          if (acc <= hiUs) {
            endIdx = i;
          }
          acc = nextAcc;
        }
        if (endIdx < startIdx) endIdx = startIdx;
        onPulseRangeSelect(startIdx, endIdx);
      }
    },
    [mode, logicCapture, pulseCapture, onLogicRangeSelect, onPulseRangeSelect]
  );

  // Reset pan when a new pulse or logic capture is selected
  useEffect(() => {
    if (mode === 'pulse' || mode === 'logic') {
      setScrollOffsetMs(0);
      setZoom(1.0);
      setCursorAUs(null);
      setCursorBUs(null);
    }
  }, [mode, pulseCapture?.id, logicCapture?.id, logicCapture?.samples.length]);

  const appendUartBytes = useCallback((channel: 'rx' | 'tx', chunk: string) => {
    if (!chunk) return;
    const now = Date.now() - startTimeRef.current;
    const newBytes: DecodedByte[] = [];
    const bitPeriodMs = (1000 / (baudRateRef.current || 115200)) * 10;
    for (let i = 0; i < chunk.length; i++) {
      newBytes.push({
        byte: chunk.charCodeAt(i) & 0xff,
        timeMs: now + i * bitPeriodMs,
        channel,
      });
    }
    bytesRef.current = [...bytesRef.current, ...newBytes].slice(-MAX_PACKETS);
    let rx = 0;
    let tx = 0;
    for (const entry of bytesRef.current) {
      if (entry.channel === 'rx') rx++;
      else tx++;
    }
    setPacketStats({ total: bytesRef.current.length, rx, tx });
  }, []);

  // Ingest incoming RX chunks (monotonic sequence avoids drops and duplicates)
  useEffect(() => {
    if (mode !== 'uart' || !rxFeedChunks || rxFeedChunks.length === 0) return;
    let combined = '';
    let maxSeq = lastRxSeqRef.current;
    for (const item of rxFeedChunks) {
      if (item.seq > maxSeq) {
        combined += item.data;
        maxSeq = item.seq;
      }
    }
    if (maxSeq > lastRxSeqRef.current) {
      lastRxSeqRef.current = maxSeq;
      appendUartBytes('rx', combined);
    }
  }, [mode, rxFeedChunks, appendUartBytes]);

  // Legacy RX string (+ optional seq) fallback
  useEffect(() => {
    if (mode !== 'uart' || rxFeedChunks !== undefined || !rxDataFeed) return;
    if (rxDataSeq !== undefined) {
      if (rxDataSeq <= lastRxSeqRef.current) return;
      lastRxSeqRef.current = rxDataSeq;
    }
    appendUartBytes('rx', rxDataFeed);
  }, [mode, rxFeedChunks, rxDataFeed, rxDataSeq, appendUartBytes]);

  // Ingest outgoing TX chunks (monotonic sequence avoids drops and duplicates)
  useEffect(() => {
    if (mode !== 'uart' || !txFeedChunks || txFeedChunks.length === 0) return;
    let combined = '';
    let maxSeq = lastTxSeqRef.current;
    for (const item of txFeedChunks) {
      if (item.seq > maxSeq) {
        combined += item.data;
        maxSeq = item.seq;
      }
    }
    if (maxSeq > lastTxSeqRef.current) {
      lastTxSeqRef.current = maxSeq;
      appendUartBytes('tx', combined);
    }
  }, [mode, txFeedChunks, appendUartBytes]);

  // Legacy TX string (+ optional seq) fallback
  useEffect(() => {
    if (mode !== 'uart' || txFeedChunks !== undefined || !txDataFeed) return;
    if (txDataSeq !== undefined) {
      if (txDataSeq <= lastTxSeqRef.current) return;
      lastTxSeqRef.current = txDataSeq;
    }
    appendUartBytes('tx', txDataFeed);
  }, [mode, txFeedChunks, txDataFeed, txDataSeq, appendUartBytes]);

  useEffect(() => {
    if (mode !== 'uart') return;
    const now = Date.now() - startTimeRef.current;
    pinEventsRef.current.push({ pin: 'dtr', state: dtr, timeMs: now });
  }, [mode, dtr]);

  useEffect(() => {
    if (mode !== 'uart') return;
    const now = Date.now() - startTimeRef.current;
    pinEventsRef.current.push({ pin: 'rts', state: rts, timeMs: now });
  }, [mode, rts]);

  const drawPulseWaveform = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      width: number,
      height: number,
      accentBright: string,
      accentText: string
    ) => {
      const plotWidth = Math.max(100, width - LABEL_WIDTH);
      const primaryTimings = pulseCapture?.rawTimingsUs ?? [];
      const secondaryTimings = compareCapture?.rawTimingsUs ?? [];

      const calcDurationUs = (arr: number[]) =>
        arr.reduce((sum, v) => sum + Math.abs(v), 0);

      const rawDurUs = Math.max(calcDurationUs(primaryTimings), calcDurationUs(secondaryTimings));
      const totalUs = rawDurUs > 0 ? Math.max(rawDurUs, 50) : 10000;
      const totalMs = totalUs / 1000;
      const visibleDurationMs = Math.max(0.01, totalMs / zoom);
      const startMs = Math.max(0, Math.min(scrollOffsetMs, Math.max(0, totalMs - visibleDurationMs * 0.2)));
      const endMs = startMs + visibleDurationMs;
      const pxPerMs = plotWidth / visibleDurationMs;

      // Grid & microsecond/millisecond ticks
      const rawStep = visibleDurationMs / 6;
      const tickIntervalMs = Math.max(0.005, Math.pow(10, Math.floor(Math.log10(Math.max(rawStep, 0.001)))));
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
      ctx.lineWidth = 1;
      ctx.font = '10px Consolas, monospace';
      ctx.fillStyle = '#94a3b8';

      const firstTick = Math.ceil(startMs / tickIntervalMs) * tickIntervalMs;
      for (let t = firstTick; t <= endMs; t += tickIntervalMs) {
        const x = LABEL_WIDTH + (t - startMs) * pxPerMs;
        ctx.beginPath();
        ctx.setLineDash([2, 4]);
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();
        ctx.setLineDash([]);
        const label = t < 2 ? `${Math.round(t * 1000)}us` : `${t.toFixed(t < 10 ? 1 : 0)}ms`;
        ctx.fillText(label, x + 3, 13);
      }

      const drawTrack = (
        timings: number[],
        label: string,
        subLabel: string,
        color: string,
        topY: number,
        trackHeight: number
      ) => {
        const bottomY = topY + trackHeight - 10;
        const midY = (topY + bottomY) / 2;

        // Track divider
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, bottomY + 8);
        ctx.lineTo(width, bottomY + 8);
        ctx.stroke();

        // Left label panel
        ctx.fillStyle = 'rgba(8, 13, 26, 0.92)';
        ctx.fillRect(0, topY - 4, LABEL_WIDTH - 6, trackHeight + 6);
        ctx.fillStyle = color;
        ctx.font = 'bold 10px Consolas, monospace';
        ctx.fillText(label, 8, midY - 2);
        ctx.fillStyle = '#94a3b8';
        ctx.font = '9px Consolas, monospace';
        ctx.fillText(subLabel, 8, midY + 11);

        if (timings.length === 0) {
          ctx.fillStyle = '#64748b';
          ctx.font = '11px Consolas, monospace';
          ctx.fillText('NO CAPTURED PULSES — SELECT A SIGNAL OR ARM CAPTURE', LABEL_WIDTH + 16, midY + 4);
          return;
        }

        // Draw genuine mark/space square wave
        ctx.beginPath();
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.8;

        let cursorUs = 0;
        let started = false;
        let lastY = bottomY;

        for (let i = 0; i < timings.length; i++) {
          const val = timings[i];
          const durUs = Math.abs(val);
          const isMark = val > 0 || (val === 0 && i % 2 === 0);
          const t0Ms = cursorUs / 1000;
          const t1Ms = (cursorUs + durUs) / 1000;
          cursorUs += durUs;

          if (t1Ms < startMs) continue;
          if (t0Ms > endMs) break;

          const x0 = LABEL_WIDTH + Math.max(0, t0Ms - startMs) * pxPerMs;
          const x1 = LABEL_WIDTH + Math.min(visibleDurationMs, t1Ms - startMs) * pxPerMs;
          const y = isMark ? topY + 4 : bottomY;

          if (!started) {
            ctx.moveTo(x0, y);
            started = true;
          } else if (y !== lastY) {
            ctx.lineTo(x0, y);
          }
          ctx.lineTo(x1, y);
          lastY = y;

          // Highlight pulse fill subtly for marks
          if (isMark && x1 - x0 >= 2) {
            ctx.save();
            ctx.fillStyle = color;
            ctx.globalAlpha = 0.14;
            ctx.fillRect(x0, topY + 4, x1 - x0, bottomY - (topY + 4));
            ctx.restore();
          }

          // Microsecond label when zoomed in enough
          if (x1 - x0 >= 34) {
            ctx.fillStyle = accentText;
            ctx.font = '9px Consolas, monospace';
            ctx.fillText(`${isMark ? '+' : '-'}${durUs}`, x0 + 3, isMark ? topY + 14 : bottomY - 4);
          }
        }
        ctx.stroke();
      };

      const hasCompare = secondaryTimings.length > 0;
      const trackHeight = hasCompare ? Math.max(66, Math.floor((height - 44) / 2)) : Math.max(92, height - 56);
      const primarySub = pulseCapture?.protocol
        ? `${pulseCapture.protocol}${pulseCapture.command ? ' ' + pulseCapture.command : ''}`
        : 'RAW US';

      drawTrack(primaryTimings, 'CH 0: SIG', primarySub.slice(0, 12), accentBright, 26, trackHeight);

      if (hasCompare) {
        const cmpSub = compareCapture?.protocol || 'REF US';
        drawTrack(
          secondaryTimings,
          'CH 1: REF',
          cmpSub.slice(0, 12),
          '#f59e0b',
          26 + trackHeight + 14,
          trackHeight
        );
      }

      // Draw translucent T1..T2 crop selection band and vertical cursors
      const startUs = startMs * 1000;
      const endUs = endMs * 1000;
      const pxPerUs = pxPerMs / 1000;
      if (cursorAUs !== null && cursorBUs !== null) {
        const loUs = Math.min(cursorAUs, cursorBUs);
        const hiUs = Math.max(cursorAUs, cursorBUs);
        if (hiUs >= startUs && loUs <= endUs) {
          const sx0 = Math.max(LABEL_WIDTH, LABEL_WIDTH + (loUs - startUs) * pxPerUs);
          const sx1 = Math.min(width, LABEL_WIDTH + (hiUs - startUs) * pxPerUs);
          ctx.save();
          ctx.fillStyle = accentBright;
          ctx.globalAlpha = 0.16;
          ctx.fillRect(sx0, 16, Math.max(1, sx1 - sx0), height - 16);
          ctx.restore();
        }
      }
      const drawPulseCursor = (tUs: number | null, label: string, color: string) => {
        if (tUs === null || tUs < startUs || tUs > endUs) return;
        const cx = LABEL_WIDTH + (tUs - startUs) * pxPerUs;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(cx, 16);
        ctx.lineTo(cx, height);
        ctx.stroke();
        ctx.fillStyle = color;
        ctx.font = 'bold 9px Consolas, monospace';
        ctx.fillText(label, cx + 3, height - 4);
      };
      drawPulseCursor(cursorAUs, 'T1', '#f59e0b');
      drawPulseCursor(cursorBUs, 'T2', '#10b981');
    },
    [pulseCapture, compareCapture, zoom, scrollOffsetMs, cursorAUs, cursorBUs]
  );

  const drawLogicWaveform = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      width: number,
      height: number,
      accentBright: string,
      accentText: string
    ) => {
      const plotWidth = Math.max(100, width - LABEL_WIDTH);
      if (!logicCapture || !logicCapture.samples || logicCapture.samples.length === 0) {
        ctx.fillStyle = '#64748b';
        ctx.font = '11px Consolas, monospace';
        ctx.fillText('NO LOGIC CAPTURE LOADED — CLICK CAPTURE LOGIC ON A CONNECTED PICO / SIMULATOR', 16, height / 2);
        return;
      }

      const samples = logicCapture.samples;
      const chCount = Math.min(16, Math.max(1, logicCapture.channelCount || 8));
      const rateHz = logicCapture.sampleRateHz || 1000000;
      const totalUs = (samples.length * 1_000_000) / rateHz;
      const visibleUs = Math.max(5, totalUs / zoom);
      const startUs = Math.max(0, Math.min(scrollOffsetMs * 1000, Math.max(0, totalUs - visibleUs * 0.2)));
      const endUs = startUs + visibleUs;
      const pxPerUs = plotWidth / visibleUs;

      // Determine displayed channels (Solo overrides visibleChannels; defaults to all channels)
      let displayChannels: number[];
      if (soloChannel !== null && soloChannel >= 0 && soloChannel < chCount) {
        displayChannels = [soloChannel];
      } else if (visibleChannels && visibleChannels.length > 0) {
        displayChannels = visibleChannels.filter((ch) => ch >= 0 && ch < chCount);
        if (displayChannels.length === 0) {
          displayChannels = Array.from({ length: chCount }, (_, i) => i);
        }
      } else {
        displayChannels = Array.from({ length: chCount }, (_, i) => i);
      }

      // Grid ticks in microseconds
      const rawStep = visibleUs / 6;
      const tickUs = Math.max(1, Math.pow(10, Math.floor(Math.log10(Math.max(rawStep, 1)))));
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
      ctx.lineWidth = 1;
      ctx.font = '9px Consolas, monospace';
      ctx.fillStyle = '#94a3b8';

      const firstTick = Math.ceil(startUs / tickUs) * tickUs;
      for (let t = firstTick; t <= endUs; t += tickUs) {
        const x = LABEL_WIDTH + (t - startUs) * pxPerUs;
        ctx.beginPath();
        ctx.setLineDash([2, 4]);
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillText(`${t.toFixed(0)}us`, x + 3, 11);
      }

      const rowH = Math.max(22, Math.floor((height - 22) / displayChannels.length));
      const palette = [accentBright, '#10b981', '#f59e0b', accentText, '#a855f7', '#38bdf8', '#fb7185', '#bef264'];
      const rowIndexByCh = new Map<number, number>();
      displayChannels.forEach((ch, idx) => rowIndexByCh.set(ch, idx));

      displayChannels.forEach((ch, rowIdx) => {
        const topY = 18 + rowIdx * rowH;
        const hiY = topY + Math.min(12, Math.max(4, Math.floor(rowH * 0.14)));
        const loY = topY + rowH - Math.min(14, Math.max(5, Math.floor(rowH * 0.16)));
        const color = palette[ch % palette.length];

        ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, topY + rowH);
        ctx.lineTo(width, topY + rowH);
        ctx.stroke();

        ctx.fillStyle = 'rgba(8, 13, 26, 0.92)';
        ctx.fillRect(0, topY, LABEL_WIDTH - 4, rowH);
        ctx.fillStyle = color;
        ctx.font = 'bold 9px Consolas, monospace';
        const chName = logicCapture.channelNames?.[ch] || `CH${ch}`;
        ctx.fillText(chName.slice(0, 12), 6, topY + rowH / 2 + 3);
        if (soloChannel === ch) {
          ctx.fillStyle = '#94a3b8';
          ctx.font = '8px Consolas, monospace';
          ctx.fillText('SOLO', 6, topY + rowH / 2 + 14);
        }

        const startIdx = Math.max(0, Math.floor((startUs * rateHz) / 1_000_000));
        const endIdx = Math.min(samples.length - 1, Math.ceil((endUs * rateHz) / 1_000_000));

        ctx.beginPath();
        ctx.strokeStyle = color;
        ctx.lineWidth = soloChannel === ch ? 2.0 : 1.4;

        let lastBit = (samples[startIdx] >> ch) & 1;
        const firstX = LABEL_WIDTH + ((startIdx * 1_000_000) / rateHz - startUs) * pxPerUs;
        ctx.moveTo(Math.max(LABEL_WIDTH, firstX), lastBit ? hiY : loY);

        for (let i = startIdx + 1; i <= endIdx; i++) {
          const bit = (samples[i] >> ch) & 1;
          const x = LABEL_WIDTH + ((i * 1_000_000) / rateHz - startUs) * pxPerUs;
          if (bit !== lastBit) {
            ctx.lineTo(x, lastBit ? hiY : loY);
            ctx.lineTo(x, bit ? hiY : loY);
            lastBit = bit;
          }
        }
        const finalX = LABEL_WIDTH + ((endIdx * 1_000_000) / rateHz - startUs) * pxPerUs;
        ctx.lineTo(Math.min(width, finalX), lastBit ? hiY : loY);
        ctx.stroke();
      });

      // Draw protocol decoder overlay bubbles on visible channels
      (logicCapture.decodedFrames || []).forEach((fr) => {
        const rowIdx = rowIndexByCh.get(fr.channel);
        if (rowIdx === undefined) return;
        const t0 = (fr.startSample * 1_000_000) / rateHz;
        const t1 = (Math.max(fr.endSample, fr.startSample + 2) * 1_000_000) / rateHz;
        if (t1 < startUs || t0 > endUs) return;
        const x0 = Math.max(LABEL_WIDTH + 2, LABEL_WIDTH + (t0 - startUs) * pxPerUs);
        const x1 = Math.min(width - 2, LABEL_WIDTH + (t1 - startUs) * pxPerUs);
        const bw = Math.max(36, x1 - x0);
        const by = 18 + rowIdx * rowH + 2;

        ctx.fillStyle = fr.kind === 'err' ? 'rgba(239, 68, 68, 0.35)' : 'rgba(8, 14, 26, 0.88)';
        ctx.strokeStyle = fr.kind === 'err' ? '#ef4444' : accentBright;
        ctx.lineWidth = 1;
        const bh = Math.min(22, Math.max(13, rowH - 5));
        ctx.fillRect(x0, by, bw, bh);
        ctx.strokeRect(x0, by, bw, bh);

        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 9px Consolas, monospace';
        ctx.fillText(fr.label, x0 + 3, by + Math.min(13, bh - 4));
      });

      // Trigger marker
      if (logicCapture.triggerIndex > 0) {
        const trigUs = (logicCapture.triggerIndex * 1_000_000) / rateHz;
        if (trigUs >= startUs && trigUs <= endUs) {
          const tx = LABEL_WIDTH + (trigUs - startUs) * pxPerUs;
          ctx.strokeStyle = '#ef4444';
          ctx.lineWidth = 1.2;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(tx, 14);
          ctx.lineTo(tx, height);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }

      // Shaded selection band between T1 & T2
      if (cursorAUs !== null && cursorBUs !== null) {
        const loUs = Math.min(cursorAUs, cursorBUs);
        const hiUs = Math.max(cursorAUs, cursorBUs);
        if (hiUs >= startUs && loUs <= endUs) {
          const sx0 = Math.max(LABEL_WIDTH, LABEL_WIDTH + (loUs - startUs) * pxPerUs);
          const sx1 = Math.min(width, LABEL_WIDTH + (hiUs - startUs) * pxPerUs);
          ctx.save();
          ctx.fillStyle = accentBright;
          ctx.globalAlpha = 0.16;
          ctx.fillRect(sx0, 14, Math.max(1, sx1 - sx0), height - 14);
          ctx.restore();
        }
      }

      // Interactive measurement cursors T1 & T2
      const drawCursor = (tUs: number | null, label: string, color: string) => {
        if (tUs === null || tUs < startUs || tUs > endUs) return;
        const cx = LABEL_WIDTH + (tUs - startUs) * pxPerUs;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(cx, 12);
        ctx.lineTo(cx, height);
        ctx.stroke();
        ctx.fillStyle = color;
        ctx.font = 'bold 9px Consolas, monospace';
        ctx.fillText(label, cx + 3, height - 4);
      };
      drawCursor(cursorAUs, 'T1', '#f59e0b');
      drawCursor(cursorBUs, 'T2', '#10b981');
    },
    [logicCapture, zoom, scrollOffsetMs, cursorAUs, cursorBUs, visibleChannels, soloChannel]
  );

  // Main Canvas Rendering Loop
  const renderCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = canvas.width;
    const height = canvas.height;
    const accentBright = resolveThemeColor(canvas, '--accent-bright', '#00f0ff');
    const accentText = resolveThemeColor(canvas, '--accent-text', '#5eead4');

    // Background
    ctx.fillStyle = '#060a12';
    ctx.fillRect(0, 0, width, height);

    if (mode === 'pulse') {
      drawPulseWaveform(ctx, width, height, accentBright, accentText);
      return;
    }
    if (mode === 'logic') {
      drawLogicWaveform(ctx, width, height, accentBright, accentText);
      return;
    }

    const plotWidth = width - LABEL_WIDTH;
    const bitDurationMs = 1000 / (baudRate || 115200);
    const frameDurationMs = bitDurationMs * 10; // 8N1 frame

    const pxPerMs = (plotWidth / 200) * zoom;
    const now = Date.now() - startTimeRef.current;
    const visibleDurationMs = plotWidth / pxPerMs;

    const startMs = isLive ? Math.max(0, now - visibleDurationMs) : scrollOffsetMs;
    const endMs = startMs + visibleDurationMs;

    // Grid & Timing Ticks
    const tickIntervalMs = Math.pow(10, Math.floor(Math.log10(visibleDurationMs / 5))) || 10;
    ctx.strokeStyle = 'rgba(51, 65, 85, 0.4)';
    ctx.lineWidth = 1;
    ctx.font = '10px Consolas, monospace';
    ctx.fillStyle = '#64748b';

    const firstTick = Math.ceil(startMs / tickIntervalMs) * tickIntervalMs;
    for (let t = firstTick; t <= endMs; t += tickIntervalMs) {
      const x = LABEL_WIDTH + (t - startMs) * pxPerMs;
      ctx.beginPath();
      ctx.setLineDash([2, 4]);
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillText(`${t.toFixed(0)}ms`, x + 3, 12);
    }

    const channels = [
      { id: 'rx', label: 'CH 0: RX', color: '#10b981', enabled: enabledChannels.rx },
      { id: 'tx', label: 'CH 1: TX', color: '#f59e0b', enabled: enabledChannels.tx },
      { id: 'dtr', label: 'CH 2: DTR', color: '#8b5cf6', enabled: enabledChannels.dtr },
      { id: 'rts', label: 'CH 3: RTS', color: accentBright, enabled: enabledChannels.rts },
    ];

    let currentY = 22;

    channels.forEach((ch) => {
      if (!ch.enabled) return;

      const topY = currentY;
      const bottomY = currentY + CHANNEL_HEIGHT - 12;
      const midY = (topY + bottomY) / 2;

      ctx.strokeStyle = 'rgba(30, 41, 59, 0.8)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, bottomY + 8);
      ctx.lineTo(width, bottomY + 8);
      ctx.stroke();

      ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
      ctx.fillRect(0, topY - 4, LABEL_WIDTH - 8, CHANNEL_HEIGHT);
      ctx.fillStyle = ch.color;
      ctx.font = 'bold 11px Consolas, monospace';
      ctx.fillText(ch.label, 8, midY + 4);

      if (ch.id === 'rx' || ch.id === 'tx') {
        const packets = bytesRef.current.filter(
          (b) => b.channel === ch.id && b.timeMs + frameDurationMs >= startMs && b.timeMs <= endMs
        );

        ctx.strokeStyle = ch.color;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(LABEL_WIDTH, topY);
        ctx.lineTo(width, topY);
        ctx.stroke();

        packets.forEach((pkt) => {
          const frameStartMs = pkt.timeMs;
          const byteVal = pkt.byte;
          const bits: number[] = [0];
          for (let i = 0; i < 8; i++) {
            bits.push((byteVal >> i) & 1);
          }
          bits.push(1);

          const frameStartX = LABEL_WIDTH + (frameStartMs - startMs) * pxPerMs;
          const frameWidth = frameDurationMs * pxPerMs;

          ctx.beginPath();
          ctx.strokeStyle = ch.color;
          ctx.lineWidth = 1.5;

          let lastLevel = 1;
          for (let bitIdx = 0; bitIdx < bits.length; bitIdx++) {
            const bitLevel = bits[bitIdx];
            const bitStartX = frameStartX + bitIdx * bitDurationMs * pxPerMs;
            const bitEndX = bitStartX + bitDurationMs * pxPerMs;
            const y = bitLevel === 1 ? topY : bottomY;

            if (bitLevel !== lastLevel) {
              ctx.lineTo(bitStartX, y);
            }
            ctx.lineTo(bitEndX, y);
            lastLevel = bitLevel;
          }
          ctx.stroke();

          if (frameStartX + frameWidth > LABEL_WIDTH && frameStartX < width) {
            const bubbleX = Math.max(LABEL_WIDTH + 2, frameStartX);
            const bubbleWidth = Math.min(frameWidth - 2, 80);
            const bubbleY = topY - 14;

            const isPrintable = byteVal >= 32 && byteVal <= 126;
            const charStr = isPrintable ? `'${String.fromCharCode(byteVal)}'` : 'HEX';
            const hexStr = `0x${byteVal.toString(16).toUpperCase().padStart(2, '0')}`;
            const labelStr = `${charStr} ${hexStr}`;

            ctx.fillStyle = ch.id === 'rx' ? 'rgba(16, 185, 129, 0.25)' : 'rgba(245, 158, 11, 0.25)';
            ctx.strokeStyle = ch.color;
            ctx.lineWidth = 1;

            ctx.beginPath();
            ctx.roundRect(bubbleX, bubbleY, Math.max(bubbleWidth, 68), 14, 3);
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = '#f8fafc';
            ctx.font = '9px Consolas, monospace';
            ctx.fillText(labelStr, bubbleX + 4, bubbleY + 10);
          }
        });
      } else {
        const pinState = ch.id === 'dtr' ? dtr : rts;
        const pinY = pinState ? topY : bottomY;

        ctx.strokeStyle = ch.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(LABEL_WIDTH, pinY);
        ctx.lineTo(width, pinY);
        ctx.stroke();

        ctx.fillStyle = ch.color;
        ctx.font = '10px Consolas, monospace';
        ctx.fillText(pinState ? 'HIGH (1)' : 'LOW (0)', LABEL_WIDTH + 6, pinY - 4);
      }

      currentY += CHANNEL_HEIGHT + 14;
    });
  }, [mode, drawPulseWaveform, drawLogicWaveform, baudRate, dtr, rts, enabledChannels, zoom, scrollOffsetMs, isLive]);

  // Animation Frame Loop (only continuous when in live UART mode)
  useEffect(() => {
    let animId = 0;
    const update = () => {
      renderCanvas();
      if (mode === 'uart' && isLive) {
        animId = requestAnimationFrame(update);
      }
    };
    update();
    return () => {
      if (animId) cancelAnimationFrame(animId);
    };
  }, [renderCanvas, mode, isLive]);

  useEffect(() => {
    const handleResize = () => {
      if (containerRef.current && canvasRef.current) {
        canvasRef.current.width = Math.max(320, containerRef.current.clientWidth);
        const logicDisplayCount =
          soloChannel !== null
            ? 1
            : visibleChannels && visibleChannels.length > 0
              ? visibleChannels.length
              : logicCapture?.channelCount || 8;
        canvasRef.current.height =
          mode === 'pulse'
            ? Math.max(180, Math.min(260, containerRef.current.clientHeight - 40))
            : mode === 'logic'
              ? soloChannel !== null
                ? 210
                : Math.max(220, logicDisplayCount * 28 + 26)
              : Math.max(260, containerRef.current.clientHeight - 40);
        renderCanvas();
      }
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [renderCanvas, mode, logicCapture?.channelCount, soloChannel, visibleChannels]);

  const getTimeUsFromClientX = useCallback(
    (clientX: number): number | null => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      const relX = clientX - rect.left - LABEL_WIDTH;
      const plotWidth = Math.max(100, canvas.width - LABEL_WIDTH);
      if (relX < 0) return null;
      const frac = Math.max(0, Math.min(1, relX / plotWidth));

      if (mode === 'logic' && logicCapture && logicCapture.samples.length > 0) {
        const rateHz = logicCapture.sampleRateHz || 1000000;
        const totalUs = (logicCapture.samples.length * 1_000_000) / rateHz;
        const visibleUs = Math.max(5, totalUs / zoom);
        const startUs = Math.max(0, Math.min(scrollOffsetMs * 1000, Math.max(0, totalUs - visibleUs * 0.2)));
        return startUs + frac * visibleUs;
      }
      if (mode === 'pulse' && pulseCapture?.rawTimingsUs && pulseCapture.rawTimingsUs.length > 0) {
        const rawDurUs = Math.max(
          pulseCapture.rawTimingsUs.reduce((s, v) => s + Math.abs(v), 0),
          (compareCapture?.rawTimingsUs ?? []).reduce((s, v) => s + Math.abs(v), 0)
        );
        const totalUs = Math.max(rawDurUs, 50);
        const totalMs = totalUs / 1000;
        const visibleMs = Math.max(0.01, totalMs / zoom);
        const startMs = Math.max(0, Math.min(scrollOffsetMs, Math.max(0, totalMs - visibleMs * 0.2)));
        return (startMs + frac * visibleMs) * 1000;
      }
      return null;
    },
    [mode, logicCapture, pulseCapture, compareCapture, zoom, scrollOffsetMs]
  );

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    dragMovedRef.current = false;
    const isRangeMode = (mode === 'logic' || mode === 'pulse') && (interactionMode === 'select' || e.shiftKey);

    if (isRangeMode) {
      const tUs = getTimeUsFromClientX(e.clientX);
      if (tUs !== null) {
        if (e.shiftKey && cursorAUs !== null) {
          setCursorBUs(tUs);
          emitRangeCallbacks(cursorAUs, tUs);
        } else {
          setCursorAUs(tUs);
          setCursorBUs(tUs);
        }
      }
    } else if (mode === 'logic' || mode === 'pulse') {
      const tUs = getTimeUsFromClientX(e.clientX);
      if (tUs !== null && e.shiftKey && cursorAUs !== null) {
        setCursorBUs(tUs);
        emitRangeCallbacks(cursorAUs, tUs);
      }
    }

    setIsDragging(true);
    if (mode === 'uart') {
      setIsLive(false);
    }
    dragStartXRef.current = e.clientX;
    dragStartOffsetRef.current = scrollOffsetMs;
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const plotWidth = Math.max(100, canvas.width - LABEL_WIDTH);

    if (mode === 'pulse' && pulseCapture?.rawTimingsUs && pulseCapture.rawTimingsUs.length > 0) {
      const cursorUs = getTimeUsFromClientX(e.clientX);
      if (cursorUs !== null) {
        let acc = 0;
        for (let i = 0; i < pulseCapture.rawTimingsUs.length; i++) {
          const val = pulseCapture.rawTimingsUs[i];
          const dur = Math.abs(val);
          if (cursorUs >= acc && cursorUs <= acc + dur) {
            setHoverInfo(`PULSE #${i + 1}: ${val >= 0 ? '+' : '-'}${dur} us @ ${(acc / 1000).toFixed(2)} ms`);
            break;
          }
          acc += dur;
        }
      }
    }

    if (!isDragging) return;
    const deltaX = e.clientX - dragStartXRef.current;
    if (Math.abs(deltaX) > 3) {
      dragMovedRef.current = true;
    }

    if ((mode === 'logic' || mode === 'pulse') && interactionMode === 'select') {
      const tUs = getTimeUsFromClientX(e.clientX);
      if (tUs !== null) {
        setCursorBUs(tUs);
      }
      return;
    }

    if (mode === 'logic' && logicCapture) {
      const rateHz = logicCapture.sampleRateHz || 1000000;
      const totalMs = (logicCapture.samples.length * 1000) / rateHz;
      const visibleMs = Math.max(0.005, totalMs / zoom);
      const pxPerMs = plotWidth / visibleMs;
      setScrollOffsetMs(Math.max(0, dragStartOffsetRef.current - deltaX / pxPerMs));
      return;
    }
    if (mode === 'pulse') {
      const rawDurUs = Math.max(
        (pulseCapture?.rawTimingsUs ?? []).reduce((s, v) => s + Math.abs(v), 0),
        (compareCapture?.rawTimingsUs ?? []).reduce((s, v) => s + Math.abs(v), 0)
      );
      const totalUs = rawDurUs > 0 ? Math.max(rawDurUs, 50) : 10000;
      const visibleMs = Math.max(0.01, totalUs / 1000 / zoom);
      const pxPerMs = plotWidth / visibleMs;
      setScrollOffsetMs(Math.max(0, dragStartOffsetRef.current - deltaX / pxPerMs));
      return;
    }

    const pxPerMs = (plotWidth / 200) * zoom;
    const deltaMs = deltaX / pxPerMs;
    setScrollOffsetMs(Math.max(0, dragStartOffsetRef.current - deltaMs));
  };

  const handleMouseUp = () => {
    if (isDragging && (mode === 'logic' || mode === 'pulse') && interactionMode === 'select') {
      if (cursorAUs !== null && cursorBUs !== null && Math.abs(cursorBUs - cursorAUs) > 0.1) {
        emitRangeCallbacks(cursorAUs, cursorBUs);
      }
    }
    setIsDragging(false);
  };

  const bitPeriodMicroSec = (1000000 / (baudRate || 115200)).toFixed(2);
  const pulseCount = pulseCapture?.rawTimingsUs?.length ?? 0;

  return (
    <div
      className="signal-analyzer-container"
      ref={containerRef}
      role="region"
      aria-label="Signal Analyzer"
    >
      <div className="signal-analyzer-header">
        <div className="analyzer-title-group">
          <span className="analyzer-badge">
            <CyberIcon name={mode === 'logic' ? 'chart' : 'wave'} size={14} />{' '}
            {mode === 'pulse'
              ? 'PULSE TIMING ANALYZER'
              : mode === 'logic'
                ? 'MULTI-CH LOGIC ANALYZER'
                : 'LOGIC ANALYZER'}
          </span>
          {mode === 'pulse' ? (
            <>
              <span className="analyzer-port-info">
                {pulseCapture
                  ? `${pulseCapture.protocol || 'RAW'} · ${pulseCount} pulses · ${pulseCapture.durationMs ?? 0} ms`
                  : 'NO SIGNAL LOADED'}
              </span>
              {hoverInfo && <span className="analyzer-stats">{hoverInfo}</span>}
              {cursorAUs !== null && cursorBUs !== null && Math.abs(cursorBUs - cursorAUs) > 0.1 && (
                <span className="analyzer-stats">
                  dt={Math.abs(cursorBUs - cursorAUs).toFixed(0)} us
                </span>
              )}
            </>
          ) : mode === 'logic' ? (
            <>
              <span className="analyzer-port-info">
                {logicCapture
                  ? `${logicCapture.channelCount}CH @ ${(logicCapture.sampleRateHz / 1000).toFixed(0)} kHz · ${logicCapture.samples.length} pts (${logicCapture.durationUs} us)`
                  : 'NO LOGIC CAPTURE'}
              </span>
              {cursorAUs !== null && cursorBUs !== null && (
                <span className="analyzer-stats">
                  dt={Math.abs(cursorBUs - cursorAUs).toFixed(1)} us (
                  {Math.abs(cursorBUs - cursorAUs) > 0
                    ? `${(1000 / Math.abs(cursorBUs - cursorAUs)).toFixed(2)} kHz`
                    : '-'}
                  )
                </span>
              )}
            </>
          ) : (
            <>
              <span className="analyzer-port-info">
                {port} @ {baudRate} baud ({bitPeriodMicroSec} us/bit)
              </span>
              <span className="analyzer-stats">
                Captured: {packetStats.total} pkts (RX {packetStats.rx} / TX {packetStats.tx})
              </span>
            </>
          )}
        </div>

        {mode === 'uart' && (
          <div className="analyzer-channel-selectors">
            <label className="analyzer-ch-label ch-rx">
              <input
                type="checkbox"
                checked={enabledChannels.rx}
                onChange={(e) =>
                  setEnabledChannels((prev) => ({ ...prev, rx: e.target.checked }))
                }
              />
              RX
            </label>
            <label className="analyzer-ch-label ch-tx">
              <input
                type="checkbox"
                checked={enabledChannels.tx}
                onChange={(e) =>
                  setEnabledChannels((prev) => ({ ...prev, tx: e.target.checked }))
                }
              />
              TX
            </label>
            <label className="analyzer-ch-label ch-dtr">
              <input
                type="checkbox"
                checked={enabledChannels.dtr}
                onChange={(e) =>
                  setEnabledChannels((prev) => ({ ...prev, dtr: e.target.checked }))
                }
              />
              DTR
            </label>
            <label className="analyzer-ch-label ch-rts">
              <input
                type="checkbox"
                checked={enabledChannels.rts}
                onChange={(e) =>
                  setEnabledChannels((prev) => ({ ...prev, rts: e.target.checked }))
                }
              />
              RTS
            </label>
          </div>
        )}

        <div className="analyzer-controls">
          {(mode === 'pulse' || mode === 'logic') && (
            <>
              <button
                type="button"
                className={`analyzer-btn ${interactionMode === 'select' ? 'active-live' : ''}`}
                onClick={() => setInteractionMode('select')}
                title="Drag across waveform to select T1..T2 range"
              >
                <CyberIcon name="target" size={12} /> Select
              </button>
              <button
                type="button"
                className={`analyzer-btn ${interactionMode === 'pan' ? 'active-live' : ''}`}
                onClick={() => setInteractionMode('pan')}
                title="Drag horizontally to pan timeline"
              >
                <CyberIcon name="wave" size={12} /> Pan
              </button>
              {(cursorAUs !== null || cursorBUs !== null) && (
                <button
                  type="button"
                  className="analyzer-btn"
                  onClick={() => {
                    setCursorAUs(null);
                    setCursorBUs(null);
                  }}
                  title="Clear T1/T2 range cursors"
                >
                  Clear T1/T2
                </button>
              )}
            </>
          )}
          {mode === 'uart' && (
            <button
              type="button"
              className={`analyzer-btn ${isLive ? 'active-live' : ''}`}
              onClick={() => setIsLive((prev) => !prev)}
              title={isLive ? 'Pause capture' : 'Resume live stream'}
            >
              {isLive ? (
                <>
                  <CyberIcon name="stop" size={12} /> Pause
                </>
              ) : (
                <>
                  <CyberIcon name="play" size={12} /> Live
                </>
              )}
            </button>
          )}
          <button
            type="button"
            className="analyzer-btn"
            onClick={() => setZoom((prev) => Math.min(12.0, prev * 1.4))}
            title="Zoom In"
          >
            <CyberIcon name="plus" size={12} /> Zoom
          </button>
          <button
            type="button"
            className="analyzer-btn"
            onClick={() => setZoom((prev) => Math.max(0.25, prev / 1.4))}
            title="Zoom Out"
          >
            <CyberIcon name="minus" size={12} /> Zoom
          </button>
          <button
            type="button"
            className="analyzer-btn"
            onClick={() => {
              setZoom(1.0);
              setScrollOffsetMs(0);
              if (mode === 'uart') setIsLive(true);
            }}
            title="Reset Zoom"
          >
            Reset
          </button>
          {mode === 'uart' && (
            <button
              type="button"
              className="analyzer-btn"
              onClick={() => {
                bytesRef.current = [];
                setPacketStats({ total: 0, rx: 0, tx: 0 });
                startTimeRef.current = Date.now();
              }}
              title="Clear capture buffer"
            >
              Clear
            </button>
          )}
          {onClose && (
            <button
              type="button"
              className="analyzer-close-btn"
              onClick={onClose}
              title="Close Signal Analyzer"
              aria-label="Close Signal Analyzer"
            >
              <CyberIcon name="close" size={14} />
            </button>
          )}
        </div>
      </div>

      <div className="signal-analyzer-canvas-wrap">
        <canvas
          ref={canvasRef}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={() => {
            handleMouseUp();
            setHoverInfo('');
          }}
          title={
            mode === 'pulse' || mode === 'logic'
              ? interactionMode === 'select'
                ? 'Drag to select T1..T2 range for crop/extract (switch to Pan to scroll)'
                : 'Drag horizontally to pan signal timeline (Shift+Click to place T2)'
              : 'Drag horizontally to pan signal timeline'
          }
          style={{
            cursor:
              (mode === 'pulse' || mode === 'logic') && interactionMode === 'select'
                ? 'crosshair'
                : 'grab',
          }}
        />
      </div>
    </div>
  );
}
