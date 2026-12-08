import type { LocalDaemonControlApi } from './types/remoteDaemon';

// Methods that ALWAYS stay bound to the local thin-client workstation Go process (F-49).
const LOCAL_ONLY_METHODS = new Set<string>([
  'GetRemoteDaemonStatus',
  'ListLocalDaemonSshTargets',
  'AttachRemoteDaemonSSH',
  'AttachRemoteDaemonTLS',
  'DetachRemoteDaemon',
  'StopRemoteDaemon',
  'InvokeRemoteDaemonRPC',
  'StartRemoteDaemonTunnel',
  'StopRemoteDaemonTunnel',
  'ListRemoteDaemonTunnels',
  'DownloadRemoteDaemonFile',
  'UploadLocalFileToRemoteDaemon',
  'ReadClipboard',
  'IsRemoteDisplayEnvironment',
]);

type RawAppObject = Record<string, (...args: unknown[]) => Promise<unknown>> & LocalDaemonControlApi;

interface WailsWindow {
  go?: {
    main?: {
      App?: RawAppObject;
    };
  };
}

const RAW_APP_SYMBOL = Symbol('doubleagent_raw_app');

let proxyEnabled = false;
let rawAppRef: RawAppObject | null = null;
let installedProxyRef: RawAppObject | null = null;

function getWailsWindow(): WailsWindow {
  return window as unknown as WailsWindow;
}

function unwrapRawApp(app: RawAppObject | undefined): RawAppObject | null {
  if (!app) return null;
  const hidden = (app as unknown as Record<symbol, RawAppObject | undefined>)[RAW_APP_SYMBOL];
  return hidden || app;
}

/**
 * Installs a transparent Proxy on window.go.main.App so that when Remote Daemon Mode is
 * enabled, every non-local backend call across the entire React UI is routed through the
 * single bound Go method InvokeRemoteDaemonRPC(method, argsJSON) without ever exposing
 * network sockets or secrets to the WebView (Golden Rule 2, F-49).
 */
export function ensureRemoteDaemonProxyInstalled(): void {
  if (typeof window === 'undefined') return;
  const win = getWailsWindow();
  const current = win.go?.main?.App;
  if (!current) return;

  // If already our active proxy, keep it.
  if (current === installedProxyRef) {
    return;
  }

  const raw = unwrapRawApp(current);
  if (!raw) return;
  rawAppRef = raw;

  const proxy = new Proxy(raw, {
    get(target, prop, receiver) {
      if (prop === RAW_APP_SYMBOL) {
        return target;
      }
      if (typeof prop !== 'string') {
        return Reflect.get(target, prop, receiver);
      }
      if (!proxyEnabled || LOCAL_ONLY_METHODS.has(prop)) {
        const val = Reflect.get(target, prop, receiver);
        return typeof val === 'function' ? val.bind(target) : val;
      }
      // Route all non-local App methods through local Go InvokeRemoteDaemonRPC.
      return async (...args: unknown[]) => {
        if (!target.InvokeRemoteDaemonRPC) {
          throw new Error('InvokeRemoteDaemonRPC binding unavailable');
        }
        const argsJSON = JSON.stringify(args.map((a) => (a === undefined ? null : a)));
        const rawJSON = await target.InvokeRemoteDaemonRPC(prop, argsJSON);
        if (!rawJSON || rawJSON === 'null') {
          return undefined;
        }
        return JSON.parse(rawJSON);
      };
    },
  });

  installedProxyRef = proxy;
  if (win.go?.main) {
    win.go.main.App = proxy;
  }
}

export function setRemoteDaemonProxyEnabled(enabled: boolean): void {
  proxyEnabled = enabled;
  ensureRemoteDaemonProxyInstalled();
}

export function isRemoteDaemonProxyEnabled(): boolean {
  return proxyEnabled;
}

/**
 * Returns the unwrapped local workstation Go bindings for Remote Daemon lifecycle & tunnel controls.
 */
export function getLocalDaemonControlApi(): LocalDaemonControlApi | undefined {
  if (typeof window === 'undefined') return undefined;
  const win = getWailsWindow();
  const current = win.go?.main?.App;
  const raw = unwrapRawApp(current) || rawAppRef;
  return raw || undefined;
}
