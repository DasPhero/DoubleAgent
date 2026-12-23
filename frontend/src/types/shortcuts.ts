export type ShortcutCategory = 'navigation' | 'terminal' | 'sessions' | 'tools';

export type ShortcutActionId =
  | 'command_palette'
  | 'global_settings'
  | 'toggle_sidebar'
  | 'new_tab'
  | 'close_pane'
  | 'split_horizontal'
  | 'split_vertical'
  | 'cycle_tabs_prev'
  | 'cycle_tabs_next'
  | 'cycle_panes_prev'
  | 'cycle_panes_next'
  | 'find_in_terminal'
  | 'font_zoom_in'
  | 'font_zoom_out'
  | 'font_zoom_reset'
  | 'quick_connect'
  | 'open_default_dir'
  | 'open_current_dir'
  | 'open_root_shell'
  | 'disconnect_active'
  | 'inject_password'
  | 'inject_totp'
  | 'insert_target_ip'
  | 'insert_target_domain'
  | 'insert_target_range'
  | 'open_keychain'
  | 'open_tunnels'
  | 'open_snippets'
  | 'open_totp'
  | 'open_proxy_profiles'
  | 'open_sftp'
  | 'quick_capture_evidence'
  | 'lock_vault'
  | 'toggle_broadcast';

export interface ShortcutDefinition {
  actionId: ShortcutActionId;
  label: string;
  description: string;
  category: ShortcutCategory;
  defaultKey: string;
  leaderKey?: string; // Leader chord suffix (e.g. 'c' or 'x')
}

export interface CustomShortcutItem {
  id: string;
  action: string;
  keyCombo: string;
  snippetId?: string;
  snippetName?: string;
}

