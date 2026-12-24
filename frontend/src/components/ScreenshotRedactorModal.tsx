import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CyberIcon } from './CyberIcon';

type RedactTool = 'redact' | 'highlight';

interface RectAnnotation {
  tool: RedactTool;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ScreenshotRedactorModalProps {
  isOpen: boolean;
  title?: string;
  initialCaption?: string;
  imageBase64: string;
  imageMimeType: string;
  onApply: (result: { base64: string; mimeType: string; width: number; height: number; caption: string }) => void;
  onClose: () => void;
}

/**
 * Zero-dependency HTML5 canvas screenshot redactor & callout annotator (F-18, F-30).
 * Permanently flattens black redaction boxes and accent highlight rectangles into a PNG.
 */
export const ScreenshotRedactorModal: React.FC<ScreenshotRedactorModalProps> = ({
  isOpen,
  title = 'Screenshot Redactor',
  initialCaption = '',
  imageBase64,
  imageMimeType,
  onApply,
  onClose,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [tool, setTool] = useState<RedactTool>('redact');
  const [annotations, setAnnotations] = useState<RectAnnotation[]>([]);
  const [dragging, setDragging] = useState<RectAnnotation | null>(null);
  const [caption, setCaption] = useState<string>(initialCaption);
  const [imgSize, setImgSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setAnnotations([]);
    setDragging(null);
    setCaption(initialCaption);
    setReady(false);
    setLoadError(null);

    const img = new Image();
    img.onload = () => {
      imgRef.current = img;
      setImgSize({ w: img.naturalWidth, h: img.naturalHeight });
      setReady(true);
    };
    img.onerror = () => {
      imgRef.current = null;
      setLoadError('Failed to decode screenshot image.');
      setReady(false);
    };
    img.src = `data:${imageMimeType || 'image/png'};base64,${imageBase64}`;
  }, [isOpen, imageBase64, imageMimeType, initialCaption]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!ready || !canvasRef.current || !imgRef.current) return;
    const canvas = canvasRef.current;
    canvas.width = imgSize.w;
    canvas.height = imgSize.h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(imgRef.current, 0, 0);

    const drawRect = (r: RectAnnotation) => {
      const rx = r.w >= 0 ? r.x : r.x + r.w;
      const ry = r.h >= 0 ? r.y : r.y + r.h;
      const rw = Math.abs(r.w);
      const rh = Math.abs(r.h);
      if (rw < 2 || rh < 2) return;
      if (r.tool === 'redact') {
        ctx.fillStyle = '#000000';
        ctx.fillRect(rx, ry, rw, rh);
      } else {
        ctx.strokeStyle = '#ff003c';
        ctx.lineWidth = Math.max(3, Math.round(Math.max(imgSize.w, imgSize.h) / 300));
        ctx.strokeRect(rx, ry, rw, rh);
      }
    };

    annotations.forEach(drawRect);
    if (dragging) drawRect(dragging);
  }, [ready, imgSize, annotations, dragging]);

  if (!isOpen) return null;

  const toCanvasCoords = (e: React.PointerEvent<HTMLCanvasElement>): { x: number; y: number } => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / Math.max(1, rect.width);
    const scaleY = canvas.height / Math.max(1, rect.height);
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!ready) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = toCanvasCoords(e);
    setDragging({ tool, x: pt.x, y: pt.y, w: 0, h: 0 });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragging) return;
    const pt = toCanvasCoords(e);
    setDragging({ ...dragging, w: pt.x - dragging.x, h: pt.y - dragging.y });
  };

  const handlePointerUp = () => {
    if (!dragging) return;
    if (Math.abs(dragging.w) >= 4 && Math.abs(dragging.h) >= 4) {
      setAnnotations((prev) => [...prev, dragging]);
    }
    setDragging(null);
  };

  const handleApply = () => {
    if (!canvasRef.current || !ready) return;
    const dataUrl = canvasRef.current.toDataURL('image/png');
    const comma = dataUrl.indexOf(',');
    onApply({
      base64: comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl,
      mimeType: 'image/png',
      width: imgSize.w,
      height: imgSize.h,
      caption: caption.trim(),
    });
  };

  const modalContent = (
    <div
      className="cyber-dialog-backdrop modal-backdrop report-redactor-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Screenshot Redactor"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="cyber-dialog-card report-redactor-modal" onClick={(e) => e.stopPropagation()}>
        <div className="cyber-corner-reticle cyber-corner-tl" />
        <div className="cyber-corner-reticle cyber-corner-tr" />
        <div className="cyber-corner-reticle cyber-corner-bl" />
        <div className="cyber-corner-reticle cyber-corner-br" />

        <div className="dialog-header">
          <div className="dialog-title">
            <span className="cyber-hazard-stripes">///</span>
            <div>
              <h3 style={{ margin: 0, fontSize: '0.96rem', color: 'var(--accent-bright)' }}>
                <CyberIcon name="eye-off" size={14} /> {title}
              </h3>
              <div className="report-studio-kicker">
                DRAW BLACK BOXES TO PERMANENTLY MASK SECRETS // FLATTENED PNG ON SAVE
              </div>
            </div>
          </div>
          <button type="button" className="cyber-btn-close" onClick={onClose} aria-label="Close redactor">
            <CyberIcon name="close" size={14} />
          </button>
        </div>

        <div className="report-redactor-toolbar">
          <div className="report-studio-seg">
            <button
              type="button"
              className={`cyber-hud-btn btn-sm ${tool === 'redact' ? 'btn-primary' : ''}`}
              onClick={() => setTool('redact')}
            >
              <CyberIcon name="eye-off" size={12} /> Redact Box
            </button>
            <button
              type="button"
              className={`cyber-hud-btn btn-sm ${tool === 'highlight' ? 'btn-primary' : ''}`}
              onClick={() => setTool('highlight')}
            >
              <CyberIcon name="target" size={12} /> Highlight
            </button>
          </div>

          <button
            type="button"
            className="cyber-hud-btn btn-sm"
            disabled={annotations.length === 0}
            onClick={() => setAnnotations((prev) => prev.slice(0, -1))}
          >
            <CyberIcon name="return" size={12} /> Undo ({annotations.length})
          </button>
          <button
            type="button"
            className="cyber-hud-btn btn-sm"
            disabled={annotations.length === 0}
            onClick={() => setAnnotations([])}
          >
            <CyberIcon name="refresh" size={12} /> Reset
          </button>

          <span className="report-studio-meta">
            {imgSize.w > 0 ? `${imgSize.w}×${imgSize.h} px` : 'Loading...'}
          </span>
        </div>

        <div className="report-redactor-stage">
          {loadError ? (
            <div className="error-banner" role="alert">
              {loadError}
            </div>
          ) : (
            <canvas
              ref={canvasRef}
              className="report-redactor-canvas"
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
            />
          )}
        </div>

        <div className="report-redactor-footer">
          <input
            type="text"
            className="cyber-hud-input"
            placeholder="Optional figure caption shown under screenshot in report..."
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            style={{ flex: 1 }}
          />
          <button type="button" className="cyber-hud-btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="cyber-hud-btn btn-primary" onClick={handleApply} disabled={!ready}>
            <CyberIcon name="save" size={13} /> Apply &amp; Save PNG
          </button>
        </div>
      </div>
    </div>
  );

  const portalTarget =
    typeof document !== 'undefined'
      ? (document.querySelector('.app-shell') ?? document.body)
      : null;

  return portalTarget ? createPortal(modalContent, portalTarget) : modalContent;
};
