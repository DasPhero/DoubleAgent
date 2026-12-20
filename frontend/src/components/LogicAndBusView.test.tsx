import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { LogicAndBusView } from './LogicAndBusView';
import type { DeckDeviceInfo } from '../types/cyberdeck';

const deck: DeckDeviceInfo = { connected: true, boardId: 'pico', slotCapacity: 6, captureActive: false };

afterEach(() => {
  delete (window as unknown as { go?: unknown }).go;
});

describe('F-50 1-Wire ROM scanner', () => {
  it('calls the bound scan and lists ROMs with their CRC state', async () => {
    const scan = vi.fn().mockResolvedValue({
      pin: 14,
      scannedAt: '2026-12-19T00:00:00Z',
      devices: [
        { romHex: '021CB801000000A2', familyCode: 2, familyHex: '0x02', serialHex: '00000001B81C', knownDevice: 'DS1991 MultiKey iButton', crcOk: true },
        { romHex: '28FF4C6091160400', familyCode: 40, familyHex: '0x28', serialHex: '04169160 4CFF', knownDevice: 'DS18B20 temperature sensor', crcOk: false },
      ],
    });
    (window as unknown as { go: unknown }).go = { main: { App: { RunCyberdeckOneWireScan: scan } } };

    render(<LogicAndBusView deckStatus={deck} section="bus" />);
    fireEvent.click(screen.getByRole('button', { name: /SEARCH ROM/i }));

    await waitFor(() => expect(scan).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/00000001B81C · CRC OK/)).toBeTruthy();
    expect(screen.getByText(/CRC ERROR/)).toBeTruthy();
    expect(screen.getByText(/1 with CRC errors/)).toBeTruthy();
  });
});
