import { describe, expect, it } from 'vitest';
import { matchesAnyAppShortcut, matchesShortcut, normalizeKeyboardShortcut } from './shortcuts';

function makeKeyEvent(init: KeyboardEventInit & { altGraph?: boolean }): KeyboardEvent {
  const ev = new KeyboardEvent('keydown', init);
  if (init.altGraph) {
    Object.defineProperty(ev, 'getModifierState', {
      value: (key: string) => key === 'AltGraph',
    });
  }
  return ev;
}

describe('shortcuts matching & terminal safety (F-18)', () => {
  it('matches Alt+I and Alt dead-key/composed fallback via e.code', () => {
    expect(matchesShortcut(makeKeyEvent({ key: 'i', code: 'KeyI', altKey: true }), 'Alt+I')).toBe(true);
    expect(matchesShortcut(makeKeyEvent({ key: 'Dead', code: 'KeyI', altKey: true }), 'Alt+I')).toBe(true);
    expect(matchesShortcut(makeKeyEvent({ key: 'î', code: 'KeyI', altKey: true }), 'Alt+I')).toBe(true);
  });

  it('never hijacks AltGraph characters on European keyboards (e.g. @ { [ ] } \\ |)', () => {
    const altGrQ = makeKeyEvent({ key: '@', code: 'KeyQ', ctrlKey: true, altKey: true, altGraph: true });
    expect(normalizeKeyboardShortcut(altGrQ)).toBe('');
    expect(matchesAnyAppShortcut(altGrQ, {})).toBe(false);
  });

  it('detects system shortcuts, Ctrl+1..6, and custom shortcuts for xterm interception', () => {
    expect(matchesAnyAppShortcut(makeKeyEvent({ key: 'i', code: 'KeyI', altKey: true }), {})).toBe(true);
    expect(matchesAnyAppShortcut(makeKeyEvent({ key: '2', code: 'Digit2', ctrlKey: true }), {})).toBe(true);
    expect(
      matchesAnyAppShortcut(makeKeyEvent({ key: 'y', code: 'KeyY', altKey: true }), {
        customShortcuts: [{ id: 'c1', action: 'Run Enum', keyCombo: 'Alt+Y' }],
      })
    ).toBe(true);
    // Normal shell Ctrl+C / Ctrl+D / plain letters must pass through to xterm.js untouched
    expect(matchesAnyAppShortcut(makeKeyEvent({ key: 'c', code: 'KeyC', ctrlKey: true }), {})).toBe(false);
    expect(matchesAnyAppShortcut(makeKeyEvent({ key: 'd', code: 'KeyD', ctrlKey: true }), {})).toBe(false);
    expect(matchesAnyAppShortcut(makeKeyEvent({ key: 'i', code: 'KeyI' }), {})).toBe(false);
  });
});
