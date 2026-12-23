import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NetworkMapView, isTunnelMatchingHost } from './NetworkMapView';
import { computeExpandedZoneBounds, findDropTargetZoneId } from './TopologyExport';
import type { ForwardRule, ForwardTunnelStatus } from '../types/forward';
import type { TopologyHostItem, TopologySnapshot } from '../types/networkMap';

class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

describe('NetworkMapView Operational Topology Modeling (F-37)', () => {
  const originalRO = globalThis.ResizeObserver;
  let saveZoneMock: ReturnType<typeof vi.fn>;
  let saveLayoutMock: ReturnType<typeof vi.fn>;
  let savePortMock: ReturnType<typeof vi.fn>;
  let saveHostMock: ReturnType<typeof vi.fn>;
  let saveEdgeMock: ReturnType<typeof vi.fn>;
  let exportMermaidMock: ReturnType<typeof vi.fn>;

  const sampleHosts: TopologyHostItem[] = [
    {
      id: 'h-pivot',
      label: 'web01-dmz',
      address: '10.10.10.15',
      effectivePort: 22,
      effectiveUser: 'www',
      role: 'pivot',
      os: 'linux',
      secondaryIps: ['172.16.20.2'],
      zoneId: 'z-dmz',
      compromiseStatus: 'foothold',
      engagementId: 'eng-1',
    },
    {
      id: 'h-dc',
      label: 'DC01',
      address: '172.16.20.10',
      effectivePort: 0,
      effectiveUser: 'root',
      fqdn: 'DC01.corp.local',
      domain: 'corp.local',
      role: 'dc',
      os: 'windows',
      zoneId: 'z-ad',
      compromiseStatus: 'discovered',
      assetOnly: true,
      engagementId: 'eng-1',
    },
  ];

  const sampleSnapshot: TopologySnapshot = {
    engagementId: 'eng-1',
    zones: [
      { id: 'z-dmz', engagementId: 'eng-1', name: 'DMZ Edge', kind: 'dmz', cidr: '10.10.10.0/24', x: 320, y: 40, width: 340, height: 280 },
      { id: 'z-ad', engagementId: 'eng-1', name: 'AD Internal', kind: 'ad_domain', cidr: '172.16.20.0/24', domain: 'corp.local', x: 760, y: 40, width: 340, height: 280 },
    ],
    edges: [
      { id: 'e-1', engagementId: 'eng-1', sourceId: 'h-pivot', targetId: 'z-ad', kind: 'pivot', label: 'ligolo0' },
    ],
    layout: { id: 'layout-eng-1', engagementId: 'eng-1', positions: {} },
    portFindings: [
      { id: 'pf-1', hostId: 'h-dc', port: 88, protocol: 'tcp', service: 'kerberos', state: 'open', source: 'nmap' },
      { id: 'pf-2', hostId: 'h-dc', port: 389, protocol: 'tcp', service: 'ldap', state: 'open', source: 'nmap' },
    ],
    routes: [],
  };

  beforeEach(() => {
    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
    saveZoneMock = vi.fn(async (z) => ({ ...z, id: 'z-new' }));
    saveLayoutMock = vi.fn(async () => {});
    savePortMock = vi.fn(async (pf) => ({ ...pf, id: 'pf-new' }));
    saveHostMock = vi.fn(async (h) => h);
    saveEdgeMock = vi.fn(async (e) => ({ ...e, id: 'e-new' }));
    exportMermaidMock = vi.fn(async () => 'flowchart LR\n  CLIENT --> H_h_pivot');

    (window as unknown as { go?: unknown }).go = {
      main: {
        App: {
          GetTopologySnapshot: vi.fn(async () => sampleSnapshot),
          SaveTopologyZone: saveZoneMock,
          SaveTopologyHost: saveHostMock,
          SaveTopologyEdge: saveEdgeMock,
          SavePortFinding: savePortMock,
          SaveTopologyLayout: saveLayoutMock,
          ExportTopologyMermaid: exportMermaidMock,
        },
      },
    };
  });

  afterEach(() => {
    globalThis.ResizeObserver = originalRO;
    window.localStorage.removeItem('da-topo-nav-mode');
    delete (window as unknown as { go?: unknown }).go;
  });

  it('defaults to TOUCHPAD navigation mode, toggles to MOUSE, and persists in localStorage (F-37)', async () => {
    render(
      <NetworkMapView
        hosts={sampleHosts}
        groups={[]}
        activeEngagementId="eng-1"
        activeEngagementName="ACME AD"
      />
    );

    const navBtn = await screen.findByRole('button', { name: 'Toggle Touchpad or Mouse Navigation' });
    expect(navBtn.textContent).toContain('TOUCHPAD');

    fireEvent.click(navBtn);
    expect(navBtn.textContent).toContain('MOUSE');
    expect(window.localStorage.getItem('da-topo-nav-mode')).toBe('mouse');
  });

  it('renders zones, asset-only DC without :22, inspector tabs, zone creation, manual port add, and Mermaid evidence export', async () => {
    const onSaveToEvidence = vi.fn(async () => {});

    render(
      <NetworkMapView
        hosts={sampleHosts}
        groups={[]}
        activeEngagementId="eng-1"
        activeEngagementName="ACME AD"
        onSaveToEvidence={onSaveToEvidence}
      />
    );

    expect(await screen.findByText('DMZ Edge')).toBeTruthy();
    expect(screen.getByText('AD Internal')).toBeTruthy();
    expect(screen.getByText('DC01.corp.local')).toBeTruthy();
    expect(screen.getByText('88/kerberos')).toBeTruthy();
    expect(screen.queryByText(/root@172\.16\.20\.10:22/)).toBeNull();

    // Open Host Inspector for DC01 and add a manual port
    fireEvent.click(screen.getByTestId('host-node-h-dc'));
    fireEvent.click(await screen.findByRole('tab', { name: /PORTS/i }));
    fireEvent.change(screen.getByLabelText('New Port Number'), { target: { value: '445' } });
    fireEvent.change(screen.getByLabelText('New Port Service'), { target: { value: 'smb' } });
    fireEvent.click(screen.getByRole('button', { name: /Add Port/i }));
    await waitFor(() =>
      expect(savePortMock).toHaveBeenCalledWith(expect.objectContaining({ hostId: 'h-dc', port: 445, protocol: 'tcp', service: 'smb' }))
    );

    // Trace shortest reachability path from Client -> Pivot -> Zone -> DC01
    fireEvent.click(screen.getByRole('tab', { name: /PATHS/i }));
    fireEvent.click(screen.getByRole('button', { name: /Trace Path/i }));
    await waitFor(() => {
      const chain = screen.getByRole('complementary').querySelector('.topo-path-chain');
      expect(chain?.textContent).toContain('DoubleAgent Client');
      expect(chain?.textContent).toContain('web01-dmz');
      expect(chain?.textContent).toContain('DC01');
    });

    // Create a new Zone from toolbar
    fireEvent.click(screen.getByRole('button', { name: /^ZONE$/i }));
    fireEvent.change(screen.getByPlaceholderText(/Name \(e\.g\. DMZ/i), { target: { value: 'Cloud VPC' } });
    fireEvent.click(screen.getByRole('button', { name: /Create Zone/i }));
    await waitFor(() => expect(saveZoneMock).toHaveBeenCalledWith(expect.objectContaining({ name: 'Cloud VPC' })));

    // Export Mermaid directly to Evidence Vault
    fireEvent.click(screen.getByRole('button', { name: /EXPORT/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Save to Evidence Vault/i }));
    await waitFor(() => expect(exportMermaidMock).toHaveBeenCalledWith('eng-1'));
    await waitFor(() => expect(onSaveToEvidence).toHaveBeenCalledTimes(1));
  });

  it('supports multi-role hosts, spelled-out OS labels, and simplified Reachable-via / Can-reach connection UX (F-37)', async () => {
    render(
      <NetworkMapView
        hosts={sampleHosts}
        groups={[]}
        activeEngagementId="eng-1"
        activeEngagementName="ACME AD"
      />
    );

    expect(await screen.findByText('Windows')).toBeTruthy();
    expect(screen.getByText('Linux')).toBeTruthy();
    expect(screen.queryByText('WIN')).toBeNull();
    expect(screen.queryByText('LNX')).toBeNull();

    // Open Host Inspector for DC01
    fireEvent.click(screen.getByTestId('host-node-h-dc'));
    const inspector = await screen.findByRole('complementary');

    // Spelled-out OS dropdown options
    const osSelect = within(inspector).getByLabelText('OS');
    expect(within(osSelect).getByRole('option', { name: 'Windows' })).toBeTruthy();
    expect(within(osSelect).getByRole('option', { name: 'Linux' })).toBeTruthy();
    expect(within(osSelect).getByRole('option', { name: 'macOS' })).toBeTruthy();
    expect(within(osSelect).getByRole('option', { name: 'Network Appliance' })).toBeTruthy();
    expect(within(osSelect).getByRole('option', { name: 'Other' })).toBeTruthy();

    // Toggle ADCS / CA in addition to Domain Controller and save
    const rolesGroup = within(inspector).getByRole('group', { name: 'Host Roles' });
    fireEvent.click(within(rolesGroup).getByRole('button', { name: /ADCS \/ CA/i }));
    fireEvent.click(within(inspector).getByRole('button', { name: /Save Host/i }));
    await waitFor(() =>
      expect(saveHostMock).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'h-dc',
          role: 'dc',
          roles: ['dc', 'adcs'],
        })
      )
    );

    // Switch to PATHS tab and verify simplified connection wording & Reachable via ← direction
    fireEvent.click(within(inspector).getByRole('tab', { name: /PATHS/i }));
    expect(within(inspector).queryByText('Reachable Via')).toBeNull();
    expect(within(inspector).getByText('REACHABLE VIA PIVOT')).toBeTruthy();

    fireEvent.change(within(inspector).getByLabelText('Connection Peer Node'), { target: { value: 'h-pivot' } });
    expect(within(inspector).getByText('web01-dmz can reach DC01')).toBeTruthy();

    fireEvent.click(within(inspector).getByRole('button', { name: /Add Link/i }));
    await waitFor(() =>
      expect(saveEdgeMock).toHaveBeenCalledWith(
        expect.objectContaining({
          sourceId: 'h-pivot',
          targetId: 'h-dc',
          kind: 'pivot',
        })
      )
    );
  });

  it('computes drop-target zones and auto-grows bounds cleanly for drag-and-drop host assignment (F-37)', () => {
    const zones = [
      { id: 'z-outer', rect: { x: 100, y: 100, width: 600, height: 500 } },
      { id: 'z-inner', rect: { x: 200, y: 200, width: 260, height: 220 } },
    ];

    // Prefers smallest zone containing center
    expect(findDropTargetZoneId({ x: 220, y: 220, width: 200, height: 120 }, zones)).toBe('z-inner');
    // Assigns to outer zone when center is inside outer only
    expect(findDropTargetZoneId({ x: 460, y: 140, width: 200, height: 120 }, zones)).toBe('z-outer');
    // Stickiness keeps current zone when still overlapping its border slightly
    expect(findDropTargetZoneId({ x: 650, y: 550, width: 256, height: 140 }, zones, 'z-outer')).toBe('z-outer');
    // Detaches cleanly when dragged completely outside all zones
    expect(findDropTargetZoneId({ x: 900, y: 900, width: 256, height: 140 }, zones, 'z-outer')).toBeNull();

    // Tucks dropped host below header and grows zone right + bottom
    const grown = computeExpandedZoneBounds(
      { x: 100, y: 100, width: 320, height: 220 },
      { x: 280, y: 110, width: 256, height: 140 }
    );
    expect(grown.grew).toBe(true);
    expect(grown.hostPos).toEqual({ x: 280, y: 176 });
    expect(grown.zoneRect).toEqual({ x: 100, y: 100, width: 460, height: 240 });

    // No growth when host already fits comfortably inside
    const unchanged = computeExpandedZoneBounds(
      { x: 100, y: 100, width: 480, height: 360 },
      { x: 140, y: 190, width: 256, height: 140 }
    );
    expect(unchanged.grew).toBe(false);
    expect(unchanged.hostPos).toEqual({ x: 140, y: 190 });
  });

  it('keeps zone resize handles always visible for direct edge and corner resizing (F-37)', async () => {
    render(
      <NetworkMapView
        hosts={sampleHosts}
        groups={[]}
        activeEngagementId="eng-1"
        activeEngagementName="ACME AD"
      />
    );

    const zoneEl = await screen.findByTestId('zone-node-z-dmz');
    const handles = zoneEl.querySelectorAll('.topo-zone-resize-handle');
    const lines = zoneEl.querySelectorAll('.topo-zone-resize-line');
    expect(handles.length).toBe(4);
    expect(lines.length).toBe(4);
    expect(saveLayoutMock).not.toHaveBeenCalled();

    // Selecting the zone must NOT elevate it above edges (zIndex 5) or hosts (zIndex 10/20)
    fireEvent.click(zoneEl);
    const zoneWrapper = zoneEl.closest('.react-flow__node-zoneNode') as HTMLElement | null;
    expect(zoneWrapper?.style.zIndex).toBe('1');
  });

  it('matches tunnels strictly by owner hostId/ruleId and never cross-matches loopback 127.0.0.1 (F-37)', async () => {
    const loopbackTunnel: ForwardTunnelStatus = {
      id: 'tun-apollo-8080',
      ruleId: 'rule-apollo',
      sessionId: 'sess-1',
      hostId: 'h-pivot',
      type: 'L',
      bindAddress: '127.0.0.1',
      bindPort: 8080,
      targetHost: '127.0.0.1',
      targetPort: 80,
      status: 'active',
      bytesIn: 0,
      bytesOut: 0,
      activeConns: 0,
    };
    const ruleBackedTunnel: ForwardTunnelStatus = {
      ...loopbackTunnel,
      id: 'tun-rule-only',
      hostId: undefined,
      ruleId: 'rule-apollo',
    };
    const legacyLoopbackTunnel: ForwardTunnelStatus = {
      ...loopbackTunnel,
      id: 'tun-legacy-loopback',
      hostId: undefined,
      ruleId: '',
      targetHost: 'localhost',
    };
    const legacyRealIpTunnel: ForwardTunnelStatus = {
      ...loopbackTunnel,
      id: 'tun-legacy-ip',
      hostId: undefined,
      ruleId: '',
      targetHost: '10.10.10.99',
    };
    const rules: ForwardRule[] = [
      {
        id: 'rule-apollo',
        hostId: 'h-pivot',
        type: 'L',
        bindAddress: '127.0.0.1',
        bindPort: 8080,
        targetHost: '127.0.0.1',
        targetPort: 80,
        autoStart: false,
      },
    ];

    expect(isTunnelMatchingHost(loopbackTunnel, 'h-pivot', '10.10.10.15', rules)).toBe(true);
    expect(isTunnelMatchingHost(loopbackTunnel, 'h-test', '127.0.0.1', rules)).toBe(false);
    expect(isTunnelMatchingHost(ruleBackedTunnel, 'h-pivot', '10.10.10.15', rules)).toBe(true);
    expect(isTunnelMatchingHost(ruleBackedTunnel, 'h-test', '127.0.0.1', rules)).toBe(false);
    expect(isTunnelMatchingHost(legacyLoopbackTunnel, 'h-test', 'localhost', rules)).toBe(false);
    expect(isTunnelMatchingHost(legacyRealIpTunnel, 'h-real', '10.10.10.99', rules)).toBe(true);

    // Component check: loopback tunnel owned by h-pivot must NOT render on a 127.0.0.1 host card
    render(
      <NetworkMapView
        hosts={[
          ...sampleHosts,
          {
            id: 'h-loopback',
            label: 'Test',
            address: '127.0.0.1',
            effectivePort: 22,
            effectiveUser: 'root',
            engagementId: 'eng-1',
          },
        ]}
        groups={[]}
        activeTunnels={[loopbackTunnel]}
        forwardRules={rules}
        activeEngagementId="eng-1"
        activeEngagementName="ACME AD"
      />
    );

    const pivotCard = await screen.findByTestId('host-node-h-pivot');
    const loopbackCard = screen.getByTestId('host-node-h-loopback');
    expect(pivotCard.textContent).toContain('TUNNEL');
    expect(loopbackCard.textContent).not.toContain('TUNNEL');
  });

  it('supports loose handle-to-handle link creation in drag direction, target handle on Client node, and immediate edge persistence (F-37)', async () => {
    render(
      <NetworkMapView
        hosts={sampleHosts}
        groups={[]}
        activeEngagementId="eng-1"
        activeEngagementName="ACME AD"
      />
    );

    const pivotCard = await screen.findByTestId('host-node-h-pivot');
    const dcCard = screen.getByTestId('host-node-h-dc');
    const clientNode = screen.getByTestId('rf__node-client-node');

    // DoubleAgent Client must expose both target and source handles so links targeting it render cleanly
    expect(clientNode.querySelector('.react-flow__handle.target')).toBeTruthy();
    expect(clientNode.querySelector('.react-flow__handle.source')).toBeTruthy();

    // Loose mode accepts same-type handles (source -> source) while preserving drag/click direction
    const pivotSource = pivotCard.querySelector('.react-flow__handle.source') as HTMLElement;
    const dcSource = dcCard.querySelector('.react-flow__handle.source') as HTMLElement;
    expect(pivotSource).toBeTruthy();
    expect(dcSource).toBeTruthy();

    fireEvent.click(pivotSource);
    fireEvent.click(dcSource);

    expect(await screen.findByText(/LINK:\s*web01-dmz\s*→\s*DC01/)).toBeTruthy();

    // Swap flips direction and swaps back cleanly
    const swapBtn = screen.getByRole('button', { name: 'Swap Link Direction' });
    fireEvent.click(swapBtn);
    expect(screen.getByText(/LINK:\s*DC01\s*→\s*web01-dmz/)).toBeTruthy();
    fireEvent.click(swapBtn);
    expect(screen.getByText(/LINK:\s*web01-dmz\s*→\s*DC01/)).toBeTruthy();

    // Confirm link creation persists edge, shows toast, and closes quickbar
    saveEdgeMock.mockResolvedValueOnce({
      id: 'e-drag-1',
      engagementId: 'eng-1',
      sourceId: 'h-pivot',
      targetId: 'h-dc',
      kind: 'pivot',
      source: 'manual',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create Link' }));
    await waitFor(() =>
      expect(saveEdgeMock).toHaveBeenCalledWith(
        expect.objectContaining({
          sourceId: 'h-pivot',
          targetId: 'h-dc',
          kind: 'pivot',
        })
      )
    );
    expect(await screen.findByText('Link created.')).toBeTruthy();
    expect(screen.queryByText(/LINK:\s*web01-dmz/)).toBeNull();

    // Dismiss toast and verify save errors are surfaced instead of reporting success
    const toastClose = screen.getByText('Link created.').parentElement?.querySelector('button');
    if (toastClose) fireEvent.click(toastClose);

    saveEdgeMock.mockRejectedValueOnce(new Error('vault locked'));
    fireEvent.click(pivotSource);
    fireEvent.click(dcSource);
    expect(await screen.findByText(/LINK:\s*web01-dmz\s*→\s*DC01/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Create Link' }));

    expect(await screen.findByText(/Failed to create link: vault locked/)).toBeTruthy();
    expect(screen.queryByText('Link created.')).toBeNull();
  });
});
