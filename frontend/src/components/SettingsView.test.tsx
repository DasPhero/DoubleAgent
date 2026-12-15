import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { SettingsView } from './SettingsView';
import { DEFAULT_SETTINGS } from './TerminalView';

describe('SettingsView — Files & Templates Manager', () => {
  afterEach(() => {
    cleanup();
    delete (window as unknown as { go?: unknown }).go;
  });

  it('lists managed external files, initializes/resets defaults, browses paths, reveals in explorer, and opens tools', async () => {
    const listMock = vi.fn(async () => [
      {
        id: 'vault',
        name: 'Encrypted Vault Store',
        kind: 'vault',
        description: 'Encrypted vault container.',
        featureLabel: 'Core Vault & Security',
        filePath: 'C:/Users/Test/doubleagent.vault',
        defaultName: 'doubleagent.vault',
        exists: true,
        itemCount: 3,
        sizeBytes: 4096,
      },
      {
        id: 'report_templates',
        name: 'Report Narrative Templates',
        kind: 'json',
        description: 'Report scaffolds for .docx / .html / .md exports.',
        featureLabel: 'Evidence Vault -> Assessment Report',
        filePath: 'C:/Users/Test/report_templates.json',
        defaultName: 'report_templates.json',
        exists: false,
        itemCount: 0,
        sizeBytes: 0,
      },
    ]);
    const resetMock = vi.fn(async () => ({
      id: 'report_templates',
      name: 'Report Narrative Templates',
      kind: 'json',
      description: 'Report scaffolds.',
      featureLabel: 'Evidence Vault -> Assessment Report',
      filePath: 'C:/Users/Test/report_templates.json',
      defaultName: 'report_templates.json',
      exists: true,
      itemCount: 4,
      sizeBytes: 2048,
    }));
    const selectFileMock = vi.fn(async () => 'D:/Sync/report_templates.json');
    const setPathMock = vi.fn(async (_id: string, p: string) => ({
      id: 'report_templates',
      name: 'Report Narrative Templates',
      kind: 'json',
      description: 'Report scaffolds.',
      featureLabel: 'Evidence Vault -> Assessment Report',
      filePath: p,
      defaultName: 'report_templates.json',
      exists: true,
      itemCount: 4,
      sizeBytes: 2048,
    }));
    const revealMock = vi.fn(async () => {});
    const resetPathMock = vi.fn(async () => ({
      id: 'report_templates',
      name: 'Report Narrative Templates',
      kind: 'json',
      description: 'Report scaffolds.',
      featureLabel: 'Evidence Vault -> Assessment Report',
      filePath: 'C:/Users/Test/templates/report_templates.json',
      defaultName: 'report_templates.json',
      exists: true,
      itemCount: 4,
      sizeBytes: 2048,
    }));
    const openToolMock = vi.fn();

    (window as unknown as { go: unknown }).go = {
      main: {
        App: {
          ListManagedFiles: listMock,
          ResetManagedFileDefaults: resetMock,
          ResetManagedFilePath: resetPathMock,
          SelectFileDialog: selectFileMock,
          SetManagedFilePath: setPathMock,
          RevealPathInExplorer: revealMock,
        },
      },
    };

    render(
      <SettingsView
        activeTab="files"
        onTabChange={vi.fn()}
        globalSettings={DEFAULT_SETTINGS}
        onUpdateSettings={vi.fn()}
        onResetSettings={vi.fn()}
        vaultLocked={false}
        passwordless={true}
        helloPending={false}
        quickUnlockReady={false}
        modalError=""
        onEnableQuickUnlock={vi.fn(async () => {})}
        onChangePassword={vi.fn(async () => {})}
        onResetVault={vi.fn(async () => {})}
        onOpenToolForManagedFile={openToolMock}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Encrypted Vault Store')).toBeInTheDocument();
      expect(screen.getByText('Report Narrative Templates')).toBeInTheDocument();
      expect(screen.getByText('C:/Users/Test/report_templates.json')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Initialize Defaults/i }));
    await waitFor(() => {
      expect(resetMock).toHaveBeenCalledWith('report_templates');
    });

    fireEvent.click(screen.getByRole('button', { name: /Browse File/i }));
    await waitFor(() => {
      expect(selectFileMock).toHaveBeenCalled();
      expect(setPathMock).toHaveBeenCalledWith('report_templates', 'D:/Sync/report_templates.json');
    });

    fireEvent.click(screen.getAllByRole('button', { name: /Reveal in Explorer/i })[1]);
    await waitFor(() => {
      expect(revealMock).toHaveBeenCalledWith('C:/Users/Test/report_templates.json');
    });

    fireEvent.click(screen.getByRole('button', { name: /Reset Path/i }));
    await waitFor(() => {
      expect(resetPathMock).toHaveBeenCalledWith('report_templates');
    });

    fireEvent.click(screen.getByRole('button', { name: /Open Tool/i }));
    expect(openToolMock).toHaveBeenCalledWith('report_templates');
  });

  it('sets and resets all 6 template files at once via Shared Templates Folder controls', async () => {
    const initialFiles = [
      {
        id: 'payload_templates',
        name: 'Payload Templates',
        kind: 'json',
        description: 'Payloads',
        featureLabel: 'Payload Generator',
        filePath: '/home/user/.config/DoubleAgent/templates/payload_templates.json',
        defaultName: 'payload_templates.json',
        exists: true,
        itemCount: 10,
        sizeBytes: 2048,
      },
      {
        id: 'snippet_chains',
        name: 'Snippet Chains',
        kind: 'json',
        description: 'Chains',
        featureLabel: 'Snippet Chains',
        filePath: '/home/user/.config/DoubleAgent/templates/snippet_chains.json',
        defaultName: 'snippet_chains.json',
        exists: true,
        itemCount: 5,
        sizeBytes: 2048,
      },
    ];
    const updatedFiles = initialFiles.map((f) => ({
      ...f,
      filePath: `/home/user/sync/templates/${f.defaultName}`,
    }));

    const listMock = vi.fn(async () => initialFiles);
    const getDirMock = vi.fn(async () => '/home/user/.config/DoubleAgent/templates');
    const selectDirMock = vi.fn(async () => '/home/user/sync/templates');
    const setDirMock = vi.fn(async () => updatedFiles);
    const resetDirMock = vi.fn(async () => initialFiles);

    (window as unknown as { go: unknown }).go = {
      main: {
        App: {
          ListManagedFiles: listMock,
          GetTemplatesDirectory: getDirMock,
          SelectDirectoryDialog: selectDirMock,
          SetTemplatesDirectory: setDirMock,
          ResetTemplatesDirectory: resetDirMock,
        },
      },
    };

    render(
      <SettingsView
        activeTab="files"
        onTabChange={vi.fn()}
        globalSettings={DEFAULT_SETTINGS}
        onUpdateSettings={vi.fn()}
        onResetSettings={vi.fn()}
        vaultLocked={false}
        passwordless={true}
        helloPending={false}
        quickUnlockReady={false}
        modalError=""
        onEnableQuickUnlock={vi.fn(async () => {})}
        onChangePassword={vi.fn(async () => {})}
        onResetVault={vi.fn(async () => {})}
      />
    );

    await waitFor(() => {
      expect(screen.getByDisplayValue('/home/user/.config/DoubleAgent/templates')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Browse Templates Folder/i }));
    await waitFor(() => {
      expect(selectDirMock).toHaveBeenCalled();
      expect(setDirMock).toHaveBeenCalledWith('/home/user/sync/templates');
      expect(screen.getByText('/home/user/sync/templates/snippet_chains.json')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Reset All to Default/i }));
    await waitFor(() => {
      expect(resetDirMock).toHaveBeenCalledTimes(1);
    });
  });

  it('resets all keyboard shortcuts and leader key settings via two-step inline confirmation', () => {
    const updateMock = vi.fn();
    render(
      <SettingsView
        activeTab="shortcuts"
        onTabChange={vi.fn()}
        globalSettings={{
          ...DEFAULT_SETTINGS,
          keybindings: { command_palette: 'Ctrl+Shift+P' },
          leaderKeyEnabled: true,
          leaderKey: 'Ctrl+A',
        }}
        onUpdateSettings={updateMock}
        onResetSettings={vi.fn()}
        vaultLocked={false}
        passwordless={true}
        helloPending={false}
        quickUnlockReady={false}
        modalError=""
        onEnableQuickUnlock={vi.fn(async () => {})}
        onChangePassword={vi.fn(async () => {})}
        onResetVault={vi.fn(async () => {})}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Reset All to Defaults/i }));
    expect(updateMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /Confirm Reset All\?/i }));
    expect(updateMock).toHaveBeenCalledWith({
      keybindings: {},
      customShortcuts: [],
      leaderKeyEnabled: false,
      leaderKey: 'Ctrl+B',
      leaderTimeoutMs: 2000,
    });
    expect(screen.getByText(/All keyboard shortcuts and leader key settings restored to defaults/i)).toBeInTheDocument();
  });

  it('toggles Low-Latency / RDP Mode in Appearance settings and disables terminalBg when enabled', () => {
    const updateMock = vi.fn();
    render(
      <SettingsView
        activeTab="appearance"
        onTabChange={vi.fn()}
        globalSettings={{
          ...DEFAULT_SETTINGS,
          terminalBg: 'grid',
          lowLatencyMode: false,
        }}
        onUpdateSettings={updateMock}
        onResetSettings={vi.fn()}
        vaultLocked={false}
        passwordless={true}
        helloPending={false}
        quickUnlockReady={false}
        modalError=""
        onEnableQuickUnlock={vi.fn(async () => {})}
        onChangePassword={vi.fn(async () => {})}
        onResetVault={vi.fn(async () => {})}
      />
    );

    const select = screen.getByLabelText('Low-Latency RDP Performance Mode');
    fireEvent.change(select, { target: { value: 'on' } });
    expect(updateMock).toHaveBeenCalledWith({ lowLatencyMode: true, terminalBg: 'none' });

    fireEvent.change(select, { target: { value: 'off' } });
    expect(updateMock).toHaveBeenCalledWith({ lowLatencyMode: false });
  });

  it('supports new Dark HUD and Aperture/Blueprint Daylight HUD themes plus light-mode terminal toggle', () => {
    const updateMock = vi.fn();
    const { rerender } = render(
      <SettingsView
        activeTab="appearance"
        onTabChange={vi.fn()}
        globalSettings={{ ...DEFAULT_SETTINGS, colorTheme: 'teal' }}
        onUpdateSettings={updateMock}
        onResetSettings={vi.fn()}
        vaultLocked={false}
        passwordless={true}
        helloPending={false}
        quickUnlockReady={false}
        modalError=""
        onEnableQuickUnlock={vi.fn(async () => {})}
        onChangePassword={vi.fn(async () => {})}
        onResetVault={vi.fn(async () => {})}
      />
    );

    // Select a new dark theme (Spectre) and Portal-inspired light theme (Aperture)
    fireEvent.click(screen.getByRole('button', { name: /Spectre \(Mono\)/i }));
    expect(updateMock).toHaveBeenCalledWith({ colorTheme: 'spectre' });

    fireEvent.click(screen.getByRole('button', { name: /Aperture \(Portal Lab\)/i }));
    expect(updateMock).toHaveBeenCalledWith({ colorTheme: 'aperture' });

    // When Aperture is active, Daylight HUD terminal mode selector appears
    rerender(
      <SettingsView
        activeTab="appearance"
        onTabChange={vi.fn()}
        globalSettings={{ ...DEFAULT_SETTINGS, colorTheme: 'aperture', lightThemeDarkTerminal: false }}
        onUpdateSettings={updateMock}
        onResetSettings={vi.fn()}
        vaultLocked={false}
        passwordless={true}
        helloPending={false}
        quickUnlockReady={false}
        modalError=""
        onEnableQuickUnlock={vi.fn(async () => {})}
        onChangePassword={vi.fn(async () => {})}
        onResetVault={vi.fn(async () => {})}
      />
    );

    const termSelect = screen.getByLabelText('Terminal Surface in Daylight HUD');
    fireEvent.change(termSelect, { target: { value: 'dark' } });
    expect(updateMock).toHaveBeenCalledWith({ lightThemeDarkTerminal: true });
  });

  it('exposes all 6 new animated HUD terminal backgrounds in Appearance settings', () => {
    const updateMock = vi.fn();
    render(
      <SettingsView
        activeTab="appearance"
        onTabChange={vi.fn()}
        globalSettings={{ ...DEFAULT_SETTINGS, terminalBg: 'none' }}
        onUpdateSettings={updateMock}
        onResetSettings={vi.fn()}
        vaultLocked={false}
        passwordless={true}
        helloPending={false}
        quickUnlockReady={false}
        modalError=""
        onEnableQuickUnlock={vi.fn(async () => {})}
        onChangePassword={vi.fn(async () => {})}
        onResetVault={vi.fn(async () => {})}
      />
    );

    const expected: Array<[string, string]> = [
      ['Radar Sweep', 'radar'],
      ['Network Mesh', 'mesh'],
      ['Horizon Grid', 'horizon'],
      ['Circuit Traces', 'circuit'],
      ['Topo Contours', 'topo'],
      ['Hex Honeycomb', 'hex'],
    ];
    for (const [label, id] of expected) {
      fireEvent.click(screen.getByRole('button', { name: label }));
      expect(updateMock).toHaveBeenCalledWith({ terminalBg: id });
    }
  });
});
