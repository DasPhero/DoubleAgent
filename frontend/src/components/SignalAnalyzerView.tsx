import React, { useEffect, useRef, useState, useCallback } from 'react';
import { CyberIcon } from './CyberIcon';
import type { SignalCapture } from '../types/cyberdeck';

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

export interface SignalAnalyzerProps {
  sessionId?: string;
  mode?: 'uart' | 'pulse';
  port?: string;
  baudRate?: number;
  dtr?: boolean;
  rts?: boolean;
  rxDataFeed?: string;
  txDataFeed?: string;
  pulseCapture?: SignalCapture | null;
  compareCapture?: SignalCapture | null;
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
  txDataFeed,
  pulseCapture,
  compareCapture,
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

  const [packetCount, setPacketCount] = useState<number>(0);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const dragStartXRef = useRef<number>(0);
  const dragStartOffsetRef = useRef<number>(0);

  // Reset pan when a new pulse capture is selected
  useEffect(() => {
    if (mode === 'pulse') {
      setScrollOffsetMs(0);
      setZoom(1.0);
    }
  }, [mode, pulseCapture?.id]);

  // Ingest incoming RX data feed (UART mode)
  useEffect(() => {
    if (mode !== 'uart' || !rxDataFeed) return;
    const now = Date.now() - startTimeRef.current;
    const newBytes: DecodedByte[] = [];
    const bitPeriodMs = (1000 / (baudRate || 115200)) * 10;
    for (let i = 0; i < rxDataFeed.length; i++) {
      newBytes.push({
        byte: rxDataFeed.charCodeAt(i),
        timeMs: now + i * bitPeriodMs,
        channel: 'rx',
      });
    }
    bytesRef.current = [...bytesRef.current, ...newBytes].slice(-MAX_PACKETS);
    setPacketCount(bytesRef.current.length);
  }, [mode, rxDataFeed, baudRate]);

  // Ingest incoming TX data feed (UART mode)
  useEffect(() => {
    if (mode !== 'uart' || !txDataFeed) return;
    const now = Date.now() - startTimeRef.current;
    const newBytes: DecodedByte[] = [];
    const bitPeriodMs = (1000 / (baudRate || 115200)) * 10;
    for (let i = 0; i < txDataFeed.length; i++) {
      newBytes.push({
        byte: txDataFeed.charCodeAt(i),
        timeMs: now + i * bitPeriodMs,
        channel: 'tx',
      });
    }
    bytesRef.current = [...bytesRef.current, ...newBytes].slice(-MAX_PACKETS);
    setPacketCount(bytesRef.current.length);
  }, [mode, txDataFeed, baudRate]);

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

      const totalUs = Math.max(calcDurationUs(primaryTimings), calcDurationUs(secondaryTimings), 10000);
      const totalMs = totalUs / 1000;
      const visibleDurationMs = Math.max(0.5, totalMs / zoom);
      const startMs = Math.max(0, Math.min(scrollOffsetMs, Math.max(0, totalMs - visibleDurationMs * 0.2)));
      const endMs = startMs + visibleDurationMs;
      const pxPerMs = plotWidth / visibleDurationMs;

      // Grid & microsecond/millisecond ticks
      const rawStep = visibleDurationMs / 6;
      const tickIntervalMs = Math.max(0.1, Math.pow(10, Math.floor(Math.log10(Math.max(rawStep, 0.01)))));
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
    },
    [pulseCapture, compareCapture, zoom, scrollOffsetMs]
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
  }, [mode, drawPulseWaveform, baudRate, dtr, rts, enabledChannels, zoom, scrollOffsetMs, isLive]);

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
        canvasRef.current.height =
          mode === 'pulse'
            ? Math.max(180, Math.min(260, containerRef.current.clientHeight - 40))
            : Math.max(260, containerRef.current.clientHeight - 40);
        renderCanvas();
      }
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [renderCanvas, mode]);

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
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
      const rect = canvas.getBoundingClientRect();
      const relX = e.clientX - rect.left - LABEL_WIDTH;
      const totalUs = Math.max(
        pulseCapture.rawTimingsUs.reduce((s, v) => s + Math.abs(v), 0),
        10000
      );
      const visibleMs = Math.max(0.5, totalUs / 1000 / zoom);
      if (relX >= 0) {
        const cursorUs = (scrollOffsetMs + (relX / plotWidth) * visibleMs) * 1000;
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
    if (mode === 'pulse') {
      const totalUs = Math.max(
        (pulseCapture?.rawTimingsUs ?? []).reduce((s, v) => s + Math.abs(v), 0),
        10000
      );
      const visibleMs = Math.max(0.5, totalUs / 1000 / zoom);
      const pxPerMs = plotWidth / visibleMs;
      setScrollOffsetMs(Math.max(0, dragStartOffsetRef.current - deltaX / pxPerMs));
      return;
    }

    const pxPerMs = (plotWidth / 200) * zoom;
    const deltaMs = deltaX / pxPerMs;
    setScrollOffsetMs(Math.max(0, dragStartOffsetRef.current - deltaMs));
  };

  const handleMouseUp = () => {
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
            <CyberIcon name="wave" size={14} />{' '}
            {mode === 'pulse' ? 'PULSE TIMING ANALYZER' : 'LOGIC ANALYZER'}
          </span>
          {mode === 'pulse' ? (
            <>
              <span className="analyzer-port-info">
                {pulseCapture
                  ? `${pulseCapture.protocol || 'RAW'} · ${pulseCount} pulses · ${pulseCapture.durationMs ?? 0} ms`
                  : 'NO SIGNAL LOADED'}
              </span>
              {hoverInfo && <span className="analyzer-stats">{hoverInfo}</span>}
            </>
          ) : (
            <>
              <span className="analyzer-port-info">
                {port} @ {baudRate} baud ({bitPeriodMicroSec} us/bit)
              </span>
              <span className="analyzer-stats">Captured: {packetCount} pkts</span>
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
                setPacketCount(0);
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
          title="Drag horizontally to pan signal timeline"
        />
      </div>
    </div>
  );
}
