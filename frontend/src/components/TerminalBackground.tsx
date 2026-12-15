import React, { useEffect, useMemo, useRef } from 'react';
import { isLightColorTheme } from './TerminalView';

export type TerminalBgTreatment =
  | 'none'
  | 'minimal'
  | 'grid'
  | 'pulse'
  | 'watermark'
  | 'matrix'
  | 'radar'
  | 'mesh'
  | 'horizon'
  | 'circuit'
  | 'topo'
  | 'hex';

interface Props {
  treatment: TerminalBgTreatment;
  animate: boolean;
  colorTheme: string;
}

/**
 * Shared HUD-art layer rendered ONCE behind the whole terminal space (not per pane).
 * Colors come from the active theme's CSS custom properties, so it re-tints automatically.
 * Each xterm pane is translucent (allowTransparency), so this art shows through.
 */
export const TerminalBackground: React.FC<Props> = ({ treatment, animate, colorTheme }) => {
  if (!treatment || treatment === 'none') {
    return null;
  }
  return (
    <div className={`terminal-bg-art tbg-${treatment}${animate ? '' : ' tbg-noanim'}`} aria-hidden="true">
      {treatment === 'minimal' && <div className="tbg-glow" />}
      {treatment === 'grid' && <div className="tbg-glow tbg-grid-layer" />}
      {treatment === 'pulse' && <PulseArt />}
      {treatment === 'watermark' && <WatermarkArt />}
      {treatment === 'matrix' && <MatrixArt colorTheme={colorTheme} animate={animate} />}
      {treatment === 'radar' && <RadarArt />}
      {treatment === 'mesh' && <MeshArt colorTheme={colorTheme} animate={animate} />}
      {treatment === 'horizon' && <HorizonArt />}
      {treatment === 'circuit' && <CircuitArt />}
      {treatment === 'topo' && <TopoArt />}
      {treatment === 'hex' && <HexArt colorTheme={colorTheme} animate={animate} />}
    </div>
  );
};

/* Helper: read theme accent RGB/hex colors from computed styles with clean fallbacks */
function readThemeAccents(el: HTMLElement): { accent: string; accent2: string; isLight: boolean } {
  const cs = getComputedStyle(el);
  const rawAccent = cs.getPropertyValue('--accent-bright').trim() || '#2f9bff';
  const rawAccent2 = cs.getPropertyValue('--accent-text').trim() || '#5eead4';
  return {
    accent: rawAccent,
    accent2: rawAccent2,
    isLight: false,
  };
}

function hexOrCssToRgb(color: string, fallback: [number, number, number]): [number, number, number] {
  const trimmed = color.trim();
  if (trimmed.startsWith('#')) {
    const hex = trimmed.slice(1);
    if (hex.length === 3) {
      return [
        parseInt(hex[0] + hex[0], 16),
        parseInt(hex[1] + hex[1], 16),
        parseInt(hex[2] + hex[2], 16),
      ];
    }
    if (hex.length >= 6) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
        return [r, g, b];
      }
    }
  }
  const rgbMatch = trimmed.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (rgbMatch) {
    return [Number(rgbMatch[1]), Number(rgbMatch[2]), Number(rgbMatch[3])];
  }
  return fallback;
}

/* ---- Pulse: fine soundwave radiating from the center, mirrored top/bottom ---- */
const PULSE_W = 600;
const PULSE_H = 300;
const PulseArt: React.FC = () => {
  const bars = useMemo(() => {
    const n = 104;
    const cy = PULSE_H / 2;
    return Array.from({ length: n }, (_, i) => {
      const x = (i + 0.5) * (PULSE_W / n);
      const pos = i / (n - 1);
      const env = Math.pow(Math.sin(Math.PI * pos), 0.9);
      const h = Math.max(2, env * (0.4 + 0.6 * Math.random()) * 130);
      return { x: +(x - 1).toFixed(1), y: +(cy - h / 2).toFixed(1), h: +h.toFixed(1), delay: +(-i * 0.5).toFixed(2) };
    });
  }, []);
  const rings = useMemo(() => {
    const out: number[] = [];
    for (let r = 44; r <= 272; r += 26) out.push(r);
    return out;
  }, []);
  return (
    <>
      <div className="tbg-glow" />
      <svg className="tbg-eq" viewBox={`0 0 ${PULSE_W} ${PULSE_H}`} preserveAspectRatio="xMidYMid meet">
        {rings.map((r) => (
          <circle key={r} cx={300} cy={PULSE_H / 2} r={r} fill="none" stroke="currentColor" strokeOpacity={0.07} strokeWidth={1} strokeDasharray="1 9" />
        ))}
        {bars.map((b, i) => (
          <rect key={i} className="tbg-bar" x={b.x} y={b.y} width={2} height={b.h} rx={1} fill="currentColor" fillOpacity={0.55} style={{ animationDelay: `${b.delay}s` }} />
        ))}
      </svg>
    </>
  );
};

