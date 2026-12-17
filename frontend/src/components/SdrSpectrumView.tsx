import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CyberIcon } from './CyberIcon';
import type {
  SdrDecodedPacket,
  SdrExtractRequest,
  SdrSpectrumConfig,
  SdrSpectrumFrame,
  SdrStatus,
  SdrSweepConfig,
  SdrSweepResult,
  SdrToolStatus,
  SignalCapture,
} from '../types/cyberdeck';

interface SdrWailsApi {
  DetectSdrTools?: () => Promise<SdrToolStatus>;
  GetSdrStatus?: () => Promise<SdrStatus>;
  StartSdrSpectrum?: (cfg: SdrSpectrumConfig) => Promise<void>;
  StopSdrSpectrum?: () => Promise<void>;
  ExtractSdrChannelOOK?: (req: SdrExtractRequest) => Promise<SignalCapture>;
  RunSdrSweep?: (cfg: SdrSweepConfig) => Promise<SdrSweepResult>;
  StartSdrRtl433?: (freqMHz: number) => Promise<void>;
  StartSdrRtl433WithSource?: (freqMHz: number, source: string, tcpAddr: string) => Promise<void>;
  StopSdrRtl433?: () => Promise<void>;
  ListSdrDecodedPackets?: () => Promise<SdrDecodedPacket[]>;
}

interface WailsRuntimeEvents {
  EventsOn?: (eventName: string, callback: (...data: unknown[]) => void) => () => void;
}

function getSdrApi(): SdrWailsApi | undefined {
  const win = window as unknown as { go?: { main?: { App?: SdrWailsApi } } };
  return win.go?.main?.App;
}

function getWailsRuntime(): WailsRuntimeEvents | undefined {
  const win = window as unknown as { runtime?: WailsRuntimeEvents };
  return win.runtime;
}

export interface SdrSpectrumViewProps {
  onExtractedCapture: (capture: SignalCapture) => void;
}

const ISM_PRESETS = [
  { label: '315.00 MHz', mhz: 315.0, sweepStart: 312.0, sweepStop: 318.0 },
  { label: '433.92 MHz', mhz: 433.92, sweepStart: 430.0, sweepStop: 440.0 },
  { label: '868.35 MHz', mhz: 868.35, sweepStart: 865.0, sweepStop: 872.0 },
  { label: '868.95 MHz (wM-Bus)', mhz: 868.95, sweepStart: 868.0, sweepStop: 870.0 },
  { label: '915.00 MHz', mhz: 915.0, sweepStart: 912.0, sweepStop: 918.0 },
];

const WATERFALL_ROWS = 56;