export const SYSTEM_SHORTCUTS: ShortcutDefinition[] = [
  // Navigation & Tabs
  {
    actionId: 'command_palette',
    label: 'Command Palette & Quick Connect',
    description: 'Open fuzzy finder for hosts, snippets, tunnels, and actions',
    category: 'navigation',
    defaultKey: 'Ctrl+K',
    leaderKey: 'k',
  },
  {
    actionId: 'global_settings',
    label: 'Global Settings',
    description: 'Open settings dialog for appearance, security, and shortcuts',
    category: 'navigation',
    defaultKey: 'Ctrl+,',
    leaderKey: ',',
  },
  {
    actionId: 'toggle_sidebar',
    label: 'Toggle Sidebar',
    description: 'Collapse or expand the left hosts & tools navigation sidebar',
    category: 'navigation',
    defaultKey: 'Ctrl+B',
    leaderKey: 'b',
  },
  {
    actionId: 'new_tab',
    label: 'New Session Tab',
    description: 'Create a new terminal tab',
    category: 'navigation',
    defaultKey: 'Alt+N',
    leaderKey: 'c',
  },
  {
    actionId: 'close_pane',
    label: 'Close Active Pane / Tab',
    description: 'Close the focused split pane or session tab',
    category: 'navigation',
    defaultKey: 'Alt+W',
    leaderKey: 'x',
  },
  {
    actionId: 'split_horizontal',
    label: 'Split Pane Horizontally',
    description: 'Split the current pane horizontally (top and bottom)',
    category: 'navigation',
    defaultKey: 'Alt+H',
    leaderKey: '"',
  },
  {
    actionId: 'split_vertical',
    label: 'Split Pane Vertically',
    description: 'Split the current pane vertically (left and right)',
    category: 'navigation',
    defaultKey: 'Alt+V',
    leaderKey: '%',
  },
  {
    actionId: 'cycle_tabs_prev',
    label: 'Previous Tab',
    description: 'Switch focus to the previous session tab',
    category: 'navigation',
    defaultKey: 'Alt+ArrowLeft',
    leaderKey: 'p',
  },
  {
    actionId: 'cycle_tabs_next',
    label: 'Next Tab',
    description: 'Switch focus to the next session tab',
    category: 'navigation',
    defaultKey: 'Alt+ArrowRight',
    leaderKey: 'n',
  },
  {
    actionId: 'cycle_panes_prev',
    label: 'Previous Split Pane',
    description: 'Switch focus to previous pane within active split layout',
    category: 'navigation',
    defaultKey: 'Alt+ArrowUp',
    leaderKey: 'Up',
  },
  {
    actionId: 'cycle_panes_next',
    label: 'Next Split Pane',
    description: 'Switch focus to next pane within active split layout',
    category: 'navigation',
    defaultKey: 'Alt+ArrowDown',
    leaderKey: 'Down',
  },

  // Terminal & Fonts
  {
    actionId: 'find_in_terminal',
    label: 'Find in Terminal',
    description: 'Open in-terminal search bar with regex and match highlight',
    category: 'terminal',
    defaultKey: 'Ctrl+F',
    leaderKey: 'f',
  },
  {
    actionId: 'font_zoom_in',
    label: 'Zoom In Font Size',
    description: 'Increase terminal font size for the active pane',
    category: 'terminal',
    defaultKey: 'Ctrl+=',
    leaderKey: '+',
  },
  {
    actionId: 'font_zoom_out',
    label: 'Zoom Out Font Size',
    description: 'Decrease terminal font size for the active pane',
    category: 'terminal',
    defaultKey: 'Ctrl+-',
    leaderKey: '-',
  },
  {
    actionId: 'font_zoom_reset',
    label: 'Reset Font Size',
    description: 'Reset active pane terminal font size to global default',
    category: 'terminal',
    defaultKey: 'Ctrl+0',
    leaderKey: '0',
  },
  {
    actionId: 'toggle_broadcast',
    label: 'Toggle Broadcast Input Mode',
    description: 'Broadcast keystrokes simultaneously to multiple terminal split panes or tabs',
    category: 'terminal',
    defaultKey: 'Alt+B',
    leaderKey: 'B',
  },

  // Sessions & CWD
  {
    actionId: 'quick_connect',
    label: 'Focus Quick Connect Bar',
    description: 'Focus the quick connect host address input field',
    category: 'sessions',
    defaultKey: 'Alt+Q',
    leaderKey: 'q',
  },
  {
    actionId: 'open_default_dir',
    label: 'New Terminal in Default Dir',
    description: 'Spawn new terminal positioned in host default directory',
    category: 'sessions',
    defaultKey: 'Alt+D',
    leaderKey: 'd',
  },
  {
    actionId: 'open_current_dir',
    label: 'New Terminal in Current Dir',
    description: 'Spawn new terminal positioned in active session CWD (OSC 7)',
    category: 'sessions',
    defaultKey: 'Alt+C',
    leaderKey: 'w',
  },
  {
    actionId: 'open_root_shell',
    label: 'New Elevated Root Shell',
    description: 'Spawn new elevated root terminal session in active CWD',
    category: 'sessions',
    defaultKey: 'Alt+R',
    leaderKey: 'r',
  },
  {
    actionId: 'disconnect_active',
    label: 'Disconnect Active Session',
    description: 'Terminate connection for the focused terminal session',
    category: 'sessions',
    defaultKey: 'Ctrl+Shift+D',
    leaderKey: 'd',
  },
  {
    actionId: 'inject_password',
    label: 'Inject Saved Password',
    description: 'Securely inject stored host password into active terminal',
    category: 'sessions',
    defaultKey: 'Ctrl+Shift+I',
    leaderKey: 'i',
  },
  {
    actionId: 'inject_totp',
    label: 'Inject 2FA / TOTP Code',
    description: 'Auto-fill current TOTP code into active terminal prompt',
    category: 'sessions',
    defaultKey: 'Ctrl+Shift+O',
    leaderKey: 'o',
  },
  {
    actionId: 'insert_target_ip',
    label: 'Insert Active Target IP',
    description: 'Insert active engagement target IP into the focused terminal',
    category: 'sessions',
    defaultKey: 'Alt+I',
    leaderKey: 'I',
  },
  {
    actionId: 'insert_target_domain',
    label: 'Insert Active Target Domain',
    description: 'Insert active engagement domain name into the focused terminal',
    category: 'sessions',
    defaultKey: 'Alt+G',
    leaderKey: 'G',
  },
  {
    actionId: 'insert_target_range',
    label: 'Insert Active Scope Range',
    description: 'Insert active engagement IP range / CIDR into the focused terminal',
    category: 'sessions',
    defaultKey: 'Alt+Shift+R',
    leaderKey: 'R',
  },

  // Tools & Modals
  {
    actionId: 'open_snippets',
    label: 'Command Snippets Manager',
    description: 'Open snippets library with template variable injection',
    category: 'tools',
    defaultKey: 'Alt+S',
    leaderKey: 's',
  },
  {
    actionId: 'open_totp',
    label: 'TOTP Authenticator Generator',
    description: 'Open TOTP 2FA authenticator with 30s countdown wheel',
    category: 'tools',
    defaultKey: 'Alt+O',
    leaderKey: 'O',
  },
  {
    actionId: 'open_tunnels',
    label: 'Port Forwarding & Tunnels',
    description: 'Open port forwarding manager (-L, -R, -D)',
    category: 'tools',
    defaultKey: 'Alt+T',
    leaderKey: 't',
  },
  {
    actionId: 'open_proxy_profiles',
    label: 'Proxy Profiles & ProxyJump',
    description: 'Open proxy profiles and jump chains manager',
    category: 'tools',
    defaultKey: 'Alt+P',
    leaderKey: 'j',
  },
  {
    actionId: 'open_sftp',
    label: 'SFTP File Browser',
    description: 'Open two-column SFTP browser for active host',
    category: 'tools',
    defaultKey: 'Alt+F',
    leaderKey: 'e',
  },
  {
    actionId: 'open_keychain',
    label: 'SSH Keychain',
    description: 'Open SSH keypairs and credentials manager',
    category: 'tools',
    defaultKey: 'Alt+K',
    leaderKey: 'a',
  },
  {
    actionId: 'quick_capture_evidence',
    label: 'Quick Capture Evidence',
    description: 'Open quick evidence capture modal for screenshots, commands, code output, or prose notes',
    category: 'tools',
    defaultKey: 'Ctrl+Shift+E',
    leaderKey: 'E',
  },
  {
    actionId: 'lock_vault',
    label: 'Lock Vault Immediately',
    description: 'Securely lock encrypted vault and clear credentials from memory',
    category: 'tools',
    defaultKey: 'Ctrl+Shift+L',
    leaderKey: 'l',
  },
];

