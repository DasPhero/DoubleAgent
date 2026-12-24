import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import {
  parseCredentialSelection,
  parseEvidenceSelection,
  SaveSelectionCredModal,
  SaveSelectionEvidenceModal,
  SaveSelectionNoteModal,
  SaveSelectionFindingModal,
} from './SaveSelectionModals';
import { TerminalContextMenu } from './TerminalContextMenu';
import { CredentialEntry, EvidenceItem, FindingItem } from '../types/pentest';
import { NotePage } from '../types/note';

describe('F-19 Terminal Selection & Quick Save to Vault', () => {
  describe('parseCredentialSelection heuristics', () => {
    it('parses user:pass correctly into username, secret, and plaintext category', () => {
      const res = parseCredentialSelection('admin:SuperSecret2026!');
      expect(res.username).toBe('admin');
      expect(res.secret).toBe('SuperSecret2026!');
      expect(res.category).toBe('plaintext');
      expect(res.labelSuggestion).toBe('admin Account');
    });

    it('detects NTLM/MD5 32-hex hashes in user:pass', () => {
      const res = parseCredentialSelection('Administrator:5f4dcc3b5aa765d61d8327deb882cf99');
      expect(res.username).toBe('Administrator');
      expect(res.secret).toBe('5f4dcc3b5aa765d61d8327deb882cf99');
      expect(res.category).toBe('hash');
    });

    it('detects SSH keys', () => {
      const res = parseCredentialSelection('ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIGu989 user@box');
      expect(res.category).toBe('ssh_key');
      expect(res.secret).toContain('ssh-ed25519');
    });

    it('detects API tokens (GitHub / JWT)', () => {
      const res = parseCredentialSelection('ghp_abcdefghijklmnopqrstuvwxyz123456');
      expect(res.category).toBe('api_key');
      expect(res.secret).toBe('ghp_abcdefghijklmnopqrstuvwxyz123456');
    });

    it('defaults bare strings to plaintext', () => {
      const res = parseCredentialSelection('just_a_password_123');
      expect(res.username).toBe('');
      expect(res.secret).toBe('just_a_password_123');
      expect(res.category).toBe('plaintext');
    });
  });

  describe('TerminalContextMenu', () => {
    it('renders menu options, handles copy, save as credential, save as evidence, and dismiss', () => {
      const onCopy = vi.fn();
      const onSaveAsCred = vi.fn();
      const onSaveAsEv = vi.fn();
      const onClose = vi.fn();

      render(
        <TerminalContextMenu
          x={100}
          y={150}
          sessionId="sess-1"
          selectedText="root:toor"
          hostLabel="Web-Gateway (10.0.0.1)"
          onCopy={onCopy}
          onSaveAsCredential={onSaveAsCred}
          onSaveAsEvidence={onSaveAsEv}
          onClose={onClose}
        />
      );

      // Verify menu elements
      expect(screen.getByRole('menu', { name: /Terminal Selection Context Menu/i })).toBeInTheDocument();
      expect(screen.getByText(/TERMINAL CONTEXT/i)).toBeInTheDocument();
      expect(screen.getByText(/Web-Gateway/i)).toBeInTheDocument();

      // Test Copy
      fireEvent.click(screen.getByRole('menuitem', { name: /Copy Selection/i }));
      expect(onCopy).toHaveBeenCalledTimes(1);

      // Test Save as Credential
      fireEvent.click(screen.getByRole('menuitem', { name: /Save as Credential/i }));
      expect(onSaveAsCred).toHaveBeenCalledTimes(1);

      // Test Save as Evidence
      fireEvent.click(screen.getByRole('menuitem', { name: /Save as Evidence/i }));
      expect(onSaveAsEv).toHaveBeenCalledTimes(1);

      // Test Dismiss
      fireEvent.click(screen.getByRole('menuitem', { name: /Dismiss/i }));
      expect(onClose).toHaveBeenCalled();
    });
  });

  describe('SaveSelectionCredModal', () => {
    it('pre-populates selection data and host ID, and saves to vault', async () => {
      let savedResult: CredentialEntry | undefined;
      const onSave = vi.fn().mockImplementation(async (c: CredentialEntry) => {
        savedResult = c;
      });
      const onClose = vi.fn();

      render(
        <SaveSelectionCredModal
          isOpen={true}
          selectedText="admin:SecretPass123!"
          initialHostId="host-target-1"
          hosts={[{ id: 'host-target-1', label: 'Production Server', address: '192.168.1.50' }]}
          initialEngagementId="eng-test-1"
          engagements={[{ id: 'eng-test-1', name: 'Internal Red Team' }]}
          onSave={onSave}
          onClose={onClose}
        />
      );

      // Verify dialog is open with auto-populated fields
      expect(screen.getByRole('dialog', { name: /Save Terminal Selection as Credential/i })).toBeInTheDocument();
      expect(screen.getByDisplayValue('admin')).toBeInTheDocument();
      expect(screen.getByDisplayValue('SecretPass123!')).toBeInTheDocument();

      // Verify associated host & engagement are preselected
      const hostSelect = screen.getByLabelText(/Associated Host/i) as HTMLSelectElement;
      expect(hostSelect.value).toBe('host-target-1');

      const engSelect = screen.getByLabelText(/Pentest Engagement/i) as HTMLSelectElement;
      expect(engSelect.value).toBe('eng-test-1');

      // Native <option> elements must contain plain text only (no inline SVG icons)
      expect(hostSelect.querySelectorAll('option svg')).toHaveLength(0);
      expect(engSelect.querySelectorAll('option svg')).toHaveLength(0);

      // Submit form
      fireEvent.click(screen.getByRole('button', { name: /Save to Vault/i }));

      await waitFor(() => {
        expect(onSave).toHaveBeenCalledTimes(1);
        expect(onClose).toHaveBeenCalled();
      });

      expect(savedResult).toBeDefined();
      const r = savedResult as unknown as CredentialEntry;
      expect(r.username).toBe('admin');
      expect(r.secret).toBe('SecretPass123!');
      expect(r.hostId).toBe('host-target-1');
      expect(r.engagementId).toBe('eng-test-1');
      expect(r.source).toBe('terminal_selection');
    });
  });

  describe('SaveSelectionEvidenceModal', () => {
    it('pre-populates terminal output proof, host, and saves evidence with inReport toggle', async () => {
      let savedResult: EvidenceItem | undefined;
      const onSave = vi.fn().mockImplementation(async (e: EvidenceItem) => {
        savedResult = e;
      });
      const onClose = vi.fn();

      render(
        <SaveSelectionEvidenceModal
          isOpen={true}
          selectedText="uid=0(root) gid=0(root) groups=0(root)"
          initialHostId="host-target-1"
          hosts={[{ id: 'host-target-1', label: 'Production Server', address: '192.168.1.50' }]}
          initialEngagementId="eng-test-1"
          engagements={[{ id: 'eng-test-1', name: 'Internal Red Team' }]}
          findings={[
            {
              id: 'find-100',
              engagementId: 'eng-test-1',
              title: 'Root Privilege Escalation',
              category: 'Privilege Escalation',
              severity: 'critical',
              status: 'draft',
              description: 'Vulnerable sudo config allows privilege escalation',
              createdAt: '2026-11-10T12:00:00Z',
              updatedAt: '2026-11-10T12:00:00Z',
            },
          ]}
          onSave={onSave}
          onClose={onClose}
        />
      );

      expect(screen.getByRole('dialog', { name: /Save Terminal Selection as Evidence Finding/i })).toBeInTheDocument();
      expect(screen.getByDisplayValue('uid=0(root) gid=0(root) groups=0(root)')).toBeInTheDocument();

      const hostSelect = screen.getByLabelText(/Associated Target Host/i) as HTMLSelectElement;
      expect(hostSelect.value).toBe('host-target-1');

      // Check inReport checkbox defaults to checked
      const reportCheckbox = screen.getByLabelText(/Include in Assessment Report/i) as HTMLInputElement;
      expect(reportCheckbox).toBeChecked();

      // Attach to finding
      const findingSelect = screen.getByLabelText(/Attach to Finding \(Optional\)/i) as HTMLSelectElement;
      fireEvent.change(findingSelect, { target: { value: 'find-100' } });

      // Save finding proof
      fireEvent.click(screen.getByRole('button', { name: /Save to Evidence Vault/i }));

      await waitFor(() => {
        expect(onSave).toHaveBeenCalledTimes(1);
        expect(onClose).toHaveBeenCalled();
      });

      expect(savedResult).toBeDefined();
      const ev = savedResult as unknown as EvidenceItem;
      expect(ev.content).toBe('uid=0(root) gid=0(root) groups=0(root)');
      expect(ev.hostId).toBe('host-target-1');
      expect(ev.engagementId).toBe('eng-test-1');
      expect(ev.findingId).toBe('find-100');
      expect(ev.inReport).toBe(true);
      expect(ev.source).toBe('terminal_selection');
      expect(ev.contentFormat).toBe('code');
      expect(ev.command).toBeUndefined();
      expect(ev.capturedAt).toBeTruthy();
    });

    it('extracts shell prompts via parseEvidenceSelection across distros and REPLs without stripping non-prompt output', () => {
      const unix = parseEvidenceSelection('root@dc01:~# whoami\nnt authority\\system');
      expect(unix.command).toBe('whoami');
      expect(unix.output).toBe('nt authority\\system');

      const ps = parseEvidenceSelection('PS C:\\Users\\admin> whoami /priv\nPRIVILEGES INFORMATION');
      expect(ps.command).toBe('whoami /priv');
      expect(ps.output).toBe('PRIVILEGES INFORMATION');
      expect(ps.suggestedLanguage).toBe('powershell');

      const bare = parseEvidenceSelection('uid=0(root) gid=0(root) groups=0(root)');
      expect(bare.command).toBe('');
      expect(bare.output).toBe('uid=0(root) gid=0(root) groups=0(root)');

      const singleCmd = parseEvidenceSelection('$ id');
      expect(singleCmd.command).toBe('id');
      expect(singleCmd.output).toBe('$ id');

      // Kali 1-line & 2-line prompts
      expect(parseEvidenceSelection('└─$ nmap -sV 10.10.10.10\nPORT STATE')).toEqual(
        expect.objectContaining({ command: 'nmap -sV 10.10.10.10', output: 'PORT STATE' })
      );
      expect(parseEvidenceSelection('└─# id\nuid=0(root)')).toEqual(
        expect.objectContaining({ command: 'id', output: 'uid=0(root)' })
      );
      expect(parseEvidenceSelection('┌──(kali㉿kali)-[~]\n└─$ sudo -l\nMatching Defaults')).toEqual(
        expect.objectContaining({ command: 'sudo -l', output: 'Matching Defaults' })
      );
      expect(parseEvidenceSelection('┌──(root💀kali)-[/root]\n└─# whoami\nroot')).toEqual(
        expect.objectContaining({ command: 'whoami', output: 'root' })
      );

      // Parrot 1-line & 2-line prompts
      expect(parseEvidenceSelection('└──╼ $ curl -i http://10.10.10.10\nHTTP/1.1 200 OK')).toEqual(
        expect.objectContaining({ command: 'curl -i http://10.10.10.10', output: 'HTTP/1.1 200 OK' })
      );
      expect(parseEvidenceSelection('└──╼ # cat /etc/shadow\nroot:*:19000')).toEqual(
        expect.objectContaining({ command: 'cat /etc/shadow', output: 'root:*:19000' })
      );
      expect(parseEvidenceSelection('└──╼$ ss -tulpn\nNetid State')).toEqual(
        expect.objectContaining({ command: 'ss -tulpn', output: 'Netid State' })
      );
      expect(parseEvidenceSelection('┌─[parrot@parrot]─[~]\n└──╼ $ id\nuid=1000(parrot)')).toEqual(
        expect.objectContaining({ command: 'id', output: 'uid=1000(parrot)' })
      );
      expect(parseEvidenceSelection('┌─[✗]─[user@parrot]─[/opt]\n└──╼ $ ls\napp.py')).toEqual(
        expect.objectContaining({ command: 'ls', output: 'app.py' })
      );

      // Starship / Powerlevel10k / Oh My Zsh
      expect(parseEvidenceSelection('╰─❯ ffuf -u http://10.10.10.10/FUZZ\nadmin')).toEqual(
        expect.objectContaining({ command: 'ffuf -u http://10.10.10.10/FUZZ', output: 'admin' })
      );
      expect(parseEvidenceSelection('~/proj main\n❯ python3 app.py\nListening')).toEqual(
        expect.objectContaining({ command: 'python3 app.py', output: 'Listening' })
      );
      expect(parseEvidenceSelection('➜  ~ nmap -sC 10.10.10.10\n22/tcp open ssh')).toEqual(
        expect.objectContaining({ command: 'nmap -sC 10.10.10.10', output: '22/tcp open ssh' })
      );
      expect(parseEvidenceSelection('➜  DoubleAgent git:(main) ✗ git status\nnothing to commit')).toEqual(
        expect.objectContaining({ command: 'git status', output: 'nothing to commit' })
      );

      // macOS zsh, BlackArch/RHEL, Fish, raw shells, virtualenv
      expect(parseEvidenceSelection('apollo@MacBook ~ % ls\nDesktop')).toEqual(
        expect.objectContaining({ command: 'ls', output: 'Desktop' })
      );
      expect(parseEvidenceSelection('[root@blackarch /etc]# id\nuid=0(root)')).toEqual(
        expect.objectContaining({ command: 'id', output: 'uid=0(root)' })
      );
      expect(parseEvidenceSelection('user@box /var/www> ls\nindex.php')).toEqual(
        expect.objectContaining({ command: 'ls', output: 'index.php' })
      );
      expect(parseEvidenceSelection('bash-5.1$ id\nuid=33(www-data)')).toEqual(
        expect.objectContaining({ command: 'id', output: 'uid=33(www-data)' })
      );
      expect(parseEvidenceSelection('sh-4.4# whoami\nroot')).toEqual(
        expect.objectContaining({ command: 'whoami', output: 'root' })
      );
      expect(parseEvidenceSelection('(venv) kali@box:~$ pytest\npassed')).toEqual(
        expect.objectContaining({ command: 'pytest', output: 'passed' })
      );

      // Evil-WinRM & CMD
      const winrm = parseEvidenceSelection('*Evil-WinRM* PS C:\\Users\\Admin> whoami /all\nUSER INFORMATION');
      expect(winrm.command).toBe('whoami /all');
      expect(winrm.output).toBe('USER INFORMATION');
      expect(winrm.suggestedLanguage).toBe('powershell');
      expect(parseEvidenceSelection('C:\\Windows\\System32> ipconfig\nWindows IP Configuration')).toEqual(
        expect.objectContaining({ command: 'ipconfig', output: 'Windows IP Configuration' })
      );

      // Pentest REPLs
      expect(parseEvidenceSelection('msf6 exploit(multi/handler) > run\n[*] Started reverse TCP')).toEqual(
        expect.objectContaining({ command: 'run', output: '[*] Started reverse TCP' })
      );
      expect(parseEvidenceSelection('meterpreter > hashdump\nAdministrator:500')).toEqual(
        expect.objectContaining({ command: 'hashdump', output: 'Administrator:500' })
      );
      expect(parseEvidenceSelection('smb: \\> get flag.txt\ngetting file')).toEqual(
        expect.objectContaining({ command: 'get flag.txt', output: 'getting file' })
      );
      expect(
        parseEvidenceSelection('[Agent : kali@web01] » listener_add --addr 0.0.0.0:4444 --to 127.0.0.1:4444 --tcp\nListener started')
      ).toEqual(
        expect.objectContaining({
          command: 'listener_add --addr 0.0.0.0:4444 --to 127.0.0.1:4444 --tcp',
          output: 'Listener started',
        })
      );

      // ANSI-colored prompt
      expect(parseEvidenceSelection('\x1b[32m└─$\x1b[0m whoami\nkali')).toEqual(
        expect.objectContaining({ command: 'whoami', output: 'kali' })
      );

      // False-positive guards
      for (const nonPrompt of [
        'uid=0(root)',
        'HTTP/1.1 200 OK',
        '[*] Starting scan',
        '┌──┬──┐\n│a │b │\n└──┴──┘',
        '└── README.md',
        'email@domain.com hello',
        '> quoted text',
        '└─$ ',
      ]) {
        expect(parseEvidenceSelection(nonPrompt).command).toBe('');
      }
    });

    it('portals ScreenshotRedactorModal above SaveSelectionEvidenceModal and preserves capture modal on Escape/Cancel', async () => {
      const onSave = vi.fn().mockResolvedValue(undefined);
      const onClose = vi.fn();

      const { container } = render(
        <SaveSelectionEvidenceModal
          isOpen={true}
          selectedText="uid=0(root)"
          initialHostId="host-target-1"
          hosts={[{ id: 'host-target-1', label: 'KALI01', address: '10.10.10.5' }]}
          initialEngagementId="eng-test-1"
          engagements={[{ id: 'eng-test-1', name: 'Red Team' }]}
          onSave={onSave}
          onClose={onClose}
        />
      );

      const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
      expect(fileInput).toBeTruthy();

      const origCreateObjectURL = URL.createObjectURL;
      const origRevokeObjectURL = URL.revokeObjectURL;
      URL.createObjectURL = vi.fn(() => 'blob:mock-image');
      URL.revokeObjectURL = vi.fn();
      const origImage = globalThis.Image;
      class MockImage {
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        naturalWidth = 100;
        naturalHeight = 50;
        width = 100;
        height = 50;
        set src(_v: string) {
          queueMicrotask(() => this.onload?.());
        }
      }
      globalThis.Image = MockImage as unknown as typeof Image;

      try {
        const pngFile = new File(['mock-png'], 'proof.png', { type: 'image/png' });
        Object.defineProperty(pngFile, 'arrayBuffer', {
          value: async () => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).buffer,
        });
        fireEvent.change(fileInput, { target: { files: [pngFile] } });

        const redactBtn = await screen.findByRole('button', { name: /Redact Image/i });
        fireEvent.click(redactBtn);

        const redactorDialog = await screen.findByRole('dialog', { name: /Screenshot Redactor/i });
        expect(redactorDialog).toHaveClass('report-redactor-backdrop');
        expect(redactorDialog.parentElement).toBe(document.body);

        // Escape closes only the redactor, leaving SaveSelectionEvidenceModal open & untouched
        fireEvent.keyDown(window, { key: 'Escape' });
        await waitFor(() => {
          expect(screen.queryByRole('dialog', { name: /Screenshot Redactor/i })).not.toBeInTheDocument();
        });
        expect(screen.getByRole('dialog', { name: /Save Terminal Selection as Evidence Finding/i })).toBeInTheDocument();
        expect(onClose).not.toHaveBeenCalled();

        // Re-open and close via Cancel
        fireEvent.click(screen.getByRole('button', { name: /Redact Image/i }));
        await screen.findByRole('dialog', { name: /Screenshot Redactor/i });
        fireEvent.click(screen.getAllByRole('button', { name: /^Cancel$/i })[1]);
        await waitFor(() => {
          expect(screen.queryByRole('dialog', { name: /Screenshot Redactor/i })).not.toBeInTheDocument();
        });
        expect(screen.getByRole('dialog', { name: /Save Terminal Selection as Evidence Finding/i })).toBeInTheDocument();
        expect(onClose).not.toHaveBeenCalled();
      } finally {
        URL.createObjectURL = origCreateObjectURL;
        URL.revokeObjectURL = origRevokeObjectURL;
        globalThis.Image = origImage;
      }
    });

    it('supports quick-capture prose mode, command, timestamp, pinToTimeline, and inline [REDACTED]', async () => {
      let savedResult: EvidenceItem | undefined;
      const onSave = vi.fn().mockImplementation(async (e: EvidenceItem) => {
        savedResult = e;
      });
      const onClose = vi.fn();

      render(
        <SaveSelectionEvidenceModal
          isOpen={true}
          selectedText=""
          initialHostId="host-target-1"
          hosts={[{ id: 'host-target-1', label: 'APP01', address: '10.0.0.10' }]}
          initialEngagementId="eng-test-1"
          engagements={[{ id: 'eng-test-1', name: 'Internal Red Team' }]}
          onSave={onSave}
          onClose={onClose}
        />
      );

      // Empty selection defaults to Quick Capture + Free Text (Prose)
      expect(screen.getByText(/Quick Capture Evidence/i)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Free Text \(Prose\)/i })).toHaveAttribute('aria-pressed', 'true');

      // Switch to Code / Output, enter command & secret token, then redact selected range
      fireEvent.click(screen.getByRole('button', { name: /Code \/ Output/i }));
      fireEvent.change(screen.getByLabelText(/Evidence Artifact Title/i), { target: { value: 'API Token Leak' } });
      fireEvent.change(screen.getByLabelText(/Command That Generated Output/i), { target: { value: 'curl -i https://app/me' } });
      const contentArea = screen.getByLabelText(/Captured Output \/ Code Snippet/i) as HTMLTextAreaElement;
      fireEvent.change(contentArea, { target: { value: 'Authorization: Bearer SECRET123' } });
      contentArea.setSelectionRange(22, 31);
      fireEvent.click(screen.getByRole('button', { name: /Redact Selection/i }));
      expect(contentArea.value).toBe('Authorization: Bearer [REDACTED]');

      // Toggle Pin to Timeline & switch back to Free Text (Prose)
      fireEvent.click(screen.getByLabelText(/Pin to Engagement Timeline/i));
      fireEvent.click(screen.getByRole('button', { name: /Free Text \(Prose\)/i }));

      fireEvent.click(screen.getByRole('button', { name: /Save to Evidence Vault/i }));

      await waitFor(() => {
        expect(onSave).toHaveBeenCalledTimes(1);
        expect(onClose).toHaveBeenCalled();
      });
      expect(savedResult).toBeDefined();
      const ev = savedResult as unknown as EvidenceItem;
      expect(ev.command).toBe('curl -i https://app/me');
      expect(ev.content).toBe('Authorization: Bearer [REDACTED]');
      expect(ev.contentFormat).toBe('prose');
      expect(ev.pinToTimeline).toBe(true);
      expect(ev.source).toBe('quick_capture');
    });
  });

  describe('SaveSelectionNoteModal', () => {
    it('saves terminal output as recon note linked to host and engagement', async () => {
      let savedNote: NotePage | undefined;
      const onSave = vi.fn().mockImplementation(async (n: NotePage) => {
        savedNote = n;
      });
      const onClose = vi.fn();

      render(
        <SaveSelectionNoteModal
          isOpen={true}
          selectedText="PORT STATE SERVICE\n22/tcp open ssh\n80/tcp open http"
          initialHostId="host-target-1"
          hosts={[{ id: 'host-target-1', label: 'Production Server', address: '192.168.1.50' }]}
          initialEngagementId="eng-test-1"
          engagements={[{ id: 'eng-test-1', name: 'Internal Red Team' }]}
          onSave={onSave}
          onClose={onClose}
        />
      );

      expect(screen.getByRole('dialog', { name: /Save Terminal Selection to Host Notes/i })).toBeInTheDocument();
      expect(screen.getByDisplayValue(/PORT STATE SERVICE/i)).toBeInTheDocument();

      // Submit note
      fireEvent.click(screen.getByRole('button', { name: /Save to Notes/i }));

      await waitFor(() => {
        expect(onSave).toHaveBeenCalledTimes(1);
        expect(onClose).toHaveBeenCalled();
      });

      expect(savedNote).toBeDefined();
      expect(savedNote?.hostId).toBe('host-target-1');
      expect(savedNote?.engagementId).toBe('eng-test-1');
      expect(savedNote?.body).toContain('22/tcp open ssh');
      expect(savedNote?.type).toBe('markdown');
    });
  });

  describe('SaveSelectionFindingModal', () => {
    it('creates a finding and links terminal output as initial evidence', async () => {
      let savedFinding: FindingItem | undefined;
      let savedEvidence: EvidenceItem | undefined;
      const onSave = vi.fn().mockImplementation(async (f: FindingItem, e: EvidenceItem) => {
        savedFinding = f;
        savedEvidence = e;
      });
      const onClose = vi.fn();

      render(
        <SaveSelectionFindingModal
          isOpen={true}
          selectedText="Vulnerable sudo configuration: ALL=(ALL) NOPASSWD: /usr/bin/find"
          initialHostId="host-target-1"
          hosts={[{ id: 'host-target-1', label: 'Production Server', address: '192.168.1.50' }]}
          initialEngagementId="eng-test-1"
          engagements={[{ id: 'eng-test-1', name: 'Internal Red Team' }]}
          onSave={onSave}
          onClose={onClose}
        />
      );

      expect(screen.getByRole('dialog', { name: /Create Finding from Terminal Selection/i })).toBeInTheDocument();

      // Check severity select
      const severitySelect = screen.getByLabelText(/Severity Rating/i) as HTMLSelectElement;
      fireEvent.change(severitySelect, { target: { value: 'critical' } });

      // Submit finding
      fireEvent.click(screen.getByRole('button', { name: /Create Finding/i }));

      await waitFor(() => {
        expect(onSave).toHaveBeenCalledTimes(1);
        expect(onClose).toHaveBeenCalled();
      });

      expect(savedFinding).toBeDefined();
      expect(savedEvidence).toBeDefined();
      expect(savedFinding?.severity).toBe('critical');
      expect(savedFinding?.hostId).toBe('host-target-1');
      expect(savedFinding?.engagementId).toBe('eng-test-1');
      expect(savedFinding?.evidenceIds).toContain(savedEvidence?.id);
      expect(savedEvidence?.findingId).toBe(savedFinding?.id);
      expect(savedEvidence?.inReport).toBe(true);
      expect(savedEvidence?.content).toContain('NOPASSWD: /usr/bin/find');
    });
  });

  describe('Native image picker & theme portal (F-18, F-30)', () => {
    it('uses SelectImageFileForVault when bound and portals ScreenshotRedactorModal into .app-shell to inherit the active theme', async () => {
      const tinyPngB64 =
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ZkAAAAASUVORK5CYII=';
      const pickImageMock = vi.fn().mockResolvedValue({
        base64: tinyPngB64,
        mimeType: 'image/png',
        width: 24,
        height: 16,
        fileName: 'proof.png',
      });
      (window as unknown as { go: unknown }).go = {
        main: {
          App: {
            SelectImageFileForVault: pickImageMock,
          },
        },
      };

      try {
        render(
          <div className="app-shell theme-unlocked theme-crimson">
            <SaveSelectionEvidenceModal
              isOpen={true}
              selectedText="uid=0(root)"
              hosts={[]}
              engagements={[]}
              onSave={vi.fn().mockResolvedValue(undefined)}
              onClose={vi.fn()}
            />
          </div>
        );

        fireEvent.click(screen.getByRole('button', { name: /Attach Image/i }));
        await waitFor(() => {
          expect(pickImageMock).toHaveBeenCalledWith('Select Evidence Screenshot');
          expect(screen.getByText('24x16 px')).toBeInTheDocument();
        });

        fireEvent.click(screen.getByRole('button', { name: /Redact Image/i }));
        const redactorDialog = await screen.findByRole('dialog', { name: /Screenshot Redactor/i });
        const appShell = document.querySelector('.app-shell.theme-unlocked.theme-crimson');
        expect(appShell).toBeTruthy();
        expect(redactorDialog.parentElement).toBe(appShell);
      } finally {
        delete (window as unknown as { go?: unknown }).go;
      }
    });
  });
});
