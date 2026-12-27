import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { SignalAnalyzerView } from './SignalAnalyzerView';

describe('SignalAnalyzerView UART feeds (F-23)', () => {
  it('captures repeated identical TX chunks via monotonic txFeedChunks without dropping or duplicating', () => {
    const { rerender } = render(
      <SignalAnalyzerView
        mode="uart"
        port="COM4"
        baudRate={115200}
        dtr={true}
        rts={true}
        rxFeedChunks={[]}
        txFeedChunks={[{ seq: 1, data: 'a' }]}
      />
    );
    expect(screen.getByText('Captured: 1 pkts (RX 0 / TX 1)')).toBeInTheDocument();

    // Repeated identical character with incremented seq must be recorded again.
    rerender(
      <SignalAnalyzerView
        mode="uart"
        port="COM4"
        baudRate={115200}
        dtr={true}
        rts={true}
        rxFeedChunks={[]}
        txFeedChunks={[
          { seq: 1, data: 'a' },
          { seq: 2, data: 'a' },
        ]}
      />
    );
    expect(screen.getByText('Captured: 2 pkts (RX 0 / TX 2)')).toBeInTheDocument();

    // Unrelated prop updates must not duplicate existing chunks.
    rerender(
      <SignalAnalyzerView
        mode="uart"
        port="COM4"
        baudRate={9600}
        dtr={false}
        rts={true}
        rxFeedChunks={[{ seq: 3, data: 'OK' }]}
        txFeedChunks={[
          { seq: 1, data: 'a' },
          { seq: 2, data: 'a' },
        ]}
      />
    );
    expect(screen.getByText('Captured: 4 pkts (RX 2 / TX 2)')).toBeInTheDocument();

    // Clear resets buffer and counts without re-ingesting old chunks on rerender.
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.getByText('Captured: 0 pkts (RX 0 / TX 0)')).toBeInTheDocument();

    rerender(
      <SignalAnalyzerView
        mode="uart"
        port="COM4"
        baudRate={9600}
        dtr={true}
        rts={true}
        rxFeedChunks={[{ seq: 3, data: 'OK' }]}
        txFeedChunks={[
          { seq: 1, data: 'a' },
          { seq: 2, data: 'a' },
        ]}
      />
    );
    expect(screen.getByText('Captured: 0 pkts (RX 0 / TX 0)')).toBeInTheDocument();
  });

  it('supports txDataFeed + txDataSeq fallback for repeated identical TX strings', () => {
    const { rerender } = render(
      <SignalAnalyzerView mode="uart" port="COM4" baudRate={115200} txDataFeed="x" txDataSeq={1} />
    );
    expect(screen.getByText('Captured: 1 pkts (RX 0 / TX 1)')).toBeInTheDocument();

    rerender(
      <SignalAnalyzerView mode="uart" port="COM4" baudRate={115200} txDataFeed="x" txDataSeq={2} />
    );
    expect(screen.getByText('Captured: 2 pkts (RX 0 / TX 2)')).toBeInTheDocument();
  });
});