export function SdrSpectrumView({ onExtractedCapture }: SdrSpectrumViewProps): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const waterfallRef = useRef<number[][]>([]);
  const latestFrameRef = useRef<SdrSpectrumFrame | null>(null);

  const [tools, setTools] = useState<SdrToolStatus | null>(null);
  const [status, setStatus] = useState<SdrStatus>({
    spectrumRunning: false,
    rtl433Running: false,
    activeConfig: {
      centerFreqMHz: 433.92,
      sampleRateHz: 2048000,
      gainDb: 0,
      fftSize: 512,
      source: 'rtl_sdr',
    },
  });

  const [centerFreqMHz, setCenterFreqMHz] = useState<number>(433.92);
  const [targetFreqMHz, setTargetFreqMHz] = useState<number>(434.0);
  const [sweepStartMHz, setSweepStartMHz] = useState<number>(430.0);
  const [sweepStopMHz, setSweepStopMHz] = useState<number>(440.0);
  const [sweepResult, setSweepResult] = useState<SdrSweepResult | null>(null);
  const [sweeping, setSweeping] = useState<boolean>(false);
  const [sampleRateHz, setSampleRateHz] = useState<number>(2048000);
  const [source, setSource] = useState<'rtl_sdr' | 'rtl_tcp' | 'sim'>('sim');
  const [tcpAddr, setTcpAddr] = useState<string>('127.0.0.1:1234');
  const [peakInfo, setPeakInfo] = useState<{ peakFreq: number; peakDb: number; noiseDb: number } | null>(null);
  const [packets, setPackets] = useState<SdrDecodedPacket[]>([]);
  const [message, setMessage] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const [extracting, setExtracting] = useState<boolean>(false);

  useEffect(() => {
    if (!message || message.kind !== 'success') return;
    const timer = window.setTimeout(() => setMessage(null), 4500);
    return () => window.clearTimeout(timer);
  }, [message]);

  useEffect(() => {
    const api = getSdrApi();
    if (!api) return;
    void Promise.all([
      api.DetectSdrTools ? api.DetectSdrTools() : Promise.resolve(null),
      api.GetSdrStatus ? api.GetSdrStatus() : Promise.resolve(null),
      api.ListSdrDecodedPackets ? api.ListSdrDecodedPackets() : Promise.resolve([]),
    ]).then(([t, st, pkts]) => {
      if (t) {
        setTools(t);
        if (t.rtlSdrFound) setSource('rtl_sdr');
      }
      if (st) {
        setStatus(st);
        if (st.activeConfig?.centerFreqMHz) {
          setCenterFreqMHz(st.activeConfig.centerFreqMHz);
        }
      }
      if (pkts) setPackets(pkts);
    });
  }, []);

  const drawSpectrumAndWaterfall = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const specH = Math.floor(h * 0.54);
    const wfTop = specH + 16;
    const wfH = Math.max(20, h - wfTop);

    const cs = typeof window !== 'undefined' && window.getComputedStyle ? window.getComputedStyle(canvas) : null;
    const accentBright = cs?.getPropertyValue('--accent-bright').trim() || '#00f0ff';
    const accentText = cs?.getPropertyValue('--accent-text').trim() || '#5eead4';

    ctx.fillStyle = '#050811';
    ctx.fillRect(0, 0, w, h);

    // Spectrum grid lines
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 1;
    for (let i = 1; i <= 4; i++) {
      const y = Math.floor((specH / 5) * i);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    const frame = latestFrameRef.current;
    const activeCenter = frame?.centerFreqMHz || centerFreqMHz;
    const activeRate = frame?.sampleRateHz || sampleRateHz;
    const spanMHz = activeRate / 1_000_000;
    const startFreq = activeCenter - spanMHz / 2;

    // Draw frequency scale between spectrum and waterfall
    ctx.fillStyle = '#0b1224';
    ctx.fillRect(0, specH, w, 16);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '10px Consolas, monospace';
    for (let i = 0; i <= 4; i++) {
      const x = Math.floor((w / 4) * i);
      const f = startFreq + (spanMHz / 4) * i;
      ctx.fillText(`${f.toFixed(2)}`, Math.min(w - 46, Math.max(4, x - 16)), specH + 12);
    }

    if (frame && frame.binsDb.length > 0) {
      const bins = frame.binsDb;
      const minDb = -95;
      const maxDb = -5;

      // Spectrum PSD line + subtle fill
      ctx.beginPath();
      for (let i = 0; i < bins.length; i++) {
        const x = (i / (bins.length - 1)) * w;
        const norm = Math.max(0, Math.min(1, (bins[i] - minDb) / (maxDb - minDb)));
        const y = specH - norm * (specH - 12) - 4;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = accentBright;
      ctx.lineWidth = 1.6;
      ctx.stroke();

      ctx.lineTo(w, specH);
      ctx.lineTo(0, specH);
      ctx.closePath();
      ctx.save();
      ctx.fillStyle = accentBright;
      ctx.globalAlpha = 0.14;
      ctx.fill();
      ctx.restore();

      // Waterfall history rows
      const rows = waterfallRef.current;
      const rowH = Math.max(1, wfH / WATERFALL_ROWS);
      for (let r = 0; r < rows.length; r++) {
        const rowBins = rows[r];
        const y = wfTop + r * rowH;
        const step = Math.max(1, Math.floor(rowBins.length / Math.min(w, 256)));
        const cellW = (w * step) / rowBins.length + 0.5;
        for (let i = 0; i < rowBins.length; i += step) {
          const norm = Math.max(0, Math.min(1, (rowBins[i] - minDb) / (maxDb - minDb)));
          if (norm < 0.18) continue;
          const x = (i / rowBins.length) * w;
          if (norm > 0.72) {
            ctx.fillStyle = '#f59e0b';
            ctx.globalAlpha = 0.9;
          } else {
            ctx.fillStyle = accentBright;
            ctx.globalAlpha = norm * 0.85;
          }
          ctx.fillRect(x, y, cellW, rowH + 0.5);
        }
      }
      ctx.globalAlpha = 1;
    } else {
      ctx.fillStyle = '#64748b';
      ctx.font = '11px Consolas, monospace';
      ctx.fillText('START SPECTRUM (RTL-SDR / RTL_TCP / SIM) — CLICK ANY PEAK TO EXTRACT OOK PULSES', 14, specH / 2);
    }

    // Target frequency extraction reticle line
    const targetNorm = (targetFreqMHz - startFreq) / spanMHz;
    if (targetNorm >= 0 && targetNorm <= 1) {
      const tx = targetNorm * w;
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(tx, 0);
      ctx.lineTo(tx, h);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = accentText;
      ctx.font = 'bold 10px Consolas, monospace';
      ctx.fillText(`TGT ${targetFreqMHz.toFixed(4)} MHz`, Math.min(w - 118, tx + 6), 13);
    }
  }, [centerFreqMHz, sampleRateHz, targetFreqMHz]);

  useEffect(() => {
    const rt = getWailsRuntime();
    if (!rt?.EventsOn) return;
    const offSpec = rt.EventsOn('cyberdeck:sdr-spectrum', (payload: unknown) => {
      if (!payload || typeof payload !== 'object') return;
      const frame = payload as SdrSpectrumFrame;
      latestFrameRef.current = frame;
      waterfallRef.current = [frame.binsDb, ...waterfallRef.current].slice(0, WATERFALL_ROWS);
      setPeakInfo({ peakFreq: frame.peakFreqMHz, peakDb: frame.peakDb, noiseDb: frame.noiseFloorDb });
      drawSpectrumAndWaterfall();
    });
    const offPkt = rt.EventsOn('cyberdeck:sdr-packet', (payload: unknown) => {
      if (!payload || typeof payload !== 'object') return;
      const pkt = payload as SdrDecodedPacket;
      setPackets((prev) => [pkt, ...prev.filter((p) => p.id !== pkt.id)].slice(0, 60));
    });
    const offStatus = rt.EventsOn('cyberdeck:sdr-status', (payload: unknown) => {
      if (!payload || typeof payload === 'object') {
        setStatus(payload as SdrStatus);
      }
    });
    return () => {
      offSpec?.();
      offPkt?.();
      offStatus?.();
    };
  }, [drawSpectrumAndWaterfall]);

  useEffect(() => {
    drawSpectrumAndWaterfall();
  }, [drawSpectrumAndWaterfall]);

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const normX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const activeCenter = latestFrameRef.current?.centerFreqMHz || centerFreqMHz;
    const activeRate = latestFrameRef.current?.sampleRateHz || sampleRateHz;
    const spanMHz = activeRate / 1_000_000;
    const clickedFreq = activeCenter - spanMHz / 2 + normX * spanMHz;
    setTargetFreqMHz(Math.round(clickedFreq * 10000) / 10000);
  };

  const handleToggleSpectrum = async () => {
    const api = getSdrApi();
    if (!api) return;
    setMessage(null);
    try {
      if (status.spectrumRunning) {
        await api.StopSdrSpectrum?.();
        setStatus((prev) => ({ ...prev, spectrumRunning: false }));
      } else {
        waterfallRef.current = [];
        await api.StartSdrSpectrum?.({
          centerFreqMHz,
          sampleRateHz,
          gainDb: 0,
          fftSize: 512,
          source,
          tcpAddr,
        });
        setStatus((prev) => ({ ...prev, spectrumRunning: true }));
      }
    } catch (err: unknown) {
      setMessage({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleExtractChannel = async () => {
    const api = getSdrApi();
    if (!api?.ExtractSdrChannelOOK) return;
    setExtracting(true);
    setMessage(null);
    try {
      const cap = await api.ExtractSdrChannelOOK({
        centerFreqMHz,
        targetFreqMHz,
        sampleRateHz,
        bandwidthHz: 35000,
        durationMs: 80,
        source,
        tcpAddr,
      });
      setMessage({
        kind: 'success',
        text: `Extracted ${cap.pulseCount ?? 0} OOK pulses at ${targetFreqMHz.toFixed(4)} MHz.`,
      });
      onExtractedCapture(cap);
    } catch (err: unknown) {
      setMessage({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setExtracting(false);
    }
  };

  const handleRunSweep = async () => {
    const api = getSdrApi();
    if (!api?.RunSdrSweep) return;
    setSweeping(true);
    setMessage(null);
    try {
      const res = await api.RunSdrSweep({
        startFreqMHz: sweepStartMHz,
        stopFreqMHz: sweepStopMHz,
        stepMHz: 1.6,
        sampleRateHz,
        source,
        tcpAddr: source === 'rtl_tcp' ? tcpAddr : undefined,
      });
      setSweepResult(res);
      if (res.topPeaks && res.topPeaks.length > 0) {
        setCenterFreqMHz(Math.round(res.topPeaks[0].freqMHz * 100) / 100);
        setTargetFreqMHz(res.topPeaks[0].freqMHz);
      }
      setMessage({ kind: 'success', text: res.summary });
    } catch (err: unknown) {
      setMessage({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setSweeping(false);
    }
  };

  const handleToggleRtl433 = async () => {
    const api = getSdrApi();
    if (!api) return;
    setMessage(null);
    try {
      if (status.rtl433Running) {
        await api.StopSdrRtl433?.();
        setStatus((prev) => ({ ...prev, rtl433Running: false }));
      } else {
        if (api.StartSdrRtl433WithSource) {
          await api.StartSdrRtl433WithSource(centerFreqMHz, source, tcpAddr);
        } else {
          await api.StartSdrRtl433?.(centerFreqMHz);
        }
        setStatus((prev) => ({ ...prev, rtl433Running: true, rtl433FreqMHz: centerFreqMHz }));
        if (source === 'sim') {
          setMessage({
            kind: 'success',
            text: `Started simulated rtl_433 auto-decoder on ${centerFreqMHz.toFixed(2)} MHz.`,
          });
        }
      }
    } catch (err: unknown) {
      setMessage({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  return (
    <div className="cyberdeck-sdr-wrap" role="region" aria-label="RTL-SDR Spectrum and Frequency Extractor">
      {/* Tuning & Source Toolbar */}
      <div className="cyberdeck-sdr-toolbar">
        <div className="cyberdeck-sdr-presets">
          {ISM_PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              className={`cyber-pill-btn ${Math.abs(centerFreqMHz - p.mhz) < 0.05 ? 'active' : ''}`}
              onClick={() => {
                setCenterFreqMHz(p.mhz);
                setTargetFreqMHz(Math.round((p.mhz + 0.08) * 10000) / 10000);
                setSweepStartMHz(p.sweepStart);
                setSweepStopMHz(p.sweepStop);
              }}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="cyberdeck-sdr-inputs">
          <label className="cyberdeck-labeled-field">
            <span>Center MHz</span>
            <input
              type="number"
              step="0.01"
              min="24"
              max="1700"
              className="cyber-hud-input sdr-freq-input"
              aria-label="Center Frequency MHz"
              value={centerFreqMHz}
              onChange={(e) => setCenterFreqMHz(Number(e.target.value))}
            />
          </label>
          <select
            className="cyber-hud-select"
            aria-label="SDR Sample Rate"
            value={sampleRateHz}
            onChange={(e) => setSampleRateHz(Number(e.target.value))}
          >
            <option value={1024000}>1.024 MSPS</option>
            <option value={2048000}>2.048 MSPS</option>
          </select>
          <select
            className="cyber-hud-select"
            aria-label="SDR Source"
            value={source}
            onChange={(e) => setSource(e.target.value as 'rtl_sdr' | 'rtl_tcp' | 'sim')}
          >
            <option value="rtl_sdr">RTL-SDR (USB)</option>
            <option value="rtl_tcp">rtl_tcp (Network)</option>
            <option value="sim">SIM (Offline RF)</option>
          </select>
          {source === 'rtl_tcp' && (
            <input
              type="text"
              className="cyber-hud-input"
              aria-label="rtl_tcp Address"
              value={tcpAddr}
              onChange={(e) => setTcpAddr(e.target.value)}
              placeholder="127.0.0.1:1234"
            />
          )}
          <button
            type="button"
            className={`cyber-hud-btn btn-sm ${status.spectrumRunning ? 'btn-danger' : 'btn-primary'}`}
            onClick={() => void handleToggleSpectrum()}
          >
            <CyberIcon name={status.spectrumRunning ? 'stop' : 'play'} size={12} />
            {status.spectrumRunning ? 'STOP SPECTRUM' : 'START SPECTRUM'}
          </button>
          <button
            type="button"
            className={`cyber-hud-btn btn-sm ${status.rtl433Running ? 'btn-danger' : ''}`}
            onClick={() => void handleToggleRtl433()}
            title="Launch rtl_433 JSON auto-decoder"
          >
            <CyberIcon name="radar" size={12} />
            {status.rtl433Running ? 'STOP RTL_433' : 'RTL_433 DECODE'}
          </button>
        </div>

        <div className="cyberdeck-sdr-inputs">
          <label className="cyberdeck-labeled-field">
            <span>Sweep Start</span>
            <input
              type="number"
              step="0.5"
              min="24"
              max="1700"
              className="cyber-hud-input sdr-freq-input"
              aria-label="Sweep Start MHz"
              value={sweepStartMHz}
              onChange={(e) => setSweepStartMHz(Number(e.target.value))}
            />
          </label>
          <label className="cyberdeck-labeled-field">
            <span>Stop MHz</span>
            <input
              type="number"
              step="0.5"
              min="24"
              max="1700"
              className="cyber-hud-input sdr-freq-input"
              aria-label="Sweep Stop MHz"
              value={sweepStopMHz}
              onChange={(e) => setSweepStopMHz(Number(e.target.value))}
            />
          </label>
          <button
            type="button"
            className="cyber-hud-btn btn-sm"
            disabled={sweeping}
            onClick={() => void handleRunSweep()}
            title="Step RTL-SDR across Start..Stop MHz to discover unknown carrier frequencies"
          >
            <CyberIcon name="search" size={12} />
            {sweeping ? 'SWEEPING...' : 'RUN RANGE SWEEP'}
          </button>
        </div>
      </div>

      {sweepResult && sweepResult.topPeaks.length > 0 && (
        <div className="cyberdeck-sweep-peaks">
          <span className="cyberdeck-labeled-field">TOP CARRIERS:</span>
          {sweepResult.topPeaks.map((pk, idx) => (
            <button
              key={`${pk.freqMHz}-${idx}`}
              type="button"
              className="cyber-pill-btn"
              onClick={() => {
                setCenterFreqMHz(Math.round(pk.freqMHz * 100) / 100);
                setTargetFreqMHz(pk.freqMHz);
              }}
            >
              {pk.freqMHz.toFixed(3)} MHz ({pk.peakDb} dB · SNR {pk.snrDb})
            </button>
          ))}
        </div>
      )}

      {message && (
        <div className={`cyberdeck-subview-toast cyber-banner ${message.kind === 'error' ? 'cyber-banner-error' : 'cyber-banner-success'}`}>
          <span>{message.text}</span>
          <button
            type="button"
            className="cyber-hud-btn btn-sm"
            onClick={() => setMessage(null)}
            aria-label="Dismiss message"
          >
            <CyberIcon name="close" size={11} />
          </button>
        </div>
      )}

      {/* Spectrum PSD + Waterfall Canvas */}
      <div className="cyberdeck-sdr-canvas-box">
        <canvas
          ref={canvasRef}
          width={680}
          height={230}
          onClick={handleCanvasClick}
          title="Click anywhere on the spectrum or waterfall to target a frequency for OOK extraction"
        />
      </div>

      {/* Targeted Frequency Extraction Bar */}
      <div className="cyberdeck-sdr-extract-bar">
        <div className="cyberdeck-sdr-telemetry">
          <span className="cyberdeck-kv-badge">
            TARGET: <strong>{targetFreqMHz.toFixed(4)} MHz</strong>
          </span>
          {peakInfo && (
            <>
              <span className="cyberdeck-kv-badge">
                PEAK: {peakInfo.peakFreq.toFixed(4)} MHz ({peakInfo.peakDb} dB)
              </span>
              <span className="cyberdeck-kv-badge">NOISE: {peakInfo.noiseDb} dB</span>
            </>
          )}
        </div>
        <div className="cyberdeck-sdr-extract-actions">
          {peakInfo && (
            <button
              type="button"
              className="cyber-hud-btn btn-sm"
              onClick={() => setTargetFreqMHz(peakInfo.peakFreq)}
            >
              LOCK PEAK
            </button>
          )}
          <button
            type="button"
            className="cyber-btn cyber-btn-sm cyber-btn-primary"
            disabled={extracting}
            onClick={() => void handleExtractChannel()}
          >
            <CyberIcon name="target" size={12} />
            {extracting ? 'EXTRACTING...' : 'EXTRACT OOK PULSES'}
          </button>
        </div>
      </div>

      {/* rtl_433 Decoded Stream & Tool Status */}
      <div className="cyberdeck-sdr-packets">
        <div className="cyberdeck-subcard-title">
          <CyberIcon name="wave" size={12} /> RTL_433 AUTO-DECODED PACKETS ({packets.length})
        </div>
        {tools && !tools.rtlSdrFound && !tools.rtl433Found && (
          <div className="cyberdeck-muted-note">{tools.setupHint}</div>
        )}
        {packets.length === 0 ? (
          <div className="cyberdeck-muted-note">
            No decoded packets yet. Click RTL_433 DECODE to auto-identify 433/868 MHz sensors, or click a peak above to extract raw OOK pulses.
          </div>
        ) : (
          <div className="cyberdeck-recent-list">
            {packets.slice(0, 8).map((pkt) => (
              <div key={pkt.id} className="cyberdeck-sdr-packet-row">
                <span className="pkt-model">{pkt.model}</span>
                <span className="pkt-freq">{pkt.frequencyMHz} MHz</span>
                <span className="pkt-summary">{pkt.summary}</span>
                {pkt.capture && (
                  <button
                    type="button"
                    className="cyber-hud-btn btn-sm"
                    onClick={() => onExtractedCapture(pkt.capture as SignalCapture)}
                  >
                    LOAD
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
