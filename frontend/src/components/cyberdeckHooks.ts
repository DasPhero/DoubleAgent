import { useEffect, useRef, useState, type DependencyList } from 'react';

/**
 * Shared plumbing for the Cyberdeck views (F-50): access to the explicitly bound
 * Go methods, the Wails event runtime, auto-dismissing banners and race-free
 * async values. Previously every view carried its own copy of these.
 */

export interface WailsRuntimeEvents {
  EventsOn?: (eventName: string, callback: (...data: unknown[]) => void) => () => void;
}

/** Returns the bound Go App methods (typed by the caller) or undefined outside Wails. */
export function getWailsApp<T>(): T | undefined {
  const win = window as unknown as { go?: { main?: { App?: T } } };
  return win.go?.main?.App;
}

export function getWailsRuntime(): WailsRuntimeEvents | undefined {
  const win = window as unknown as { runtime?: WailsRuntimeEvents };
  return win.runtime;
}

export interface BannerMessage {
  kind: 'error' | 'success';
  text: string;
}

/** Banner state: success messages hide after `successMs`, errors stay until replaced. */
export function useBanner(
  successMs = 4500,
): [BannerMessage | null, React.Dispatch<React.SetStateAction<BannerMessage | null>>] {
  const [banner, setBanner] = useState<BannerMessage | null>(null);
  useEffect(() => {
    if (!banner || banner.kind !== 'success') return;
    const timer = window.setTimeout(() => setBanner(null), successMs);
    return () => window.clearTimeout(timer);
  }, [banner, successMs]);
  return [banner, setBanner];
}

/**
 * Runs `load` whenever `deps` change and returns its latest result.
 * - A slower response for older inputs can never overwrite a newer one.
 * - `debounceMs` coalesces bursts (e.g. typing in the pin editor).
 * - `load === null` (or a rejected promise) yields null.
 */
export function useAsyncValue<T>(load: (() => Promise<T>) | null, deps: DependencyList, debounceMs = 0): T | null {
  const [value, setValue] = useState<T | null>(null);
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    const run = loadRef.current;
    let cancelled = false;
    if (!run) {
      setValue(null);
      return;
    }
    const exec = () => {
      run()
        .then((res) => {
          if (!cancelled) setValue(res);
        })
        .catch(() => {
          if (!cancelled) setValue(null);
        });
    };
    const timer = debounceMs > 0 ? window.setTimeout(exec, debounceMs) : undefined;
    if (timer === undefined) exec();
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
    // The caller owns the dependency list (same contract as useEffect).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, debounceMs]);
  return value;
}