/* ---- Watermark: targeting reticle with a slowly spinning dotted inner ring ---- */
const WatermarkArt: React.FC = () => (
  <>
    <div className="tbg-glow tbg-reticle-glow" />
    <svg className="tbg-reticle" viewBox="0 0 600 460" preserveAspectRatio="xMidYMid meet">
      <g fill="none" stroke="currentColor" strokeOpacity={0.3} strokeWidth={2} transform="translate(300 230)">
        <circle r={150} />
        <circle r={62} />
        <path d="M0 -190 V-120 M0 120 V190 M-190 0 H-120 M120 0 H190" />
        <path d="M-110 -110 L-78 -78 M110 -110 L78 -78 M-110 110 L-78 78 M110 110 L78 78" />
        <path d="M-16 0 H16 M0 -16 V16" />
      </g>
      <g className="tbg-spin">
        <circle cx={300} cy={230} r={108} fill="none" stroke="currentColor" strokeOpacity={0.36} strokeWidth={2} strokeDasharray="3 15" />
        <circle cx={300} cy={230} r={128} fill="none" stroke="currentColor" strokeOpacity={0.2} strokeWidth={1} strokeDasharray="2 22" />
      </g>
    </svg>
  </>
);

/* ---- Radar Sweep: tactical rotating sweep cone with phase-synced target blips ---- */
const RADAR_BLIPS = [
  { angleDeg: 38, radius: 138, label: 'N-01' },
  { angleDeg: 112, radius: 92, label: 'N-02' },
  { angleDeg: 164, radius: 174, label: 'N-03' },
  { angleDeg: 215, radius: 120, label: 'N-04' },
  { angleDeg: 274, radius: 160, label: 'N-05' },
  { angleDeg: 318, radius: 74, label: 'N-06' },
  { angleDeg: 350, radius: 146, label: 'N-07' },
];
const RADAR_SWEEP_SECS = 18;
const RadarArt: React.FC = () => {
  const ticks = useMemo(() => {
    const out: Array<{ x1: number; y1: number; x2: number; y2: number; major: boolean }> = [];
    for (let deg = 0; deg < 360; deg += 10) {
      const rad = ((deg - 90) * Math.PI) / 180;
      const major = deg % 30 === 0;
      const rIn = major ? 196 : 202;
      const rOut = 210;
      out.push({
        x1: +(300 + Math.cos(rad) * rIn).toFixed(1),
        y1: +(230 + Math.sin(rad) * rIn).toFixed(1),
        x2: +(300 + Math.cos(rad) * rOut).toFixed(1),
        y2: +(230 + Math.sin(rad) * rOut).toFixed(1),
        major,
      });
    }
    return out;
  }, []);

  return (
    <>
      <div className="tbg-glow tbg-reticle-glow" />
      <svg className="tbg-svg" viewBox="0 0 600 460" preserveAspectRatio="xMidYMid meet">
        <defs>
          <linearGradient id="tbg-radar-cone" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="currentColor" stopOpacity="0.28" />
            <stop offset="70%" stopColor="currentColor" stopOpacity="0.06" />
            <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        <g fill="none" stroke="currentColor">
          <circle cx={300} cy={230} r={52} strokeOpacity={0.14} strokeWidth={1} />
          <circle cx={300} cy={230} r={104} strokeOpacity={0.18} strokeWidth={1} strokeDasharray="4 6" />
          <circle cx={300} cy={230} r={156} strokeOpacity={0.16} strokeWidth={1} />
          <circle cx={300} cy={230} r={208} strokeOpacity={0.24} strokeWidth={1.2} />
          <line x1={82} y1={230} x2={518} y2={230} strokeOpacity={0.12} strokeWidth={1} />
          <line x1={300} y1={14} x2={300} y2={446} strokeOpacity={0.12} strokeWidth={1} />
          <line x1={152} y1={82} x2={448} y2={378} strokeOpacity={0.07} strokeWidth={1} strokeDasharray="2 8" />
          <line x1={448} y1={82} x2={152} y2={378} strokeOpacity={0.07} strokeWidth={1} strokeDasharray="2 8" />
          {ticks.map((tk, idx) => (
            <line
              key={idx}
              x1={tk.x1}
              y1={tk.y1}
              x2={tk.x2}
              y2={tk.y2}
              strokeOpacity={tk.major ? 0.34 : 0.16}
              strokeWidth={tk.major ? 1.5 : 1}
            />
          ))}
        </g>

        {/* Rotating sweep arm & trailing gradient sector */}
        <g className="tbg-radar-sweep">
          <path d="M300 230 L300 22 A208 208 0 0 0 138 99 Z" fill="url(#tbg-radar-cone)" />
          <line x1={300} y1={230} x2={300} y2={22} stroke="currentColor" strokeOpacity={0.62} strokeWidth={1.8} />
          <circle cx={300} cy={230} r={3.5} fill="currentColor" fillOpacity={0.65} />
        </g>

        {/* Target blips that illuminate right as the sweep arm passes over their bearing */}
        {RADAR_BLIPS.map((b) => {
          const rad = ((b.angleDeg - 90) * Math.PI) / 180;
          const x = +(300 + Math.cos(rad) * b.radius).toFixed(1);
          const y = +(230 + Math.sin(rad) * b.radius).toFixed(1);
          const delay = +((b.angleDeg / 360) * RADAR_SWEEP_SECS - RADAR_SWEEP_SECS).toFixed(2);
          return (
            <g key={b.label} className="tbg-radar-blip" style={{ animationDelay: `${delay}s` }}>
              <circle cx={x} cy={y} r={8} fill="none" stroke="var(--accent-text)" strokeWidth={1.2} strokeOpacity={0.6} />
              <circle cx={x} cy={y} r={2.8} fill="var(--accent-text)" />
            </g>
          );
        })}
      </svg>
    </>
  );
};

