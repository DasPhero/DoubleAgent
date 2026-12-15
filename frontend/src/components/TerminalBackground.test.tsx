import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TerminalBackground, TerminalBgTreatment } from './TerminalBackground';

describe('TerminalBackground HUD Animations', () => {
  const animatedTreatments: TerminalBgTreatment[] = [
    'minimal',
    'grid',
    'pulse',
    'watermark',
    'matrix',
    'radar',
    'mesh',
    'horizon',
    'circuit',
    'topo',
    'hex',
  ];

  it('renders null when treatment is none', () => {
    const { container } = render(
      <TerminalBackground treatment="none" animate={true} colorTheme="teal" />
    );
    expect(container.firstChild).toBeNull();
  });

  it.each(animatedTreatments)('renders %s treatment cleanly and respects animate toggle', (treatment) => {
    const { container, rerender } = render(
      <TerminalBackground treatment={treatment} animate={true} colorTheme="teal" />
    );
    const root = container.querySelector(`.terminal-bg-art.tbg-${treatment}`);
    expect(root).toBeTruthy();
    expect(root?.classList.contains('tbg-noanim')).toBe(false);

    rerender(<TerminalBackground treatment={treatment} animate={false} colorTheme="aperture" />);
    const pausedRoot = container.querySelector(`.terminal-bg-art.tbg-${treatment}.tbg-noanim`);
    expect(pausedRoot).toBeTruthy();
  });

  it('renders dedicated SVG/canvas structures for the 6 new HUD animations', () => {
    const { container: radarC } = render(<TerminalBackground treatment="radar" animate={true} colorTheme="teal" />);
    expect(radarC.querySelector('.tbg-radar-sweep')).toBeTruthy();
    expect(radarC.querySelectorAll('.tbg-radar-blip').length).toBeGreaterThan(0);

    const { container: horizonC } = render(<TerminalBackground treatment="horizon" animate={true} colorTheme="teal" />);
    expect(horizonC.querySelectorAll('.tbg-horizon-row').length).toBeGreaterThan(0);

    const { container: circuitC } = render(<TerminalBackground treatment="circuit" animate={true} colorTheme="aperture" />);
    expect(circuitC.querySelectorAll('.tbg-circuit-pulse').length).toBeGreaterThan(0);
    expect(circuitC.querySelectorAll('.tbg-circuit-node').length).toBeGreaterThan(0);

    const { container: topoC } = render(<TerminalBackground treatment="topo" animate={true} colorTheme="blueprint" />);
    expect(topoC.querySelectorAll('.tbg-topo-group').length).toBe(3);

    const { container: meshC } = render(<TerminalBackground treatment="mesh" animate={true} colorTheme="teal" />);
    expect(meshC.querySelector('canvas.tbg-canvas')).toBeTruthy();

    const { container: hexC } = render(<TerminalBackground treatment="hex" animate={true} colorTheme="teal" />);
    expect(hexC.querySelector('canvas.tbg-canvas')).toBeTruthy();
  });
});
