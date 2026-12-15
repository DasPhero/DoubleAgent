import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { NewEngagementModal } from './NewEngagementModal';
import { NotesView } from './NotesView';
import { HostNotesDrawer } from './HostNotesDrawer';
import { SnippetChainRunnerModal } from './SnippetChainRunnerModal';
import { Engagement } from '../types/pentest';
import { NotePage } from '../types/note';
import { SnippetChain } from '../types/snippet';

describe('Engagement Target Context & Single/Multi Modes (F-36)', () => {
  it('supports creating a Single Target engagement with primary IP and default domain', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();

    render(
      <NewEngagementModal
        isOpen={true}
        initialMode="single"
        onSave={onSave}
        onClose={onClose}
      />
    );

    fireEvent.change(screen.getByLabelText(/Target \/ Host Name/i), {
      target: { value: 'Internal DC01' },
    });
    fireEvent.change(screen.getByLabelText(/Default Domain/i), {
      target: { value: 'corp.internal' },
    });
    fireEvent.change(screen.getByLabelText(/Primary Target IP/i), {
      target: { value: '10.129.123.252' },
    });

    fireEvent.click(screen.getByRole('button', { name: /CREATE SINGLE TARGET/i }));

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1);
    });

    const [savedEng, primaryTarget] = onSave.mock.calls[0];
    expect(savedEng.mode).toBe('single');
    expect(savedEng.name).toBe('Internal DC01');
    expect(savedEng.defaultDomain).toBe('corp.internal');
    expect(primaryTarget).toEqual({
      address: '10.129.123.252',
      label: 'Internal DC01',
    });
  });

  it('supports adding In-Scope and Out-of-Scope IP ranges and promoting Single Target to Multi-Target', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const onPromote = vi.fn().mockResolvedValue(undefined);
    const existingSingle: Engagement = {
      id: 'eng-single-1',
      name: 'Box Alpha',
      mode: 'single',
      scope: '10.129.123.252',
      primaryHostId: 'host-dc01',
      defaultDomain: 'corp.internal',
      timeframe: '',
      lockoutPolicy: {
        maxAttemptsPerUser: 3,
        lockoutWindowMinutes: 30,
        enforceDelaySeconds: 5,
        warningThresholdPercent: 80,
      },
      isActive: true,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    };

    render(
      <NewEngagementModal
        isOpen={true}
        existingEngagement={existingSingle}
        existingPrimaryHost={{ id: 'host-dc01', label: 'DC01', address: '10.129.123.252' }}
        onSave={onSave}
        onPromoteToMulti={onPromote}
        onClose={vi.fn()}
      />
    );

    // Promote to Multi-Target switches editor to multi-target mode and triggers callback
    fireEvent.click(screen.getByRole('button', { name: /Promote to Multi-Target/i }));
    expect(onPromote).toHaveBeenCalledWith('eng-single-1');

    // Add an in-scope CIDR range
    fireEvent.change(screen.getByLabelText('New Scope Range Label'), {
      target: { value: 'Internal AD' },
    });
    fireEvent.change(screen.getByLabelText('New Scope Range CIDR'), {
      target: { value: '10.129.123.0/24' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Add$/i }));

    // Add an out-of-scope range
    fireEvent.change(screen.getByLabelText('New Scope Range CIDR'), {
      target: { value: '10.129.123.1' },
    });
    fireEvent.click(screen.getByLabelText(/Out of Scope/i));
    fireEvent.click(screen.getByRole('button', { name: /^Add$/i }));

    expect(screen.getByText('10.129.123.0/24')).toBeInTheDocument();
    expect(screen.getByText('OUT OF SCOPE')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /UPDATE ENGAGEMENT/i }));
    await waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1);
    });
    const [savedEng] = onSave.mock.calls[0];
    expect(savedEng.mode).toBe('multi');
    expect(savedEng.scopeRanges).toHaveLength(2);
    expect(savedEng.scopeRanges[0].excluded).toBe(false);
    expect(savedEng.scopeRanges[1].excluded).toBe(true);
  });

  it('scopes NotesView to the active engagement and tags newly created notes with engagementId & hostId', async () => {
    const onSaveNote = vi.fn().mockResolvedValue(undefined);
    const notes: NotePage[] = [
      {
        id: 'n-general',
        hostId: '',
        engagementId: '',
        isFolder: false,
        title: 'General Cheatsheet',
        type: 'markdown',
        body: 'General notes',
        order: 1,
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
      },
      {
        id: 'n-eng-1',
        hostId: 'host-dc01',
        engagementId: 'eng-1',
        isFolder: false,
        title: 'DC01 Enum Notes',
        type: 'markdown',
        body: 'Kerberos open',
        order: 2,
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
      },
    ];

    render(
      <NotesView
        notes={notes}
        hosts={[{ id: 'host-dc01', label: 'DC01', address: '10.129.123.252' }]}
        activeHostId="host-dc01"
        activeEngagementId="eng-1"
        activeEngagementName="Internal DC01"
        engagements={[{ id: 'eng-1', name: 'Internal DC01', mode: 'single' }]}
        onSaveNote={onSaveNote}
        onDeleteNote={vi.fn().mockResolvedValue(undefined)}
      />
    );

    // Only engagement note should be listed under active engagement filter
    expect(screen.getByText('DC01 Enum Notes')).toBeInTheDocument();
    expect(screen.queryByText('General Cheatsheet')).toBeNull();

    // Creating a new note assigns active engagementId and activeHostId automatically
    fireEvent.click(screen.getByRole('button', { name: /\+ Note/i }));
    await waitFor(() => {
      expect(onSaveNote).toHaveBeenCalledTimes(1);
    });
    const created: NotePage = onSaveNote.mock.calls[0][0];
    expect(created.engagementId).toBe('eng-1');
    expect(created.hostId).toBe('host-dc01');
  });

  it('pre-populates target IP, domain, and scope range in SnippetChainRunnerModal with quick-pickers', () => {
    const chain: SnippetChain = {
      id: 'chain-recon',
      name: 'AD Recon & Ping Sweep',
      targetOs: 'any',
      stopOnError: true,
      autoRunWithoutPrompt: false,
      steps: [
        {
          id: 'st-1',
          title: 'SMB & Ping Sweep',
          command: 'nxc smb {{IP}} -d {{DOMAIN}} && nmap -sn {{SUBNET}}',
          confirmBeforeRun: true,
          stopOnError: true,
        },
      ],
    };

    render(
      <SnippetChainRunnerModal
        chain={chain}
        sessionId="local-1"
        context={{
          ip: '10.129.123.252',
          targetIp: '10.129.123.252',
          targetHost: 'DC01',
          targetRange: '10.129.123.0/24',
          domain: 'corp.internal',
        }}
        availableTargets={[
          { id: 'host-dc01', label: 'DC01', address: '10.129.123.252' },
          { id: 'host-web01', label: 'WEB01', address: '10.129.123.10' },
        ]}
        availableRanges={[
          { id: 'r1', label: 'Internal LAN', cidr: '10.129.123.0/24' },
          { id: 'r2', label: 'DMZ', cidr: '10.129.124.0/24' },
          { id: 'r3', label: 'Gateway', cidr: '10.129.123.1', excluded: true },
        ]}
        onExecuteStep={vi.fn().mockResolvedValue(undefined)}
        onClose={vi.fn()}
      />
    );

    expect(
      screen.getByText('nxc smb 10.129.123.252 -d corp.internal && nmap -sn 10.129.123.0/24')
    ).toBeInTheDocument();

    // Switch target host using quick-picker
    fireEvent.change(screen.getByLabelText('Pick engagement target for IP'), {
      target: { value: '10.129.123.10' },
    });
    // Switch subnet using quick-picker
    fireEvent.change(screen.getByLabelText('Pick engagement scope range for SUBNET'), {
      target: { value: '10.129.124.0/24' },
    });

    expect(
      screen.getByText('nxc smb 10.129.123.10 -d corp.internal && nmap -sn 10.129.124.0/24')
    ).toBeInTheDocument();
  });

  it('opens HostNotesDrawer in engagement scope when triggered from a local shell without hostId', async () => {
    const onSaveNote = vi.fn().mockResolvedValue(undefined);
    const notes: NotePage[] = [
      {
        id: 'n-global',
        hostId: '',
        engagementId: '',
        isFolder: false,
        title: 'Global Scratch',
        type: 'markdown',
        body: 'Global body',
        order: 1,
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
      },
      {
        id: 'n-eng-overview',
        hostId: '',
        engagementId: 'eng-acme',
        isFolder: false,
        title: 'ACME Kickoff Notes',
        type: 'markdown',
        body: 'Scope confirmed: _svc_backup_admin_ **raw**',
        order: 2,
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
      },
    ];

    const { container } = render(
      <HostNotesDrawer
        isOpen={true}
        hostId=""
        engagementId="eng-acme"
        engagementName="ACME Pentest"
        notes={notes}
        hosts={[]}
        onSaveNote={onSaveNote}
        onDeleteNote={vi.fn().mockResolvedValue(undefined)}
        onClose={vi.fn()}
      />
    );

    expect(screen.getByText('Engagement Notes')).toBeInTheDocument();
    expect(screen.getByText('ACME Pentest')).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'ACME Kickoff Notes' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Global Scratch' })).toBeNull();
    // Literal plain text without Markdown italic/bold rendering (underscores stay visible)
    expect(screen.getByText('Scope confirmed: _svc_backup_admin_ **raw**')).toBeInTheDocument();
    expect(container.querySelector('em')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /New Note/i }));
    await waitFor(() => {
      expect(onSaveNote).toHaveBeenCalledTimes(1);
    });
    expect(onSaveNote.mock.calls[0][0].engagementId).toBe('eng-acme');
    expect(onSaveNote.mock.calls[0][0].hostId).toBe('');
  });

  it('supports defining custom insert fields and deriving AD formats in NewEngagementModal (F-36)', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <NewEngagementModal
        isOpen={true}
        onClose={vi.fn()}
        onSave={onSave}
        initialMode="single"
      />
    );

    fireEvent.change(screen.getByLabelText(/Target \/ Host Name/i), {
      target: { value: 'DC01' },
    });
    fireEvent.change(screen.getByLabelText(/Default Domain/i), {
      target: { value: 'corp.internal' },
    });
    fireEvent.change(screen.getByLabelText(/Primary Target IP/i), {
      target: { value: '10.0.10.25' },
    });

    // Click "+ Derive AD Formats" to populate HOSTNAME, NETBIOS, BASE_DN, FQDN
    fireEvent.click(screen.getByRole('button', { name: /\+ Derive AD Formats/i }));
    expect(screen.getByDisplayValue('CORP')).toBeInTheDocument();
    expect(screen.getByDisplayValue('DC=corp,DC=internal')).toBeInTheDocument();
    expect(screen.getByDisplayValue('dc01.corp.internal')).toBeInTheDocument();

    // Add a manual custom field too
    fireEvent.change(screen.getByLabelText('New Custom Field Key'), {
      target: { value: 'UPN_SUFFIX' },
    });
    fireEvent.change(screen.getByLabelText('New Custom Field Value'), {
      target: { value: '@corp.internal' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Add Custom Field/i }));

    fireEvent.click(screen.getByRole('button', { name: /CREATE SINGLE TARGET/i }));

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1);
    });
    const saved = onSave.mock.calls[0][0];
    expect(saved.customFields).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: 'HOSTNAME', value: 'DC01' }),
        expect.objectContaining({ key: 'NETBIOS', value: 'CORP' }),
        expect.objectContaining({ key: 'BASE_DN', value: 'DC=corp,DC=internal' }),
        expect.objectContaining({ key: 'FQDN', value: 'dc01.corp.internal' }),
        expect.objectContaining({ key: 'UPN_SUFFIX', value: '@corp.internal' }),
      ])
    );
  });
});