/* ---- Tactical Horizon: perspective wireframe floor + subtle skyline silhouette ---- */
const HorizonArt: React.FC = () => {
  const rays = useMemo(() => {
    const out: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
    const vx = 500;
    const vy = 260;
    for (let i = -9; i <= 9; i++) {
      const bx = vx + i * 115;
      out.push({ x1: vx + i * 18, y1: vy, x2: bx, y2: 560 });
    }
    return out;
  }, []);

  const horizLines = [0, 1, 2, 3, 4, 5, 6, 7];

  return (
    <>
      <div className="tbg-glow tbg-horizon-glow" />
      <svg className="tbg-svg" viewBox="0 0 1000 560" preserveAspectRatio="xMidYMax slice">
        <defs>
          <linearGradient id="tbg-horizon-fade" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="currentColor" stopOpacity="0.06" />
            <stop offset="35%" stopColor="currentColor" stopOpacity="0.32" />
            <stop offset="100%" stopColor="currentColor" stopOpacity="0.45" />
          </linearGradient>
        </defs>

        {/* Faint tactical ridge silhouette above horizon */}
        <path
          d="M0 260 L90 228 L165 244 L255 194 L340 232 L420 212 L500 240 L595 198 L685 236 L775 204 L870 238 L945 218 L1000 260"
          fill="none"
          stroke="currentColor"
          strokeOpacity={0.2}
          strokeWidth={1.2}
        />
        {/* Horizon datum line */}
        <line x1={0} y1={260} x2={1000} y2={260} stroke="var(--accent-text)" strokeOpacity={0.35} strokeWidth={1.3} />

        {/* Converging perspective rays */}
        <g stroke="url(#tbg-horizon-fade)" strokeWidth={1}>
          {rays.map((r, i) => (
            <line key={i} x1={r.x1} y1={r.y1} x2={r.x2} y2={r.y2} />
          ))}
        </g>

        {/* Scrolling horizontal depth lines */}
        <g stroke="currentColor" strokeWidth={1}>
          {horizLines.map((idx) => {
            const frac = idx / horizLines.length;
            const staticY = +(260 + frac * frac * 300).toFixed(1);
            return (
              <line
                key={idx}
                x1={0}
                y1={260}
                x2={1000}
                y2={260}
                className="tbg-horizon-row"
                style={
                  {
                    '--tbg-static-y': `${(staticY - 260).toFixed(1)}px`,
                    animationDelay: `${(-idx * 1.5).toFixed(2)}s`,
                  } as React.CSSProperties
                }
              />
            );
          })}
        </g>
      </svg>
    </>
  );
};