/**
 * Normalizes a KeyboardEvent into a standard shortcut string representation.
 * Example: 'Ctrl+K', 'Ctrl+Shift+P', 'Alt+ArrowRight'.
 * Returns empty string if only modifier keys were pressed.
 */
export function normalizeKeyboardShortcut(e: KeyboardEvent): string {
  // Never hijack AltGr (Ctrl+Alt on Windows/Linux EU layouts used for @, {, [, ], }, \, |, ~).
  if (typeof e.getModifierState === 'function' && e.getModifierState('AltGraph')) {
    return '';
  }

  const isModifierOnly =
    e.key === 'Control' ||
    e.key === 'Shift' ||
    e.key === 'Alt' ||
    e.key === 'Meta' ||
    e.key === 'AltGraph';
  if (isModifierOnly) return '';

  const parts: string[] = [];
  if (e.ctrlKey) parts.push('Ctrl');
  if (e.metaKey && !e.ctrlKey) parts.push('Meta');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');

  let keyPart = e.key;
  // On some OS/keyboard layouts, holding Alt produces a Dead key or composed non-ASCII character
  // (e.g. 'î' or 'ı' for Alt+I). Fall back to physical e.code for letters/digits when Alt is held.
  if (
    e.altKey &&
    e.code &&
    (keyPart === 'Dead' || keyPart === 'Unidentified' || (keyPart.length === 1 && keyPart.charCodeAt(0) > 127))
  ) {
    if (/^Key[A-Z]$/.test(e.code)) {
      keyPart = e.code.slice(3);
    } else if (/^Digit[0-9]$/.test(e.code)) {
      keyPart = e.code.slice(5);
    }
  }

  if (keyPart === ' ') {
    keyPart = 'Space';
  } else if (keyPart === 'Escape') {
    keyPart = 'Esc';
  } else if (keyPart.length === 1) {
    keyPart = keyPart.toUpperCase();
  }

  // Handle aliases like '=' for '+'
  if (keyPart === '+') keyPart = '=';

  parts.push(keyPart);
  return parts.join('+');
}

