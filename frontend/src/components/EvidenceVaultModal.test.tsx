import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { EvidenceVaultModal, computeCvssV31, COMMON_MITRE_TECHNIQUES } from './EvidenceVaultModal';

describe('CVSS v3.1 Calculator & MITRE ATT&CK (F-18)', () => {
  it('correctly calculates CVSS v3.1 base score for unauthenticated critical network RCE', () => {
    // Standard Critical Network Exploit (e.g. Log4Shell / Remote Code Execution)
    const result = computeCvssV31({
      av: 'N',
      ac: 'L',
      pr: 'N',
      ui: 'N',
      s: 'U',
      c: 'H',
      i: 'H',
      a: 'H',
    });

    expect(result.score).toBe(9.8);
    expect(result.severity).toBe('critical');
    expect(result.vector).toBe('CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H');
  });

  it('correctly calculates CVSS v3.1 for local privilege escalation (Unquoted Service Path)', () => {
    // Local, Low Privileges, Scope Unchanged, High Confidentiality/Integrity/Availability
    const result = computeCvssV31({
      av: 'L',
      ac: 'L',
      pr: 'L',
      ui: 'N',
      s: 'U',
      c: 'H',
      i: 'H',
      a: 'H',
    });

    expect(result.score).toBe(7.8);
    expect(result.severity).toBe('high');
    expect(result.vector).toBe('CVSS:3.1/AV:L/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:H');
  });

  it('correctly calculates CVSS v3.1 with Scope Changed (Sudo NOPASSWD / Container Breakout)', () => {
    // Scope Changed increases score multiplier
    const result = computeCvssV31({
      av: 'L',
      ac: 'L',
      pr: 'L',
      ui: 'N',
      s: 'C',
      c: 'H',
      i: 'H',
      a: 'H',
    });

    expect(result.score).toBe(8.8);
    expect(result.severity).toBe('high');
    expect(result.vector).toBe('CVSS:3.1/AV:L/AC:L/PR:L/UI:N/S:C/C:H/I:H/A:H');
  });

  it('provides comprehensive standard MITRE ATT&CK techniques presets', () => {
    expect(COMMON_MITRE_TECHNIQUES).toContain('T1003.001 - OS Credential Dumping: LSASS Memory');
    expect(COMMON_MITRE_TECHNIQUES).toContain('T1021.006 - Remote Services: Windows Remote Management (WinRM)');
    expect(COMMON_MITRE_TECHNIQUES).toContain('T1558.003 - Steal or Forge Kerberos Tickets: Kerberoasting');
    expect(COMMON_MITRE_TECHNIQUES).toContain('T1574.009 - Hijack Execution Flow: Path Interception by Unquoted Path');
  });
});

