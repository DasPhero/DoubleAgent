import { describe, expect, it } from 'vitest';
import { dockablePaneForToolTab } from './App';

// F-08: dragging a monolithic tool tab (e.g. Notes) onto a session pane must
// produce a real docked pane, not a raw rootNode that renders as a broken
// terminal. Regression guard for notes/network-map conversion and refusal of
// tools that have no docked renderer.
describe('dockablePaneForToolTab (F-08)', () => {
  it('converts a Notes tab into a notes pane carrying the host context', () => {
    const node = dockablePaneForToolTab('notes', { seq: 7, notesHostId: 'host-42' });
    expect(node).not.toBeNull();
    expect(node).not.toBe('unsupported');
    if (node && node !== 'unsupported' && node.type === 'pane') {
      expect(node.paneType).toBe('notes');
      expect(node.notesHostId).toBe('host-42');
      expect(node.hostId).toBe('host-42');
      expect(node.id).toBe('pane-notes-7');
    } else {
      throw new Error('expected a notes pane node');
    }
  });

  it('converts a Notes tab even without a host (general notes)', () => {
    const node = dockablePaneForToolTab('notes', { seq: 1 });
    if (node && node !== 'unsupported' && node.type === 'pane') {
      expect(node.paneType).toBe('notes');
      expect(node.notesHostId).toBeUndefined();
    } else {
      throw new Error('expected a notes pane node');
    }
  });

  it('converts a Network Map tab into a network-map pane', () => {
    const node = dockablePaneForToolTab('network-map', { seq: 3 });
    if (node && node !== 'unsupported' && node.type === 'pane') {
      expect(node.paneType).toBe('network-map');
      expect(node.id).toBe('pane-netmap-3');
    } else {
      throw new Error('expected a network-map pane node');
    }
  });

  it('refuses tool tabs that have no docked renderer', () => {
    for (const t of ['settings', 'winrm', 'route-health', 'api-tester', 'hex-runner', 'sftp', 'editor']) {
      expect(dockablePaneForToolTab(t, { seq: 1 })).toBe('unsupported');
    }
  });

  it('returns null for terminal tabs so their own rootNode is docked', () => {
    expect(dockablePaneForToolTab('terminal', { seq: 1 })).toBeNull();
    expect(dockablePaneForToolTab(undefined, { seq: 1 })).toBeNull();
  });
});
