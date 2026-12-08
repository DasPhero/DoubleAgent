import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ensureRemoteDaemonProxyInstalled,
  getLocalDaemonControlApi,
  setRemoteDaemonProxyEnabled,
} from './remoteDaemonBridge';

describe('remoteDaemonBridge Proxy (F-49)', () => {
  afterEach(() => {
    setRemoteDaemonProxyEnabled(false);
    delete (window as unknown as { go?: unknown }).go;
  });

  it('routes non-local App methods through InvokeRemoteDaemonRPC when attached and keeps local-only methods local', async () => {
    const localGetVault = vi.fn().mockResolvedValue({ hosts: [{ id: 'local-1' }] });
    const localReadClipboard = vi.fn().mockResolvedValue('laptop-clip');
    const invokeRPC = vi.fn().mockResolvedValue(JSON.stringify({ hosts: [{ id: 'remote-1' }] }));

    (window as unknown as { go: unknown }).go = {
      main: {
        App: {
          GetVaultSummary: localGetVault,
          ReadClipboard: localReadClipboard,
          InvokeRemoteDaemonRPC: invokeRPC,
        },
      },
    };

    ensureRemoteDaemonProxyInstalled();

    // Local mode: calls local method directly
    const winApp = (window as unknown as {
      go: { main: { App: { GetVaultSummary: () => Promise<unknown>; ReadClipboard: () => Promise<string> } } };
    }).go.main.App;

    const localRes = await winApp.GetVaultSummary();
    expect(localRes).toEqual({ hosts: [{ id: 'local-1' }] });
    expect(invokeRPC).not.toHaveBeenCalled();

    // Attached remote daemon mode: proxies GetVaultSummary via Go InvokeRemoteDaemonRPC
    setRemoteDaemonProxyEnabled(true);
    const remoteRes = await winApp.GetVaultSummary();
    expect(remoteRes).toEqual({ hosts: [{ id: 'remote-1' }] });
    expect(invokeRPC).toHaveBeenCalledWith('GetVaultSummary', '[]');

    // Local-only methods (e.g. ReadClipboard) remain local even when attached
    const clip = await winApp.ReadClipboard();
    expect(clip).toBe('laptop-clip');
    expect(localReadClipboard).toHaveBeenCalledTimes(1);

    // Local daemon control API remains unwrapped
    expect(getLocalDaemonControlApi()?.InvokeRemoteDaemonRPC).toBe(invokeRPC);
  });
});