describe('Evidence-Vault Per-Host Markdown & HTML Reporting (F-30)', () => {
  afterEach(() => {
    cleanup();
    delete (window as unknown as { go?: unknown }).go;
  });

  it('compiles Markdown and sandboxed HTML5 reports with SHA-256 and supports per-host batch export', async () => {
    const generateMock = vi.fn(async (req: { format: string; splitByHost?: boolean; outputDir?: string }) => {
      if (req.splitByHost) {
        return {
          format: req.format,
          fileName: 'manifest.sha256',
          content: '',
          contentSha256: 'deadbeef00112233445566778899aabbccddeeff00112233445566778899aabb',
          findingsCount: 1,
          evidenceCount: 1,
          hostCount: 1,
          internalExcluded: 0,
          writtenFiles: [
            {
              hostId: 'h-dc',
              hostLabel: 'DC01',
              fileName: 'ACME-DC01-10.10.20.10.html',
              filePath: 'C:/tmp/reports/ACME-DC01-10.10.20.10.html',
              sha256: 'aaaa1111222233334444555566667777888899990000aaaabbbbccccddddeeee',
              bytes: 4096,
            },
          ],
        };
      }
      if (req.format === 'html') {
        return {
          format: 'html',
          fileName: 'ACME.html',
          content: '<!DOCTYPE html><html><body><h1>DC01 Report</h1></body></html>',
          contentSha256: 'bbbb1111222233334444555566667777888899990000aaaabbbbccccddddeeee',
          findingsCount: 1,
          evidenceCount: 1,
          hostCount: 1,
          internalExcluded: 1,
        };
      }
      return {
        format: 'markdown',
        fileName: 'ACME.md',
        content: '# DoubleAgent Assessment Report\n\n## DC01\n',
        contentSha256: 'cccc1111222233334444555566667777888899990000aaaabbbbccccddddeeee',
        findingsCount: 1,
        evidenceCount: 1,
        hostCount: 1,
        internalExcluded: 1,
      };
    });

    const selectDirMock = vi.fn(async () => 'C:/tmp/reports');

    (window as unknown as { go?: unknown }).go = {
      main: {
        App: {
          ListEngagements: async () => [{ id: 'eng-1', name: 'ACME', scope: '10.10.0.0/16', timeframe: '2026-11' }],
          GetActiveEngagement: async () => ({ id: 'eng-1', name: 'ACME', scope: '10.10.0.0/16', timeframe: '2026-11' }),
          ListFindings: async () => [],
          GetFindingTemplates: async () => [],
          ListEvidence: async () => [],
          GetEvidenceCategories: async () => [],
          GetEvidenceTemplates: async () => [],
          GenerateEvidenceReport: generateMock,
          SelectDirectoryDialog: selectDirMock,
        },
      },
    };

    render(
      <EvidenceVaultModal
        isOpen
        onClose={() => {}}
        hosts={[{ id: 'h-dc', label: 'DC01', address: '10.10.20.10' }]}
        activeHostId="h-dc"
      />
    );

    fireEvent.click(screen.getByText('Assessment Report'));

    await waitFor(() => {
      expect(generateMock).toHaveBeenCalledWith(
        expect.objectContaining({
          hostId: 'h-dc',
          format: 'markdown',
        })
      );
    });
    expect(screen.getByText(/SHA-256: cccc111122223333/)).toBeInTheDocument();

    fireEvent.click(screen.getByText('HTML5 (.html)'));
    await waitFor(() => {
      const iframe = screen.getByTitle('Assessment Report HTML Preview');
      expect(iframe).toHaveAttribute('sandbox', '');
      expect(iframe.getAttribute('srcDoc') || iframe.getAttribute('srcdoc')).toContain('DC01 Report');
    });

    fireEvent.click(screen.getByText('Word (.docx)'));
    await waitFor(() => {
      expect(generateMock).toHaveBeenCalledWith(
        expect.objectContaining({
          hostId: 'h-dc',
          format: 'docx',
        })
      );
    });

    fireEvent.click(screen.getByText('Export 1 File Per Host'));
    await waitFor(() => {
      expect(selectDirMock).toHaveBeenCalled();
      expect(generateMock).toHaveBeenCalledWith(
        expect.objectContaining({
          splitByHost: true,
          outputDir: 'C:/tmp/reports',
        })
      );
      expect(screen.getByText('ACME-DC01-10.10.20.10.html')).toBeInTheDocument();
    });
  });

  it('loads external report templates, passes templateId on compile, and saves findings as external templates', async () => {
    const generateMock = vi.fn(async (req: { format: string; templateId?: string }) => ({
      format: req.format,
      fileName: 'report.md',
      content: `# Custom Report (${req.templateId || 'none'})`,
      contentSha256: 'aaaa111122223333444455556666777788889999aaaabbbbccccddddeeeeffff',
      findingsCount: 0,
      evidenceCount: 0,
      hostCount: 0,
      internalExcluded: 0,
    }));
    const saveFindingTplMock = vi.fn(async () => {});

    (window as unknown as { go: unknown }).go = {
      main: {
        App: {
          ListEngagements: async () => [{ id: 'eng-1', name: 'ACME' }],
          GetActiveEngagement: async () => ({ id: 'eng-1', name: 'ACME' }),
          ListFindings: async () => [],
          GetFindingTemplates: async () => [
            {
              id: 'tpl-find-1',
              engagementId: '',
              title: 'Default SSH Weak Cipher',
              category: 'Network',
              severity: 'medium',
              status: 'draft',
              description: 'CBC cipher enabled.',
              createdAt: '2026-11-16T00:00:00Z',
              updatedAt: '2026-11-16T00:00:00Z',
            },
          ],
          SaveFindingTemplateToFile: saveFindingTplMock,
          ListReportTemplates: async () => [
            { id: 'tpl-rep-standard', name: 'Standard Assessment Report' },
            { id: 'tpl-rep-ad', name: 'Active Directory Internal Audit' },
          ],
          ListEvidence: async () => [],
          GetEvidenceCategories: async () => ['General'],
          GetEvidenceTemplates: async () => [],
          GenerateEvidenceReport: generateMock,
        },
      },
    };

    render(
      <EvidenceVaultModal
        isOpen
        onClose={() => {}}
        hosts={[{ id: 'h-dc', label: 'DC01', address: '10.10.20.10' }]}
        activeHostId="h-dc"
      />
    );

    // Save a custom finding template via editor
    fireEvent.click(screen.getByRole('button', { name: /New Finding/i }));
    const titleInput = screen.getByPlaceholderText(/e\.g\. Kerberoasting on Domain Controller/i);
    fireEvent.change(titleInput, { target: { value: 'Redis Unauthenticated Access' } });
    fireEvent.click(screen.getByRole('button', { name: /Save as Template/i }));

    await waitFor(() => {
      expect(saveFindingTplMock).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Redis Unauthenticated Access' })
      );
    });

    // Switch to Assessment Report tab and change Report Template
    fireEvent.click(screen.getByText('Assessment Report'));
    const repSelect = await screen.findByLabelText('Report Template Selector');
    fireEvent.change(repSelect, { target: { value: 'tpl-rep-ad' } });

    await waitFor(() => {
      expect(generateMock).toHaveBeenCalledWith(
        expect.objectContaining({
          templateId: 'tpl-rep-ad',
        })
      );
    });
  });

  it('shows all engagement hosts with host tags under Engagement-wide (All Hosts) and filters No Host Assigned cleanly', async () => {
    const samplePng =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ZkAAAAASUVORK5CYII=';

    (window as unknown as { go: unknown }).go = {
      main: {
        App: {
          ListEngagements: async () => [
            { id: 'eng-1', name: 'ACME' },
            { id: 'eng-2', name: 'OTHER' },
          ],
          GetActiveEngagement: async () => ({ id: 'eng-1', name: 'ACME' }),
          ListFindings: async () => [
            {
              id: 'f-dc',
              engagementId: 'eng-1',
              hostId: 'h-dc',
              title: 'DC01 Kerberoasting',
              category: 'Active Directory',
              severity: 'high',
              status: 'draft',
              description: 'SPN roastable',
              createdAt: '2026-12-23T00:00:00Z',
              updatedAt: '2026-12-23T00:00:00Z',
            },
            {
              id: 'f-web',
              engagementId: 'eng-1',
              hostId: 'h-web',
              title: 'WEB01 SQLi',
              category: 'Web',
              severity: 'critical',
              status: 'confirmed',
              description: 'Union SQLi',
              createdAt: '2026-12-23T00:00:00Z',
              updatedAt: '2026-12-23T00:00:00Z',
            },
            {
              id: 'f-none',
              engagementId: 'eng-1',
              title: 'Engagement Policy Gap',
              category: 'Governance',
              severity: 'low',
              status: 'draft',
              description: 'No single host',
              createdAt: '2026-12-23T00:00:00Z',
              updatedAt: '2026-12-23T00:00:00Z',
            },
            {
              id: 'f-other',
              engagementId: 'eng-2',
              hostId: 'h-other',
              title: 'OTHER Engagement Finding',
              category: 'Web',
              severity: 'high',
              status: 'draft',
              description: 'Must remain isolated',
              createdAt: '2026-12-23T00:00:00Z',
              updatedAt: '2026-12-23T00:00:00Z',
            },
          ],
          GetFindingTemplates: async () => [],
          ListEvidence: async () => [
            {
              id: 'ev-dc',
              engagementId: 'eng-1',
              hostId: 'h-dc',
              title: 'DC01 Krb Ticket',
              category: 'Credentials',
              type: 'text',
              command: 'GetUserSPNs.py corp.local/user',
              content: '$krb5tgs$23$...',
              imageDataBase64: samplePng,
              imageMimeType: 'image/png',
              caption: 'Kerberoast screenshot',
              inReport: true,
              capturedAt: '2026-12-23T01:00:00Z',
            },
            {
              id: 'ev-web',
              engagementId: 'eng-1',
              hostId: 'h-web',
              title: 'WEB01 Response',
              category: 'Web',
              type: 'text',
              content: 'HTTP/1.1 200 OK',
              inReport: true,
              capturedAt: '2026-12-23T01:05:00Z',
            },
            {
              id: 'ev-none',
              engagementId: 'eng-1',
              title: 'Scope Document Note',
              category: 'Governance',
              type: 'text',
              content: 'General engagement note',
              inReport: true,
              capturedAt: '2026-12-23T01:10:00Z',
            },
            {
              id: 'ev-other',
              engagementId: 'eng-2',
              hostId: 'h-other',
              title: 'OTHER Evidence',
              category: 'Web',
              type: 'text',
              content: 'Should not leak',
              inReport: true,
              capturedAt: '2026-12-23T01:15:00Z',
            },
          ],
          GetEvidenceCategories: async () => ['Active Directory', 'Web', 'Credentials', 'Governance'],
          GetEvidenceTemplates: async () => [],
        },
      },
    };

    render(
      <EvidenceVaultModal
        isOpen
        onClose={() => {}}
        hosts={[
          { id: 'h-dc', label: 'DC01', address: '10.10.20.10', engagementId: 'eng-1' },
          { id: 'h-web', label: 'WEB01', address: '10.10.20.20', engagementId: 'eng-1' },
          { id: 'h-other', label: 'OTHER01', address: '192.168.1.99', engagementId: 'eng-2' },
        ]}
      />
    );

    // Findings tab — Engagement-wide (All Hosts) shows DC01, WEB01, and No Host, excluding OTHER engagement
    expect(await screen.findByText('DC01 Kerberoasting')).toBeInTheDocument();
    expect(screen.getByText('WEB01 SQLi')).toBeInTheDocument();
    expect(screen.getByText('Engagement Policy Gap')).toBeInTheDocument();
    expect(screen.queryByText('OTHER Engagement Finding')).not.toBeInTheDocument();
    expect(screen.getAllByText('DC01 (10.10.20.10)').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('WEB01 (10.10.20.20)').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('No Host')).toBeInTheDocument();

    const hostFilter = screen.getByLabelText('Filter by Host') as HTMLSelectElement;
    expect(hostFilter.value).toBe('all');
    expect(Array.from(hostFilter.options).map((o) => o.text)).not.toContain('OTHER01 (192.168.1.99)');

    // Filter to No Host Assigned
    fireEvent.change(hostFilter, { target: { value: 'no-host' } });
    expect(screen.queryByText('DC01 Kerberoasting')).not.toBeInTheDocument();
    expect(screen.queryByText('WEB01 SQLi')).not.toBeInTheDocument();
    expect(screen.getByText('Engagement Policy Gap')).toBeInTheDocument();

    // Filter to specific host WEB01
    fireEvent.change(hostFilter, { target: { value: 'h-web' } });
    expect(screen.queryByText('DC01 Kerberoasting')).not.toBeInTheDocument();
    expect(screen.getByText('WEB01 SQLi')).toBeInTheDocument();
    expect(screen.queryByText('Engagement Policy Gap')).not.toBeInTheDocument();

    // Switch back to Engagement-wide (All Hosts) and open Evidence Vault tab
    fireEvent.change(hostFilter, { target: { value: 'all' } });
    fireEvent.click(screen.getByRole('button', { name: /Evidence Vault/i }));

    expect(await screen.findByText('DC01 Krb Ticket')).toBeInTheDocument();
    expect(screen.getByText('WEB01 Response')).toBeInTheDocument();
    expect(screen.getByText('Scope Document Note')).toBeInTheDocument();
    expect(screen.queryByText('OTHER Evidence')).not.toBeInTheDocument();
    expect(screen.getByText('$ GetUserSPNs.py corp.local/user')).toBeInTheDocument();
    expect(screen.getByAltText('DC01 Krb Ticket')).toBeInTheDocument();
    expect(screen.getByText('Kerberoast screenshot')).toBeInTheDocument();

    // Filter Evidence Vault tab to No Host Assigned
    fireEvent.change(screen.getByLabelText('Filter by Host'), { target: { value: 'no-host' } });
    expect(screen.queryByText('DC01 Krb Ticket')).not.toBeInTheDocument();
    expect(screen.queryByText('WEB01 Response')).not.toBeInTheDocument();
    expect(screen.getByText('Scope Document Note')).toBeInTheDocument();
  });

  it('scopes attach dropdown strictly, isolates Tab 1 severity from Tab 2, shows engagement counts, and surfaces global/orphaned items', async () => {
    let activeEng: { id: string; name: string } | null = { id: 'eng-active', name: 'ACME' };

    (window as unknown as { go: unknown }).go = {
      main: {
        App: {
          ListEngagements: async () => [{ id: 'eng-active', name: 'ACME' }],
          GetActiveEngagement: async () => activeEng,
          SetActiveEngagement: async (id: string) => {
            activeEng = id === 'none' || !id ? null : { id: 'eng-active', name: 'ACME' };
          },
          ListFindings: async () => [
            {
              id: 'f-active',
              engagementId: 'eng-active',
              title: 'Active Finding',
              category: 'Web',
              severity: 'high',
              status: 'draft',
              description: 'Active finding desc',
              createdAt: '2026-12-23T00:00:00Z',
              updatedAt: '2026-12-23T00:00:00Z',
            },
            {
              id: 'f-orphan',
              engagementId: 'eng-deleted-old',
              title: 'Orphaned Old Finding',
              category: 'Web',
              severity: 'medium',
              status: 'draft',
              description: 'Left from deleted engagement',
              createdAt: '2026-12-23T00:00:00Z',
              updatedAt: '2026-12-23T00:00:00Z',
            },
          ],
          GetFindingTemplates: async () => [],
          ListEvidence: async () => [
            {
              id: 'ev-active',
              engagementId: 'eng-active',
              title: 'Active Info Evidence',
              category: 'Web',
              type: 'text',
              severity: 'info',
              content: 'Active evidence payload',
              inReport: true,
              capturedAt: '2026-12-23T01:00:00Z',
            },
            {
              id: 'ev-global-wifi',
              engagementId: '',
              title: 'Wi-Fi Security Posture Audit (sim-esp32)',
              category: 'Wireless',
              type: 'text',
              severity: 'info',
              content: 'Wi-Fi audit report',
              inReport: true,
              capturedAt: '2026-12-23T01:05:00Z',
            },
            {
              id: 'ev-orphan-signal',
              engagementId: 'eng-deleted-old',
              title: 'Signal Capture: Saleae Channel 0',
              category: 'Hardware & Signals',
              type: 'text',
              severity: 'info',
              content: 'Signal capture data',
              inReport: true,
              capturedAt: '2026-12-23T01:10:00Z',
            },
          ],
          GetEvidenceCategories: async () => ['Web', 'Wireless', 'Hardware & Signals'],
          GetEvidenceTemplates: async () => [],
        },
      },
    };

    render(
      <EvidenceVaultModal
        isOpen
        onClose={() => {}}
        hosts={[{ id: 'h-dc', label: 'DC01', address: '10.10.20.10', engagementId: 'eng-active' }]}
        activeHostId="h-dc"
      />
    );

    // Header engagement selector shows exact counts for active and Global/Orphaned scopes
    const engSelect = (await screen.findByLabelText('Active Engagement Filter')) as HTMLSelectElement;
    const optionTexts = Array.from(engSelect.options).map((o) => o.text);
    expect(optionTexts).toContain('No Engagement (Casual / Global) (1 finding · 2 ev)');
    expect(optionTexts).toContain('ACME (1 finding · 1 ev)');

    // Active engagement Attach Existing Evidence dropdown must NOT leak Global or Orphaned items
    fireEvent.click(await screen.findByRole('button', { name: /Edit Finding/i }));
    const attachSelect = screen.getByDisplayValue('-- Attach Existing Evidence from Vault --') as HTMLSelectElement;
    const attachOptions = Array.from(attachSelect.options).map((o) => o.text);
    expect(attachOptions.some((t) => t.includes('Active Info Evidence'))).toBe(true);
    expect(attachOptions.some((t) => t.includes('Wi-Fi Security Posture Audit'))).toBe(false);
    expect(attachOptions.some((t) => t.includes('Signal Capture: Saleae Channel 0'))).toBe(false);

    // Return to Findings list, set Severity filter = 'high', then switch to Evidence Vault tab:
    // Tab 1's severity filter must NOT hide 'info' evidence items on Tab 2!
    fireEvent.click(screen.getByRole('button', { name: /^Cancel$/i }));
    const sevSelect = screen.getByDisplayValue('All Severities') as HTMLSelectElement;
    fireEvent.change(sevSelect, { target: { value: 'high' } });
    fireEvent.click(screen.getByRole('button', { name: /Evidence Vault/i }));
    expect(await screen.findByText('Active Info Evidence')).toBeInTheDocument();

    // Switch to No Engagement (Casual / Global) -> surfaces BOTH Global & Orphaned items (and hides active)
    fireEvent.change(engSelect, { target: { value: '' } });
    expect(await screen.findByText('Wi-Fi Security Posture Audit (sim-esp32)')).toBeInTheDocument();
    expect(screen.getByText('Signal Capture: Saleae Channel 0')).toBeInTheDocument();
    expect(screen.queryByText('Active Info Evidence')).not.toBeInTheDocument();
    expect(screen.getByText('ORPHANED')).toBeInTheDocument();

    // Findings tab in Global mode surfaces the orphaned finding with ORPHANED badge
    fireEvent.click(screen.getByRole('button', { name: /Findings \(/i }));
    const tabFindingsSev = screen.getByDisplayValue('High') as HTMLSelectElement;
    fireEvent.change(tabFindingsSev, { target: { value: 'all' } });
    expect(await screen.findByText('Orphaned Old Finding')).toBeInTheDocument();
    expect(screen.queryByText('Active Finding')).not.toBeInTheDocument();
  });
});

