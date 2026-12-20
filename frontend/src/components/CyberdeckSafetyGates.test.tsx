import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { WirelessAuditView } from './WirelessAuditView';
import { SignalForgeView } from './SignalForgeView';
import { RfidNfcView } from './RfidNfcView';
import type { DeckDeviceInfo } from '../types/cyberdeck';

// F-50: transmit / write actions must stay disabled until confirmed, pass the
// confirmation to Go, fire once, and need a fresh confirmation afterwards.

const deck = (modules: string[]): DeckDeviceInfo => ({
  connected: true,
  boardId: 'esp32',
  slotCapacity: 8,
  captureActive: false,
  modules,
});

function bindApi(api: Record<string, unknown>) {
  (window as unknown as { go: unknown }).go = { main: { App: api } };
}

afterEach(() => {
  delete (window as unknown as { go?: unknown }).go;
});

describe('F-50 safety gates', () => {
  it('Wi-Fi deauth: gated, confirmation forwarded, single use, reset on target change', async () => {
    const deauth = vi.fn().mockResolvedValue({ bssid: 'AA:BB:CC:DD:EE:FF', channel: 6, framesSent: 16, broadcast: true });
    bindApi({ RunCyberdeckWifiDeauth: deauth });
    render(<WirelessAuditView deckStatus={deck(['wifi'])} />);

    fireEvent.change(screen.getByLabelText('Target BSSID'), { target: { value: 'AA:BB:CC:DD:EE:FF' } });
    const run = screen.getByRole('button', { name: /RUN DEAUTH/i });
    const confirm = screen.getByRole('checkbox', { name: /authorized to deauthenticate/i });
    expect(run).toBeDisabled();

    fireEvent.click(confirm);
    expect(run).toBeEnabled();
    fireEvent.click(run);

    await waitFor(() => expect(deauth).toHaveBeenCalledTimes(1));
    expect(deauth).toHaveBeenCalledWith(expect.objectContaining({ bssid: 'AA:BB:CC:DD:EE:FF', confirmDeauth: true }));
    await waitFor(() => expect(confirm).not.toBeChecked());
    expect(run).toBeDisabled();

    fireEvent.click(confirm);
    expect(run).toBeEnabled();
    fireEvent.change(screen.getByLabelText('Target BSSID'), { target: { value: '11:22:33:44:55:66' } });
    expect(confirm).not.toBeChecked();
    expect(run).toBeDisabled();
  });

  it('USB-HID macro: needs arming, runs once per arm', async () => {
    const hid = vi.fn().mockResolvedValue(undefined);
    bindApi({ ExecuteCyberdeckHidMacro: hid });
    render(
      <SignalForgeView
        deckStatus={deck(['hid'])}
        onSignalForged={vi.fn()}
        onReplayCapture={vi.fn()}
        onSaveAsQuickhack={vi.fn()}
        onOpenRfidMagic={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('tab', { name: /USB-HID DUCKYSCRIPT/i }));
    const run = screen.getByRole('button', { name: /RUN HID MACRO/i });
    const arm = screen.getByRole('checkbox', { name: /ARM USB-HID keystrokes/i });
    expect(run).toBeDisabled();

    fireEvent.click(arm);
    fireEvent.click(run);
    fireEvent.click(run); // double click must not inject twice

    await waitFor(() => expect(hid).toHaveBeenCalledTimes(1));
    expect(hid).toHaveBeenCalledWith(expect.objectContaining({ confirmArmed: true }));
    await waitFor(() => expect(arm).not.toBeChecked());
    expect(run).toBeDisabled();
  });

  it('Magic card block 0 write: gated and disarmed after the write', async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    bindApi({ WriteCyberdeckMifareMagic: write });
    render(<RfidNfcView deckStatus={deck(['nfc', 'rfid'])} />);

    const submit = screen.getByRole('button', { name: /WRITE MAGIC CARD BLOCK 0/i });
    const confirm = screen.getByRole('checkbox', { name: /Confirm Magic Card Block 0 write/i });
    expect(submit).toBeDisabled();

    fireEvent.click(confirm);
    fireEvent.click(submit);

    await waitFor(() => expect(write).toHaveBeenCalledTimes(1));
    expect(write).toHaveBeenCalledWith(expect.objectContaining({ confirmWrite: true, magicType: 'gen2_cuid' }));
    await waitFor(() => expect(confirm).not.toBeChecked());
    expect(submit).toBeDisabled();
  });
});