/* ---- Circuit Traces: 45/90-degree PCB buses with gliding dual-accent signal pulses ---- */
const CIRCUIT_PATHS = [
  { d: 'M-20 90 H160 L210 140 H360 L395 105 H540', len: 640, delay: 0, dur: 9.5, alt: false },
  { d: 'M-20 175 H115 L155 215 H285 L325 255 H430', len: 520, delay: -3.2, dur: 11.2, alt: true },
  { d: 'M1020 110 H835 L785 160 H650 L615 125 H490', len: 620, delay: -1.8, dur: 10.4, alt: false },
  { d: 'M1020 220 H890 L850 180 H720 L680 220 H565', len: 540, delay: -5.4, dur: 12.1, alt: true },
  { d: 'M-20 420 H145 L195 370 H355 L405 420 H555', len: 660, delay: -2.5, dur: 10.8, alt: true },
  { d: 'M-20 495 H220 L265 450 H415 L455 490 H640', len: 740, delay: -6.1, dur: 13.0, alt: false },
  { d: 'M1020 390 H860 L810 340 H675 L630 385 H515', len: 590, delay: -4.0, dur: 9.8, alt: false },
  { d: 'M1020 485 H795 L745 435 H600 L560 475 H430', len: 680, delay: -7.5, dur: 11.6, alt: true },
  { d: 'M180 -15 V85 L220 125 V240', len: 290, delay: -1.2, dur: 8.6, alt: false },
  { d: 'M820 575 V455 L775 410 V290', len: 320, delay: -4.8, dur: 9.2, alt: true },
];
const CIRCUIT_NODES = [
  { x: 160, y: 90, alt: false },
  { x: 360, y: 140, alt: false },
  { x: 540, y: 105, alt: false },
  { x: 285, y: 215, alt: true },
  { x: 430, y: 255, alt: true },
  { x: 835, y: 110, alt: false },
  { x: 650, y: 160, alt: false },
  { x: 490, y: 125, alt: false },
  { x: 720, y: 180, alt: true },
  { x: 565, y: 220, alt: true },
  { x: 195, y: 370, alt: true },
  { x: 355, y: 370, alt: true },
  { x: 555, y: 420, alt: true },
  { x: 415, y: 450, alt: false },
  { x: 640, y: 490, alt: false },
  { x: 810, y: 340, alt: false },
  { x: 515, y: 385, alt: false },
  { x: 745, y: 435, alt: true },
  { x: 430, y: 475, alt: true },
  { x: 220, y: 240, alt: false },
  { x: 775, y: 290, alt: true },
];
const CircuitArt: React.FC = () => (
  <>
    <div className="tbg-glow" />
    <svg className="tbg-svg" viewBox="0 0 1000 560" preserveAspectRatio="xMidYMid slice">
      {/* Static base traces */}
      <g fill="none" strokeWidth={1.3}>
        {CIRCUIT_PATHS.map((p, idx) => (
          <path
            key={`base-${idx}`}
            d={p.d}
            stroke={p.alt ? 'var(--accent-text)' : 'currentColor'}
            strokeOpacity={0.14}
          />
        ))}
      </g>

      {/* Animated gliding signal pulses */}
      <g fill="none" strokeWidth={2.2} strokeLinecap="round">
        {CIRCUIT_PATHS.map((p, idx) => (
          <path
            key={`pulse-${idx}`}
            d={p.d}
            className="tbg-circuit-pulse"
            stroke={p.alt ? 'var(--accent-text)' : 'currentColor'}
            strokeOpacity={0.58}
            strokeDasharray={`42 ${p.len}`}
            style={
              {
                '--tbg-dash-total': `${p.len + 42}`,
                animationDuration: `${p.dur}s`,
                animationDelay: `${p.delay}s`,
              } as React.CSSProperties
            }
          />
        ))}
      </g>

      {/* Solder pads / vias */}
      {CIRCUIT_NODES.map((n, idx) => (
        <g key={`node-${idx}`} className="tbg-circuit-node" style={{ animationDelay: `${(-idx * 0.7).toFixed(2)}s` }}>
          <circle
            cx={n.x}
            cy={n.y}
            r={4.2}
            fill="var(--bg-base)"
            stroke={n.alt ? 'var(--accent-text)' : 'currentColor'}
            strokeOpacity={0.42}
            strokeWidth={1.4}
          />
          <circle cx={n.x} cy={n.y} r={1.6} fill={n.alt ? 'var(--accent-text)' : 'currentColor'} fillOpacity={0.6} />
        </g>
      ))}
    </svg>
  </>
);

