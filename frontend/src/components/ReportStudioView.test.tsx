import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { ReportStudioView } from './ReportStudioView';

describe('ReportStudioView (F-18, F-30)', () => {
  afterEach(() => {
    cleanup();
    delete (window as unknown as { go?: unknown }).go;
  });

  it('displays readiness audit, auto-drafts executive summary, manages timeline/cleanup, promotes evidence, and previews HTML report', async () => {
    const autoDraftMock = vi.fn(async () => ({
      id: 'draft-eng-1',
      engagementId: 'eng-1',
      overallRiskRating: 'CRITICAL',
      executiveSummary: 'Auto-generated summary for ACME.',
      updatedAt: '2026-12-23T02:00:00Z',
    }));
    const saveCleanupMock = vi.fn(async (item) => ({ ...item, id: item.id || 'cl-1' }));
    const promoteMock = vi.fn(async () => ({
      id: 'find-promoted',
      engagementId: 'eng-1',
      title: 'Admin Screenshot Proof',
      category: 'Web',
      severity: 'high',
      status: 'draft',
      description: 'Observed via screenshot evidence.',
      evidenceIds: ['ev-img-1'],
      createdAt: '2026-12-23T02:00:00Z',
      updatedAt: '2026-12-23T02:00:00Z',
    }));
    const genReportMock = vi.fn(async (req: { format: string }) => ({
      format: req.format,
      fileName: 'ACME.html',
      content: '<!DOCTYPE html><html><body><p>Preview OK</p></body></html>',
      contentSha256: 'abc123def456abc123def456abc123def456abc123def456abc123def456abcd',
      findingsCount: 1,
      evidenceCount: 1,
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
              category: 'Web',
              title: 'Admin Screenshot Proof',
              type: 'image',
              content: '',
              imageDataBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ZkAAAAASUVORK5CYII=',
              imageMimeType: 'image/png',
              inReport: true,
              capturedAt: '2026-12-23T02:00:00Z',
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
            totalEvidence: 1,
            unlinkedEvidenceCount: 1,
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
          PromoteEvidenceToFinding: promoteMock,
          GenerateEvidenceReport: genReportMock,
        },
      },
    };

    render(<ReportStudioView hosts={[{ id: 'h-1', label: 'WEB01', address: '10.0.0.10' }]} activeHostId="h-1" />);

    await waitFor(() => {
      expect(screen.getByText(/75% READY/)).toBeInTheDocument();
      expect(screen.getByText(/Unreverted cleanup item: \/tmp\/test/)).toBeInTheDocument();
    });

    // Auto-Draft narrative
    fireEvent.click(screen.getByRole('button', { name: /Auto-Draft/i }));
    await waitFor(() => {
      expect(autoDraftMock).toHaveBeenCalledWith('eng-1', '');
      expect(screen.getByDisplayValue('Auto-generated summary for ACME.')).toBeInTheDocument();
    });

    // Jump to cleanup via readiness issue & mark reverted
    fireEvent.click(screen.getByText(/Unreverted cleanup item: \/tmp\/test/));
    const revertBtn = await screen.findByRole('button', { name: /Mark Reverted/i });
    fireEvent.click(revertBtn);
    await waitFor(() => {
      expect(saveCleanupMock).toHaveBeenCalledWith(expect.objectContaining({ id: 'cl-1', status: 'reverted' }));
    });

    // Switch to Evidence & promote screenshot to Finding
    fireEvent.click(screen.getByRole('tab', { name: /EVIDENCE/i }));
    const promoteBtn = await screen.findByRole('button', { name: /Promote to Finding/i });
    fireEvent.click(promoteBtn);
    await waitFor(() => {
      expect(promoteMock).toHaveBeenCalledWith('ev-img-1', '');
      expect(screen.getByDisplayValue('Admin Screenshot Proof')).toBeInTheDocument();
    });

    // Switch to Preview & Export -> HTML5 sandboxed preview
    fireEvent.click(screen.getByRole('tab', { name: /PREVIEW & EXPORT/i }));
    fireEvent.click(await screen.findByRole('button', { name: /HTML5 \/ Print-to-PDF/i }));
    await waitFor(() => {
      const iframe = screen.getByTitle('Report Studio HTML Preview');
      expect(iframe).toHaveAttribute('sandbox', '');
      expect(iframe.getAttribute('srcDoc') || iframe.getAttribute('srcdoc')).toContain('Preview OK');
    });
  });
});
