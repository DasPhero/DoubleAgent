import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { HexRunnerView } from './HexRunnerView';

describe('HexRunnerView (F-43)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('previews raw hex bytes, runs local binary without PTY, finds cyclic offset, and bridges to API tester & Raw TCP', async () => {
    const previewMock = vi.fn(async (expr: string) => ({
      byteCount: expr ? 24 : 0,
      hexCompact: '41'.repeat(16) + '0001feffefbeadde',
      hexDump: '00000000: 41 41 41 41 41 41 41 41  |AAAAAAAA|',
      base64: 'QUFB',
    }));
    const execLocalMock = vi.fn(async () => ({
      executionId: 'hex-1',
      targetType: 'local',
      inputByteCount: 24,
      inputHexPreview: '00000000: 41 41 ...',
      exitCode: 0,
      durationMs: 14,
      stdoutHexDump: '00000000: ca fe ba be  |....|',
      stdoutASCII: '\\xca\\xfe\\xba\\xbe',
      stdoutBase64: 'yv66vg==',
      stdoutBytes: 4,
      stderrHexDump: '',
      stderrASCII: '',
      stderrBytes: 0,
      truncated: false,
    }));
    const offsetMock = vi.fn(async () => 44);
    const sendTcpHexMock = vi.fn(async () => 24);
    const onSendToApiTester = vi.fn();

    (window as unknown as { go: unknown }).go = {
      main: {
        App: {
          PreviewHexPayload: previewMock,
          ExecuteHexLocal: execLocalMock,
          FindCyclicOffset: offsetMock,
          SendRawTcpHex: sendTcpHexMock,
        },
      },
    };

    render(
      <HexRunnerView
        activeEngagementId="eng-1"
        activeEngagementName="Acme"
        sshSessions={[{ id: 'ssh-1', label: 'root@10.0.0.5' }]}
        rawTcpSessions={[{ id: 'tcp-1', label: '10.0.0.5:4444' }]}
        onSendToApiTester={onSendToApiTester}
      />
    );

    fireEvent.change(screen.getByLabelText('Target Executable'), {
      target: { value: './vuln_bin' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Execute Raw Binary/i }));

    await waitFor(() => {
      expect(execLocalMock).toHaveBeenCalledTimes(1);
      expect(screen.getByLabelText('Execution Output').textContent).toContain('ca fe ba be');
    });

    // Switch output tab to Escaped ASCII
    fireEvent.click(screen.getByRole('button', { name: /Stdout ASCII/i }));
    expect(screen.getByLabelText('Execution Output').textContent).toContain('\\xca\\xfe\\xba\\xbe');

    // Cyclic offset finder
    fireEvent.click(screen.getByRole('button', { name: /Find Offset/i }));
    await waitFor(() => {
      expect(screen.getByText(/Exact cyclic offset: 44/i)).toBeInTheDocument();
    });

    // Bridge to Raw TCP & HTTP API Tester
    fireEvent.click(screen.getByRole('button', { name: /Send to Raw TCP/i }));
    await waitFor(() => {
      expect(sendTcpHexMock).toHaveBeenCalledWith('tcp-1', expect.any(String));
    });

    fireEvent.click(screen.getByRole('button', { name: /Send to API \(hex\)/i }));
    expect(onSendToApiTester).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Hex: vuln_bin',
        body: expect.stringContaining('41*16'),
      })
    );
  });

  it('generates bad-char arrays, updates in place on preset/exclusion changes, compares stdout, and excludes suspected bytes', async () => {
    const genBadCharMock = vi.fn(async (excludedExpr: string) => {
      const has0a = excludedExpr.includes('0a');
      const has0d = excludedExpr.includes('0d');
      const excludedHex = ['00', ...(has0a ? ['0a'] : []), ...(has0d ? ['0d'] : [])];
      return {
        startByte: 0,
        endByte: 255,
        excludedHex,
        byteCount: 256 - excludedHex.length,
        dslExpr: '\\x01\\x02\\x03',
        hexSpaced: '01 02 03',
        rawHex: '010203',
        excludedLabel: excludedHex.map((h) => `\\x${h}`).join(''),
      };
    });
    const compareBadCharMock = vi.fn(async () => ({
      expectedCount: 253,
      observedCount: 253,
      matchedCount: 252,
      clean: false,
      startOffset: 0,
      mismatches: [{ index: 12, expected: '20', observed: '00', kind: 'modified' as const }],
      suspectedHex: ['20'],
      summary: '1 suspected bad byte(s): \\x20 (matched 252/253)',
    }));
    const execLocalMock = vi.fn(async () => ({
      executionId: 'hex-2',
      targetType: 'local',
      inputByteCount: 253,
      inputHexPreview: '01 02 03',
      exitCode: 0,
      durationMs: 12,
      stdoutHexDump: '00000000: 0102 0304  |....|',
      stdoutASCII: '\\x01\\x02\\x03\\x04',
      stdoutBase64: 'AQIDBA==',
      stdoutBytes: 4,
      stderrHexDump: '',
      stderrASCII: '',
      stderrBytes: 0,
      truncated: false,
    }));

    (window as unknown as { go: unknown }).go = {
      main: {
        App: {
          PreviewHexPayload: vi.fn(async () => ({ byteCount: 253, hexCompact: '', hexDump: '', base64: '' })),
          GenerateBadCharArray: genBadCharMock,
          CompareBadCharOutput: compareBadCharMock,
          ExecuteHexLocal: execLocalMock,
        },
      },
    };

    render(
      <HexRunnerView
        activeEngagementId="eng-1"
        activeEngagementName="Acme"
        sshSessions={[]}
        rawTcpSessions={[]}
        onSendToApiTester={vi.fn()}
      />
    );

    // Toggle +0a 0d preset and insert into Chunk 1
    fireEvent.click(screen.getByRole('button', { name: '+0a 0d' }));
    expect(screen.getByLabelText('Excluded Bad Bytes')).toHaveValue('\\x00\\x0a\\x0d');

    fireEvent.click(screen.getByRole('button', { name: /Insert Byte Array/i }));
    await waitFor(() => {
      expect(screen.getByLabelText('Chunk 1 Payload')).toHaveValue(
        '41*16 \\x00\\x01\\xfe\\xff u32le(0xdeadbeef) badchars(\\x00\\x0a\\x0d)'
      );
    });

    // Execute binary to populate stdout, then compare From Stdout
    fireEvent.change(screen.getByLabelText('Target Executable'), {
      target: { value: './vuln_bin' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Execute Raw Binary/i }));
    await waitFor(() => {
      expect(execLocalMock).toHaveBeenCalledTimes(1);
    });

    fireEvent.click(screen.getByRole('button', { name: /From Stdout/i }));
    await waitFor(() => {
      expect(compareBadCharMock).toHaveBeenCalledWith('\\x00\\x0a\\x0d', '00000000: 0102 0304  |....|');
      expect(screen.getAllByText(/1 suspected bad byte\(s\): \\x20/i).length).toBeGreaterThanOrEqual(2);
      expect(screen.getByRole('button', { name: /Exclude All Suspected/i })).toBeInTheDocument();
    });

    // Exclude All Suspected updates exclusion input and Chunk 1 badchars(...) token in place
    fireEvent.click(screen.getByRole('button', { name: /Exclude All Suspected/i }));
    expect(screen.getByLabelText('Excluded Bad Bytes')).toHaveValue('\\x00\\x0a\\x0d\\x20');
    expect(screen.getByLabelText('Chunk 1 Payload')).toHaveValue(
      '41*16 \\x00\\x01\\xfe\\xff u32le(0xdeadbeef) badchars(\\x00\\x0a\\x0d\\x20)'
    );
  });
});