/* ---- Topographic Contours: calm tactical elevation map with breathing rings ---- */
const TopoArt: React.FC = () => (
  <>
    <div className="tbg-glow" />
    <svg className="tbg-svg" viewBox="0 0 1000 560" preserveAspectRatio="xMidYMid slice">
      {/* Peak A (upper-left) */}
      <g className="tbg-topo-group tbg-topo-a" fill="none" stroke="currentColor">
        {[1, 0.84, 0.69, 0.54, 0.4, 0.27].map((scale, i) => (
          <path
            key={`a-${i}`}
            d="M170 40 C265 25, 365 78, 378 168 C392 258, 305 322, 204 316 C105 310, 32 254, 48 164 C62 88, 98 52, 170 40 Z"
            transform={`translate(${(210 * (1 - scale)).toFixed(1)} ${(178 * (1 - scale)).toFixed(1)}) scale(${scale})`}
            strokeOpacity={0.1 + i * 0.04}
            strokeWidth={i === 5 ? 1.4 : 1}
          />
        ))}
      </g>

      {/* Peak B (lower-right) */}
      <g className="tbg-topo-group tbg-topo-b" fill="none" stroke="currentColor">
        {[1, 0.85, 0.7, 0.56, 0.42, 0.28, 0.16].map((scale, i) => (
          <path
            key={`b-${i}`}
            d="M735 215 C848 195, 955 268, 948 378 C942 478, 845 542, 725 530 C618 518, 536 446, 558 348 C576 268, 646 230, 735 215 Z"
            transform={`translate(${(752 * (1 - scale)).toFixed(1)} ${(372 * (1 - scale)).toFixed(1)}) scale(${scale})`}
            strokeOpacity={0.09 + i * 0.038}
            strokeWidth={i === 6 ? 1.4 : 1}
          />
        ))}
      </g>

      {/* Peak C (upper-right secondary saddle) */}
      <g className="tbg-topo-group tbg-topo-c" fill="none" stroke="var(--accent-text)">
        {[1, 0.78, 0.57, 0.37].map((scale, i) => (
          <path
            key={`c-${i}`}
            d="M790 25 C875 18, 942 62, 932 126 C922 186, 846 218, 766 202 C698 188, 668 134, 686 82 C702 38, 740 30, 790 25 Z"
            transform={`translate(${(804 * (1 - scale)).toFixed(1)} ${(116 * (1 - scale)).toFixed(1)}) scale(${scale})`}
            strokeOpacity={0.09 + i * 0.04}
            strokeWidth={1}
          />
        ))}
      </g>

      {/* Subtle survey crosshairs */}
      <g stroke="currentColor" strokeOpacity={0.22} strokeWidth={1}>
        <path d="M204 178 H216 M210 172 V184" />
        <path d="M746 372 H758 M752 366 V378" />
        <path d="M798 116 H810 M804 110 V122" />
      </g>
    </svg>
  </>
);

