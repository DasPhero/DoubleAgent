import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { ReportStudioView } from './ReportStudioView';

describe('ReportStudioView (F-18, F-30)', () => {
  afterEach(() => {
    cleanup();
    delete (window as unknown as { go?: unknown }).go;
  });

  it('starts on Evidence Inbox, bundles multi-evidence into a Finding with step reordering, handles timeline/cleanup, auto-drafts Overview, and previews HTML', async () => {
    const autoDraftMock = vi.fn(async () => ({
      id: 'draft-eng-1',
      engagementId: 'eng-1',
      overallRiskRating: 'CRITICAL',
      executiveSummary: 'Auto-generated summary for ACME.',
      updatedAt: '2026-12-23T02:00:00Z',
    }));
    const saveCleanupMock = vi.fn(async (item) => ({ ...item, id: item.id || 'cl-1' }));
    const promoteBundleMock = vi.fn(async (ids: string[]) => ({
      id: 'find-promoted',
      engagementId: 'eng-1',
      title: 'Admin Exposure Bundle',
      category: 'Web',
      severity: 'high',
      status: 'draft',
      description: 'Built from 2 evidences.',
      evidenceIds: ids,
      createdAt: '2026-12-23T02:00:00Z',
      updatedAt: '2026-12-23T02:00:00Z',
    }));
    const genReportMock = vi.fn(async (req: { format: string }) => ({
      format: req.format,
      fileName: 'ACME.html',
      content: '<!DOCTYPE html><html><body><p>Preview OK</p></body></html>',
      contentSha256: 'abc123def456abc123def456abc123def456abc123def456abc123def456abcd',
      findingsCount: 1,
      evidenceCount: 2,
      hostCount: 1,
      internalExcluded: 0,
    }));

    (window as unknown as { go: unknown }).go = {
      main: {
        App: {
          ListEngagements: async () => [{ id: 'eng-1', name: 'ACME', scope: '10.0.0.0/24', timeframe: '2026-12', isActive: true }],
          GetActiveEngagement: async () => ({ id: 'eng-1', name: 'ACME', scope: '10.0.0.0/24', timeframe: '2026-12', isActive: true }),
          ListFindings: async () => [],
          GetFindingTemplates: async () => [],
          ListEvidence: async () => [
            {
              id: 'ev-img-1',
              engagementId: 'eng-1',
              hostId: 'h-1',
              category: 'Web',
              title: 'Admin Screenshot Proof',
              type: 'image',
              command: 'curl -s https://web01/admin',
              contentFormat: 'code',
              content: 'HTTP/1.1 200 OK',
              imageDataBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ZkAAAAASUVORK5CYII=',
              imageMimeType: 'image/png',
              inReport: true,
              capturedAt: '2026-12-23T02:00:00Z',
            },
            {
              id: 'ev-prose-2',
              engagementId: 'eng-1',
              hostId: 'h-1',
              category: 'Web',
              title: 'Operator Observation',
              type: 'text',
              contentFormat: 'prose',
              content: 'No MFA prompt appeared on the admin dashboard.',
              inReport: true,
              capturedAt: '2026-12-23T02:01:00Z',
            },
          ],
          GetEvidenceCategories: async () => ['Web', 'Active Directory'],
          ListReportTemplates: async () => [{ id: 'tpl-1', name: 'Standard' }],
          GetReportDraft: async () => null,
          AutoDraftReportNarrative: autoDraftMock,
          EvaluateReportReadiness: async () => ({
            score: 75,
            ready: false,
            errorCount: 1,
            warningCount: 1,
            infoCount: 1,
            openCleanup: 1,
            draftFindings: 0,
            totalFindings: 0,
            totalEvidence: 2,
            unlinkedEvidenceCount: 2,
            issues: [
              {
                id: 'rd-1',
                severity: 'error',
                category: 'cleanup',
                title: 'Unreverted cleanup item: /tmp/test',
                detail: 'Remove temporary file before export.',
                targetType: 'cleanup',
                targetId: 'cl-1',
              },
            ],
          }),
          ListTimelineEntries: async () => [],
          ListCleanupItems: async () => [
            {
              id: 'cl-1',
              engagementId: 'eng-1',
              category: 'file',
              location: '/tmp/test',
              description: 'Uploaded test script',
              revertCommand: 'rm -f /tmp/test',
              status: 'open',
              createdAt: '2026-12-23T02:00:00Z',
            },
          ],
          SaveCleanupItem: saveCleanupMock,
          PromoteEvidencesToFinding: promoteBundleMock,
          GenerateEvidenceReport: genReportMock,
        },
      },
    };

    render(<ReportStudioView hosts={[{ id: 'h-1', label: 'WEB01', address: '10.0.0.10' }]} activeHostId="h-1" />);

    // Defaults to 1 · EVIDENCE INBOX with both items visible and host filter/tags
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /1 · EVIDENCE INBOX \(2 NEW\)/i })).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByText(/Admin Screenshot Proof/)).toBeInTheDocument();
      expect(screen.getByText(/Operator Observation/)).toBeInTheDocument();
    });
    const inboxHostFilter = screen.getByLabelText('Filter Inbox by Host') as HTMLSelectElement;
    expect(inboxHostFilter.value).toBe('all');
    expect(inboxHostFilter.options[0].text).toBe('Engagement-wide (All Hosts)');
    expect(screen.getAllByText('WEB01 (10.0.0.10)').length).toBeGreaterThanOrEqual(2);

    // Multi-select both evidences & build a single Finding
    fireEvent.click(screen.getByLabelText('Select evidence Admin Screenshot Proof'));
    fireEvent.click(screen.getByLabelText('Select evidence Operator Observation'));
    fireEvent.click(await screen.findByRole('button', { name: /Build Finding from Selected \(2\)/i }));
    await waitFor(() => {
      expect(promoteBundleMock).toHaveBeenCalledWith(['ev-img-1', 'ev-prose-2'], '');
      expect(screen.getByDisplayValue('Admin Exposure Bundle')).toBeInTheDocument();
    });

    // Reorder steps inside Finding editor
    expect(screen.getByText('#1')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Move Operator Observation up'));
    const chipTitles = Array.from(document.querySelectorAll('.report-studio-proof-chip-meta strong')).map((el) => el.textContent);
    expect(chipTitles).toEqual(['Operator Observation', 'Admin Screenshot Proof']);

    // Switch to 3 · TIMELINE & CLEANUP -> shows mirrored evidence + revert cleanup
    fireEvent.click(screen.getByRole('tab', { name: /3 · TIMELINE & CLEANUP/i }));
    await waitFor(() => {
      expect(screen.getAllByText('UNPINNED').length).toBe(2);
    });
    const revertBtn = await screen.findByRole('button', { name: /Mark Reverted/i });
    fireEvent.click(revertBtn);
    await waitFor(() => {
      expect(saveCleanupMock).toHaveBeenCalledWith(expect.objectContaining({ id: 'cl-1', status: 'reverted' }));
    });

    // Switch to 4 · OVERVIEW & NARRATIVE -> Readiness & Auto-Draft
    fireEvent.click(screen.getByRole('tab', { name: /4 · OVERVIEW & NARRATIVE/i }));
    await waitFor(() => {
      expect(screen.getByText(/75% READY/)).toBeInTheDocument();
      expect(screen.getByText(/Unreverted cleanup item: \/tmp\/test/)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Auto-Draft/i }));
    await waitFor(() => {
      expect(autoDraftMock).toHaveBeenCalledWith('eng-1', '');
      expect(screen.getByDisplayValue('Auto-generated summary for ACME.')).toBeInTheDocument();
    });

    // Switch to 5 · PREVIEW & EXPORT -> HTML5 sandboxed preview
    fireEvent.click(screen.getByRole('tab', { name: /5 · PREVIEW & EXPORT/i }));
    fireEvent.click(await screen.findByRole('button', { name: /HTML5 \/ Print-to-PDF/i }));
    await waitFor(() => {
      const iframe = screen.getByTitle('Report Studio HTML Preview');
      expect(iframe).toHaveAttribute('sandbox', '');
      expect(iframe.getAttribute('srcDoc') || iframe.getAttribute('srcdoc')).toContain('Preview OK');
    });
  });

  it('surfaces global and orphaned evidence in Global / No Engagement mode without leaking active engagements', async () => {
    (window as unknown as { go: unknown }).go = {
      main: {
        App: {
          ListEngagements: async () => [{ id: 'eng-live', name: 'Live Client', isActive: false }],
          GetActiveEngagement: async () => null,
          ListFindings: async () => [],
          GetFindingTemplates: async () => [],
          ListEvidence: async () => [
            {
              id: 'ev-live',
              engagementId: 'eng-live',
              category: 'Web',
              title: 'Live Client Evidence',
              type: 'text',
              content: 'Secret client proof',
              inReport: true,
              capturedAt: '2026-12-23T01:00:00Z',
            },
            {
              id: 'ev-global',
              engagementId: '',
              category: 'Wireless',
              title: 'Global Wi-Fi Audit',
              type: 'text',
              content: 'Global audit',
              inReport: true,
              capturedAt: '2026-12-23T01:05:00Z',
            },
            {
              id: 'ev-orphan',
              engagementId: 'eng-deleted-old',
              category: 'Hardware & Signals',
              title: 'Orphaned Signal Capture',
              type: 'text',
              content: 'From deleted engagement',
              inReport: true,
              capturedAt: '2026-12-23T01:10:00Z',
            },
          ],
          GetEvidenceCategories: async () => ['Web', 'Wireless', 'Hardware & Signals'],
          ListReportTemplates: async () => [],
          GetReportDraft: async () => null,
          EvaluateReportReadiness: async () => null,
          ListTimelineEntries: async () => [],
          ListCleanupItems: async () => [],
        },
      },
    };

    render(<ReportStudioView hosts={[]} />);

    expect(await screen.findByText(/Global Wi-Fi Audit/)).toBeInTheDocument();
    expect(screen.getByText(/Orphaned Signal Capture/)).toBeInTheDocument();
    expect(screen.queryByText(/Live Client Evidence/)).not.toBeInTheDocument();
    expect(screen.getByText('ORPHANED')).toBeInTheDocument();

    const engSelect = screen.getByLabelText('Report Studio Engagement') as HTMLSelectElement;
    expect(Array.from(engSelect.options).map((o) => o.text)).toContain('Global / No Engagement (2 ev)');
    expect(Array.from(engSelect.options).map((o) => o.text)).toContain('Live Client (1 ev)');

    // Quick Capture header uses horizontal action container
    expect(document.querySelector('.report-studio-capture-head .report-studio-capture-actions')).toBeTruthy();

    // Branding color preset in Stage 4 flows into GenerateEvidenceReport
    fireEvent.click(screen.getByRole('tab', { name: /4 · OVERVIEW & NARRATIVE/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Crimson Red/i }));
    expect(screen.getByLabelText('Brand Primary Hex')).toHaveValue('#1F1218');
    expect(screen.getByLabelText('Brand Accent Hex')).toHaveValue('#DC2626');
  });

  it('opens the Edit Evidence Item modal on Edit and uploads logos via SelectImageFileForVault', async () => {
    const tinyPngB64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ZkAAAAASUVORK5CYII=';
    const saveEvidenceMock = vi.fn(async () => undefined);
    const saveDraftMock = vi.fn(async (d) => d);
    const pickImageMock = vi.fn(async () => ({
      base64: tinyPngB64,
      mimeType: 'image/png',
      width: 24,
      height: 16,
      fileName: 'company-logo.png',
    }));

    (window as unknown as { go: unknown }).go = {
      main: {
        App: {
          ListEngagements: async () => [{ id: 'eng-1', name: 'ACME', scope: '10.0.0.0/24', isActive: true }],
          GetActiveEngagement: async () => ({ id: 'eng-1', name: 'ACME', scope: '10.0.0.0/24', isActive: true }),
          ListFindings: async () => [],
          GetFindingTemplates: async () => [],
          ListEvidence: async () => [
            {
              id: 'ev-edit-1',
              engagementId: 'eng-1',
              hostId: 'h-1',
              category: 'Web',
              title: 'Sudo Proof',
              type: 'text',
              command: 'sudo -l',
              contentFormat: 'code',
              codeLanguage: 'bash',
              content: '(ALL) NOPASSWD: /usr/bin/id',
              severity: 'high',
              inReport: true,
              capturedAt: '2026-12-23T02:00:00Z',
            },
          ],
          SaveEvidence: saveEvidenceMock,
          GetEvidenceCategories: async () => ['Web', 'Privilege Escalation'],
          ListReportTemplates: async () => [],
          GetReportDraft: async () => null,
          SaveReportDraft: saveDraftMock,
          EvaluateReportReadiness: async () => null,
          ListTimelineEntries: async () => [],
          ListCleanupItems: async () => [],
          SelectImageFileForVault: pickImageMock,
        },
      },
    };

    render(<ReportStudioView hosts={[{ id: 'h-1', label: 'WEB01', address: '10.0.0.10' }]} activeHostId="h-1" />);

    expect(await screen.findByText('Sudo Proof')).toBeInTheDocument();

    // Clicking Edit opens the dedicated Edit Evidence Item modal pre-filled with the record
    fireEvent.click(screen.getByRole('button', { name: /^Edit$/i }));
    const editDialog = await screen.findByRole('dialog', { name: /Edit Evidence Item/i });
    expect(editDialog).toBeInTheDocument();
    const titleInput = screen.getByDisplayValue('Sudo Proof');
    expect(screen.getByDisplayValue('sudo -l')).toBeInTheDocument();
    expect(screen.getByDisplayValue('(ALL) NOPASSWD: /usr/bin/id')).toBeInTheDocument();

    fireEvent.change(titleInput, { target: { value: 'Updated Sudo Proof' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Changes/i }));

    await waitFor(() => {
      expect(saveEvidenceMock).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'ev-edit-1',
          title: 'Updated Sudo Proof',
          command: 'sudo -l',
          contentFormat: 'code',
          codeLanguage: 'bash',
        })
      );
      expect(screen.queryByRole('dialog', { name: /Edit Evidence Item/i })).not.toBeInTheDocument();
    });

    // Stage 4 Upload Logo invokes native SelectImageFileForVault and persists on Save Draft
    fireEvent.click(screen.getByRole('tab', { name: /4 · OVERVIEW & NARRATIVE/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Upload Logo/i }));

    await waitFor(() => {
      expect(pickImageMock).toHaveBeenCalledWith('Select Report Logo');
      expect(screen.getByAltText('Report logo preview')).toBeInTheDocument();
      expect(screen.getByText('24x16 px')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Save Draft/i }));
    await waitFor(() => {
      expect(saveDraftMock).toHaveBeenCalledWith(
        expect.objectContaining({
          logoBase64: tinyPngB64,
          logoMimeType: 'image/png',
          logoWidth: 24,
          logoHeight: 16,
        })
      );
    });
  });
});
