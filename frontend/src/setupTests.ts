import '@testing-library/jest-dom';

if (typeof window !== 'undefined') {
  window.ResizeObserver =
    window.ResizeObserver ||
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
}


// jsdom has no canvas backend and logs "Not implemented: getContext" for every
// draw; components already handle a null 2D context, so return null quietly.
if (typeof HTMLCanvasElement !== 'undefined') {
  HTMLCanvasElement.prototype.getContext = (() => null) as unknown as HTMLCanvasElement['getContext'];
}
