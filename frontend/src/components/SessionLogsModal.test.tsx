import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SessionLogsModal } from './SessionLogsModal';
import type { SessionLogRecord } from '../types/sessionLog';

const sampleLog: SessionLogRecord = {
  id: 'log-1',
  sessionId: 'serial-1',
  hostId: '',
  hostLabel: 'Serial Dump',
  startedAt: '2026-12-27 20:00:00 UTC',
  filePath: '/tmp/serial-dump.log',
  byteCount: 1230000,
  lineCount: 12300,
  active: false,
};

describe('SessionLogsModal performance and virtualization (F-21)', () => {
  it('does not reload log content when parent re-renders with a new onReadLog reference, and reloads on Refresh (F-21)', async () => {
    const readSpy = vi.fn<(logId: string) => Promise<string>>(
      async () => '[2026-12-27 20:00:00.000] hello world'
    );
    const refreshSpy = vi.fn(async () => {});
    const deleteSpy = vi.fn(async () => {});
    const closeSpy = vi.fn();

    const { rerender } = render(
      <SessionLogsModal
        logs={[sampleLog]}
        onRefreshLogs={refreshSpy}
        onReadLog={(id) => readSpy(id)}
        onDeleteLog={deleteSpy}
        onClose={closeSpy}
      />
    );

    expect(await screen.findByText(/hello world/)).toBeInTheDocument();
    expect(readSpy).toHaveBeenCalledTimes(1);

    // Rerender with brand-new function identities simulating unrelated parent renders.
    rerender(
      <SessionLogsModal
        logs={[sampleLog]}
        onRefreshLogs={async () => {}}
        onReadLog={(id) => readSpy(id)}
        onDeleteLog={async () => {}}
        onClose={() => {}}
      />
    );
    await waitFor(() => {
      expect(readSpy).toHaveBeenCalledTimes(1);
    });

    // Clicking Refresh explicitly reloads both the list and selected transcript.
    fireEvent.click(screen.getByRole('button', { name: 'Refresh Session Logs' }));
    await waitFor(() => {
      expect(readSpy).toHaveBeenCalledTimes(2);
    });
  });

  it('virtualizes large 12,300-line transcripts with bounded DOM nodes, Top/Bottom navigation, filtering, and full copy (F-21)', async () => {
    const lines = Array.from({ length: 12300 }, (_, i) => `line-${String(i).padStart(5, '0')}`);
    const fullContent = lines.join('\n');
    const readSpy = vi.fn(async () => fullContent);
    const writeText = vi.fn(async () => {});
    const prevClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');

    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    try {
      const { container } = render(
        <SessionLogsModal
          logs={[sampleLog]}
          onRefreshLogs={async () => {}}
          onReadLog={readSpy}
          onDeleteLog={async () => {}}
          onClose={() => {}}
        />
      );

      expect(await screen.findByText('12,300 lines')).toBeInTheDocument();
      const initialNodes = container.querySelectorAll('.session-log-line').length;
      expect(initialNodes).toBeGreaterThan(0);
      expect(initialNodes).toBeLessThan(200);
      expect(screen.getByText('line-00000')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Scroll Transcript to Bottom' }));
      expect(await screen.findByText('line-12299')).toBeInTheDocument();
      expect(container.querySelectorAll('.session-log-line').length).toBeLessThan(200);

      fireEvent.click(screen.getByRole('button', { name: 'Scroll Transcript to Top' }));
      expect(await screen.findByText('line-00000')).toBeInTheDocument();

      const filterInput = screen.getByLabelText('Search in Transcript');
      fireEvent.change(filterInput, { target: { value: 'line-12295' } });
      expect(await screen.findByText('1 / 12,300 matching lines')).toBeInTheDocument();
      expect(screen.getByText('line-12295')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /Copy/i }));
      await waitFor(() => {
        expect(writeText).toHaveBeenCalledWith(fullContent);
      });
    } finally {
      if (prevClipboard) {
        Object.defineProperty(navigator, 'clipboard', prevClipboard);
      } else {
        delete (navigator as { clipboard?: unknown }).clipboard;
      }
    }
  });
});