/**
 * Normalizes a shortcut string for consistent comparison.
 */
export function canonicalizeShortcutString(combo: string): string {
  if (!combo) return '';
  const parts = combo
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean);

  let hasCtrl = false;
  let hasMeta = false;
  let hasAlt = false;
  let hasShift = false;
  let mainKey = '';

  for (const p of parts) {
    const low = p.toLowerCase();
    if (low === 'ctrl' || low === 'control') hasCtrl = true;
    else if (low === 'meta' || low === 'cmd' || low === 'command') hasMeta = true;
    else if (low === 'alt' || low === 'option') hasAlt = true;
    else if (low === 'shift') hasShift = true;
    else {
      let k = p;
      if (k === ' ' || k.toLowerCase() === 'space') k = 'Space';
      else if (k.toLowerCase() === 'esc' || k.toLowerCase() === 'escape') k = 'Esc';
      else if (k === '+' || k === '=') k = '=';
      else if (k.length === 1) k = k.toUpperCase();
      mainKey = k;
    }
  }

  const result: string[] = [];
  if (hasCtrl) result.push('Ctrl');
  if (hasMeta) result.push('Meta');
  if (hasAlt) result.push('Alt');
  if (hasShift) result.push('Shift');
  if (mainKey) result.push(mainKey);
  return result.join('+');
}

/**
 * Checks whether a KeyboardEvent matches a given shortcut string representation.
 */
export function matchesShortcut(e: KeyboardEvent, targetCombo: string): boolean {
  if (!targetCombo) return false;
  const eventCombo = normalizeKeyboardShortcut(e);
  if (!eventCombo) return false;

  const c1 = canonicalizeShortcutString(eventCombo);
  const c2 = canonicalizeShortcutString(targetCombo);
  return c1 === c2;
}

/**
 * Detects if a candidate shortcut combination conflicts with an existing action.
 */
export function findShortcutConflict(
  keybindings: Record<string, string>,
  currentActionId: string,
  candidateCombo: string
): ShortcutDefinition | null {
  const normCandidate = canonicalizeShortcutString(candidateCombo);
  if (!normCandidate) return null;

  for (const def of SYSTEM_SHORTCUTS) {
    if (def.actionId === currentActionId) continue;
    const activeKey = keybindings[def.actionId] || def.defaultKey;
    if (canonicalizeShortcutString(activeKey) === normCandidate) {
      return def;
    }
  }
  return null;
}

/**
 * Checks whether a KeyboardEvent matches any active DoubleAgent application shortcut
 * (leader key, Activity Bar Ctrl+1..6, system shortcuts, or user custom shortcuts)
 * so xterm.js does not swallow it or forward escape sequences into the PTY.
 */
export function matchesAnyAppShortcut(
  e: KeyboardEvent,
  opts: {
    keybindings?: Record<string, string>;
    customShortcuts?: CustomShortcutItem[];
    leaderKeyEnabled?: boolean;
    leaderKey?: string;
  }
): boolean {
  if (typeof e.getModifierState === 'function' && e.getModifierState('AltGraph')) {
    return false;
  }

  if (opts.leaderKeyEnabled) {
    const leaderKey = opts.leaderKey || 'Ctrl+B';
    if (matchesShortcut(e, leaderKey)) {
      return true;
    }
  }

  // Activity Bar panel switching (Ctrl+1..Ctrl+6)
  if (e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey && e.key >= '1' && e.key <= '6') {
    return true;
  }

  const bindings = opts.keybindings || {};
  for (const def of SYSTEM_SHORTCUTS) {
    const activeKey = bindings[def.actionId] || def.defaultKey;
    if (matchesShortcut(e, activeKey)) {
      return true;
    }
  }

  for (const sc of opts.customShortcuts || []) {
    if (matchesShortcut(e, sc.keyCombo)) {
      return true;
    }
  }

  return false;
}

