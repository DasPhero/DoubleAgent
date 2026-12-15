const BACKDROP_SELECTOR =
  '.modal-backdrop, .cyber-modal-backdrop, .cyber-modal-overlay, .cyber-dialog-backdrop';

function isBackdropElement(target: EventTarget | null): target is HTMLElement {
  return target instanceof HTMLElement && target.matches(BACKDROP_SELECTOR);
}

/**
 * Prevents drag-selection releases outside a modal from accidentally closing it.
 *
 * When a user presses mousedown inside a modal (e.g. highlighting text) and releases
 * mouseup outside on the backdrop, browsers synthesize a `click` event whose target
 * is the backdrop. This capture-phase guard suppresses any backdrop `click` unless
 * both `mousedown` and `mouseup` occurred directly on that same backdrop element.
 *
 * Pure synthetic clicks without prior mouse events (e.g. keyboard or unit tests)
 * pass through normally.
 */
export function installModalBackdropDragGuard(targetWindow: Window = window): () => void {
  let mouseDownTarget: EventTarget | null = null;
  let mouseUpTarget: EventTarget | null = null;

  const onMouseDown = (e: MouseEvent) => {
    mouseDownTarget = e.target;
    mouseUpTarget = null;
  };

  const onMouseUp = (e: MouseEvent) => {
    mouseUpTarget = e.target;
  };

  const onClick = (e: MouseEvent) => {
    const downTarget = mouseDownTarget;
    const upTarget = mouseUpTarget;
    mouseDownTarget = null;
    mouseUpTarget = null;

    if (!isBackdropElement(e.target)) {
      return;
    }

    const draggedFromInside = downTarget !== null && downTarget !== e.target;
    const draggedToInside = upTarget !== null && upTarget !== e.target;
    if (draggedFromInside || draggedToInside) {
      e.stopPropagation();
      e.preventDefault();
    }
  };

  const onBlur = () => {
    mouseDownTarget = null;
    mouseUpTarget = null;
  };

  targetWindow.addEventListener('mousedown', onMouseDown, true);
  targetWindow.addEventListener('mouseup', onMouseUp, true);
  targetWindow.addEventListener('click', onClick, true);
  targetWindow.addEventListener('blur', onBlur);

  return () => {
    targetWindow.removeEventListener('mousedown', onMouseDown, true);
    targetWindow.removeEventListener('mouseup', onMouseUp, true);
    targetWindow.removeEventListener('click', onClick, true);
    targetWindow.removeEventListener('blur', onBlur);
  };
}
