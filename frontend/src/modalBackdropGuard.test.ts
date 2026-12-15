import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { installModalBackdropDragGuard } from './modalBackdropGuard';

describe('installModalBackdropDragGuard', () => {
  let cleanup: () => void;
  let backdrop: HTMLDivElement;
  let innerText: HTMLSpanElement;
  let onClose: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    cleanup = installModalBackdropDragGuard(window);
    onClose = vi.fn();

    backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop cyber-modal-backdrop';
    backdrop.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) {
        onClose();
      }
    });

    const card = document.createElement('div');
    card.className = 'modal-card';
    innerText = document.createElement('span');
    innerText.textContent = '10.10.20.50';
    card.appendChild(innerText);
    backdrop.appendChild(card);
    document.body.appendChild(backdrop);
  });

  afterEach(() => {
    cleanup();
    backdrop.remove();
  });

  it('closes the modal on a deliberate click outside (mousedown + mouseup + click on backdrop)', () => {
    backdrop.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    backdrop.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    backdrop.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does NOT close the modal when dragging text from inside the modal and releasing on the backdrop', () => {
    innerText.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    backdrop.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    const clickEvt = new MouseEvent('click', { bubbles: true, cancelable: true });
    backdrop.dispatchEvent(clickEvt);

    expect(clickEvt.defaultPrevented).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('does NOT close the modal when dragging from the backdrop into the modal', () => {
    backdrop.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    innerText.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    backdrop.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    expect(onClose).not.toHaveBeenCalled();
  });

  it('still allows synthetic click events without prior mousedown', () => {
    backdrop.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