/* ---- Network Mesh: drifting vector nodes, proximity links & traveling packet pulses ---- */
const MeshArt: React.FC<{ colorTheme: string; animate: boolean }> = ({ colorTheme, animate }) => {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const parent = cv.parentElement;
    const ctx = cv.getContext('2d');
    if (!ctx || !parent) return;

    const { accent, accent2 } = readThemeAccents(parent);
    const [r1, g1, b1] = hexOrCssToRgb(accent, [47, 155, 255]);
    const [r2, g2, b2] = hexOrCssToRgb(accent2, [94, 234, 212]);
    const isLight = isLightColorTheme(colorTheme);
    const alphaBoost = isLight ? 1.25 : 1;

    let W = 0;
    let H = 0;
    interface MeshNode {
      x: number;
      y: number;
      vx: number;
      vy: number;
      r: number;
    }
    interface MeshPacket {
      from: number;
      to: number;
      t: number;
      speed: number;
    }

    let nodes: MeshNode[] = [];
    let packets: MeshPacket[] = [];
    const NODE_COUNT = 34;
    const LINK_DIST = 175;

    const init = () => {
      W = cv.width = parent.clientWidth || 1;
      H = cv.height = parent.clientHeight || 1;
      nodes = Array.from({ length: NODE_COUNT }, (_, i) => {
        // Deterministic-ish well-distributed initial positions
        const gx = ((i % 7) + 0.2 + Math.random() * 0.6) / 7;
        const gy = (Math.floor(i / 7) + 0.2 + Math.random() * 0.6) / 5;
        return {
          x: gx * W,
          y: gy * H,
          vx: (Math.random() - 0.5) * 0.32,
          vy: (Math.random() - 0.5) * 0.32,
          r: 1.6 + (i % 3) * 0.65,
        };
      });
      packets = [];
    };
    init();

    const drawFrame = (step: boolean) => {
      ctx.clearRect(0, 0, W, H);
      if (step) {
        for (const n of nodes) {
          n.x += n.vx;
          n.y += n.vy;
          if (n.x < -20) n.x = W + 20;
          if (n.x > W + 20) n.x = -20;
          if (n.y < -20) n.y = H + 20;
          if (n.y > H + 20) n.y = -20;
        }
      }

      const edges: Array<[number, number, number]> = [];
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const dx = nodes[i].x - nodes[j].x;
          const dy = nodes[i].y - nodes[j].y;
          const dist = Math.hypot(dx, dy);
          if (dist < LINK_DIST) {
            const strength = 1 - dist / LINK_DIST;
            edges.push([i, j, strength]);
            ctx.beginPath();
            ctx.moveTo(nodes[i].x, nodes[i].y);
            ctx.lineTo(nodes[j].x, nodes[j].y);
            ctx.strokeStyle = `rgba(${r1},${g1},${b1},${(strength * 0.24 * alphaBoost).toFixed(3)})`;
            ctx.lineWidth = 1;
            ctx.stroke();
          }
        }
      }

      // Draw nodes
      for (const n of nodes) {
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${r1},${g1},${b1},${(0.42 * alphaBoost).toFixed(3)})`;
        ctx.fill();
      }

      // Maintain 4 active packet pulses gliding across nearby edges
      if (step && edges.length > 0) {
        while (packets.length < 4) {
          const pick = edges[Math.floor(Math.random() * edges.length)];
          packets.push({
            from: pick[0],
            to: pick[1],
            t: 0,
            speed: 0.009 + Math.random() * 0.008,
          });
        }
        packets = packets.filter((pk) => {
          pk.t += pk.speed;
          if (pk.t >= 1) return false;
          const a = nodes[pk.from];
          const b = nodes[pk.to];
          if (!a || !b || Math.hypot(a.x - b.x, a.y - b.y) > LINK_DIST * 1.15) {
            return false;
          }
          const px = a.x + (b.x - a.x) * pk.t;
          const py = a.y + (b.y - a.y) * pk.t;
          ctx.beginPath();
          ctx.arc(px, py, 5.5, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(${r2},${g2},${b2},${(0.18 * alphaBoost).toFixed(3)})`;
          ctx.fill();
          ctx.beginPath();
          ctx.arc(px, py, 2.2, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(${r2},${g2},${b2},${(0.75 * alphaBoost).toFixed(3)})`;
          ctx.fill();
          return true;
        });
      }
    };

    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let raf = 0;
    let last = 0;
    const frame = (ts: number) => {
      raf = requestAnimationFrame(frame);
      if (ts - last < 42) return; // ~24 fps cap
      last = ts;
      drawFrame(true);
    };

    const ro = new ResizeObserver(() => {
      init();
      drawFrame(false);
    });
    ro.observe(parent);

    if (animate && !reduce) {
      raf = requestAnimationFrame(frame);
    } else {
      drawFrame(false);
    }

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [colorTheme, animate]);

  return (
    <>
      <div className="tbg-glow" />
      <canvas ref={ref} className="tbg-canvas" />
    </>
  );
};

/* ---- Hex Honeycomb Pulse: crisp geometric hex lattice with gentle diagonal & cell pulses ---- */
const HexArt: React.FC<{ colorTheme: string; animate: boolean }> = ({ colorTheme, animate }) => {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const parent = cv.parentElement;
    const ctx = cv.getContext('2d');
    if (!ctx || !parent) return;

    const { accent, accent2 } = readThemeAccents(parent);
    const [r1, g1, b1] = hexOrCssToRgb(accent, [47, 155, 255]);
    const [r2, g2, b2] = hexOrCssToRgb(accent2, [94, 234, 212]);
    const isLight = isLightColorTheme(colorTheme);
    const alphaBoost = isLight ? 1.2 : 1;

    const RADIUS = 28;
    const HEX_H = Math.sqrt(3) * RADIUS;
    const COL_STEP = RADIUS * 1.5;

    interface HexCell {
      cx: number;
      cy: number;
      diag: number;
      glow: number;
      alt: boolean;
    }

    let W = 0;
    let H = 0;
    let cells: HexCell[] = [];

    const buildGrid = () => {
      W = cv.width = parent.clientWidth || 1;
      H = cv.height = parent.clientHeight || 1;
      cells = [];
      const cols = Math.ceil(W / COL_STEP) + 2;
      const rows = Math.ceil(H / HEX_H) + 2;
      for (let c = -1; c < cols; c++) {
        for (let r = -1; r < rows; r++) {
          const cx = c * COL_STEP;
          const cy = r * HEX_H + (c % 2 !== 0 ? HEX_H / 2 : 0);
          cells.push({
            cx,
            cy,
            diag: (cx + cy) / Math.max(1, W + H),
            glow: Math.random() < 0.04 ? Math.random() * 0.4 : 0,
            alt: (c + r) % 5 === 0,
          });
        }
      }
    };
    buildGrid();

    const drawHex = (cx: number, cy: number, rad: number) => {
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const ang = (Math.PI / 3) * k;
        const px = cx + rad * Math.cos(ang);
        const py = cy + rad * Math.sin(ang);
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
    };

    let phase = 0;
    const render = (step: boolean) => {
      ctx.clearRect(0, 0, W, H);
      if (step) {
        phase = (phase + 0.008) % 1;
      }

      for (const cell of cells) {
        if (step) {
          if (cell.glow > 0) {
            cell.glow = Math.max(0, cell.glow - 0.012);
          } else if (Math.random() < 0.0012) {
            cell.glow = 0.75 + Math.random() * 0.25;
          }
        }
        // Soft traveling diagonal wave
        const waveDelta = Math.abs(((cell.diag - phase + 1.5) % 1) - 0.5);
        const wave = Math.max(0, 1 - waveDelta * 9) * 0.35;
        const energy = Math.min(1, cell.glow + wave);

        drawHex(cell.cx, cell.cy, RADIUS - 1.5);
        if (energy > 0.03) {
          const [rr, gg, bb] = cell.alt ? [r2, g2, b2] : [r1, g1, b1];
          ctx.fillStyle = `rgba(${rr},${gg},${bb},${(energy * 0.14 * alphaBoost).toFixed(3)})`;
          ctx.fill();
        }
        ctx.strokeStyle = `rgba(${r1},${g1},${b1},${((0.08 + energy * 0.16) * alphaBoost).toFixed(3)})`;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    };

    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let raf = 0;
    let last = 0;
    const frame = (ts: number) => {
      raf = requestAnimationFrame(frame);
      if (ts - last < 55) return; // ~18 fps cap
      last = ts;
      render(true);
    };

    const ro = new ResizeObserver(() => {
      buildGrid();
      render(false);
    });
    ro.observe(parent);

    if (animate && !reduce) {
      raf = requestAnimationFrame(frame);
    } else {
      render(false);
    }

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [colorTheme, animate]);

  return (
    <>
      <div className="tbg-glow" />
      <canvas ref={ref} className="tbg-canvas" />
    </>
  );
};

/* ---- Matrix: faint, very slow cipher rain on a canvas ---- */
const MatrixArt: React.FC<{ colorTheme: string; animate: boolean }> = ({ colorTheme, animate }) => {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) {
      return;
    }
    const parent = cv.parentElement;
    const ctx = cv.getContext('2d');
    if (!ctx || !parent) {
      return;
    }
    const cs = getComputedStyle(parent);
    const accent = (cs.getPropertyValue('--accent-bright').trim() || '#2f9bff').slice(0, 7);
    const accent2 = (cs.getPropertyValue('--accent-text').trim() || '#5eead4').slice(0, 7);
    const fs = 14;
    const CH = '01=/\\<>[]{}#$%&ABCDEF0123456789abcdef';
    let cols = 0;
    let drops: number[] = [];
    let W = 0;
    let H = 0;
    const size = () => {
      W = cv.width = parent.clientWidth || 1;
      H = cv.height = parent.clientHeight || 1;
      cols = Math.floor(W / fs);
      drops = Array(cols).fill(0).map(() => (Math.random() * -H) / fs);
    };
    size();

    const isLight = isLightColorTheme(colorTheme);
    const fadeFill = isLight ? 'rgba(233, 238, 244, 0.14)' : 'rgba(0,0,0,0.055)';
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let raf = 0;
    let last = 0;
    const frame = (ts: number) => {
      raf = requestAnimationFrame(frame);
      if (ts - last < 200) {
        return;
      }
      last = ts;
      ctx.fillStyle = fadeFill;
      ctx.fillRect(0, 0, W, H);
      ctx.font = `${fs}px monospace`;
      for (let i = 0; i < cols; i++) {
        const ch = CH[Math.floor(Math.random() * CH.length)];
        ctx.fillStyle = Math.random() < 0.04 ? `${accent2}55` : `${accent}2e`;
        ctx.fillText(ch, i * fs, drops[i] * fs);
        if (drops[i] * fs > H && Math.random() > 0.975) {
          drops[i] = 0;
        } else {
          drops[i] += 1;
        }
      }
    };

    const ro = new ResizeObserver(() => size());
    ro.observe(parent);
    if (animate && !reduce) {
      raf = requestAnimationFrame(frame);
    } else {
      // static single frame so it still reads as "decrypting"
      ctx.font = `${fs}px monospace`;
      for (let i = 0; i < cols; i++) {
        for (let j = 0; j < H / fs; j += 2) {
          ctx.fillStyle = `${accent}22`;
          ctx.fillText(CH[Math.floor(Math.random() * CH.length)], i * fs, j * fs);
        }
      }
    }
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [colorTheme, animate]);
  return (
    <>
      <div className="tbg-glow tbg-matrix-glow" />
      <canvas ref={ref} className="tbg-canvas" />
    </>
  );
};
