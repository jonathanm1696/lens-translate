import { useEffect, useRef, useState, type PointerEvent, type RefObject } from 'react';
import {
  clientToSource,
  clientToSourceClamped,
  rectFromPoints,
  sourceToView,
  type Fit,
  type Rect,
} from '../lib/geometry.ts';
import type { MappedLine } from '../hooks/useReader.ts';

interface Drag {
  pointerId: number;
  start: { x: number; y: number };
}

export function Viewfinder({
  videoRef,
  stillRef,
  showVideo,
  stillUrl,
  sourceWidth,
  sourceHeight,
  fit,
  lines,
  roi,
  onRoi,
  onStillLoad,
}: {
  videoRef: RefObject<HTMLVideoElement | null>;
  stillRef: RefObject<HTMLImageElement | null>;
  showVideo: boolean;
  stillUrl: string | null;
  sourceWidth: number;
  sourceHeight: number;
  fit: Fit;
  lines: MappedLine[];
  roi: Rect | null;
  onRoi: (roi: Rect | null) => void;
  onStillLoad: () => void;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<Drag | null>(null);
  const [view, setView] = useState({ w: 0, h: 0 });
  const [draft, setDraft] = useState<Rect | null>(null);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      const rect = el.getBoundingClientRect();
      setView({ w: rect.width, h: rect.height });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const ready = sourceWidth > 0 && sourceHeight > 0 && view.w > 0 && view.h > 0;
  const roiView = ready && roi ? sourceToView(roi, view.w, view.h, sourceWidth, sourceHeight, fit) : null;
  const draftView = ready && draft ? sourceToView(draft, view.w, view.h, sourceWidth, sourceHeight, fit) : null;

  function pointAt(event: PointerEvent<HTMLDivElement>, clamp: boolean) {
    const stage = stageRef.current;
    if (!stage || !sourceWidth || !sourceHeight) return null;
    const rect = stage.getBoundingClientRect();
    return clamp
      ? clientToSourceClamped(event.clientX, event.clientY, rect, sourceWidth, sourceHeight, fit)
      : clientToSource(event.clientX, event.clientY, rect, sourceWidth, sourceHeight, fit);
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    const start = pointAt(event, false);
    if (!start) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { pointerId: event.pointerId, start };
    setDraft(null);
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const current = pointAt(event, true);
    if (!current) return;
    const next = rectFromPoints(drag.start, current, 8);
    setDraft(next);
  }

  function onPointerUp(event: PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    const current = pointAt(event, true);
    setDraft(null);
    if (!current) return;
    const next = rectFromPoints(drag.start, current, 28);
    if (next) onRoi(next);
  }

  return (
    <div
      ref={stageRef}
      data-testid="viewfinder"
      className="absolute inset-0 touch-none overflow-hidden bg-ink"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => {
        dragRef.current = null;
        setDraft(null);
      }}
    >
      <video
        ref={videoRef}
        className={showVideo
          ? 'absolute inset-0 h-full w-full object-cover'
          : 'pointer-events-none absolute inset-0 h-full w-full object-cover opacity-0'}
        autoPlay
        muted
        playsInline
      />
      {stillUrl && !showVideo && (
        <img
          ref={stillRef}
          src={stillUrl}
          alt="Photo being translated"
          className="absolute inset-0 h-full w-full object-contain"
          draggable={false}
          onLoad={onStillLoad}
        />
      )}
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_45%,rgba(0,0,0,0.38)_100%)]" />
      {ready && lines.map((line, index) => {
        const box = sourceToView(line.box, view.w, view.h, sourceWidth, sourceHeight, fit);
        return (
          <div
            key={`${line.text}-${index}`}
            className="pointer-events-none absolute border-2 border-amber shadow-[0_0_0_1px_rgba(0,0,0,0.35)]"
            style={{ left: box.x, top: box.y, width: Math.max(box.w, 2), height: Math.max(box.h, 2) }}
          />
        );
      })}
      {roiView && (
        <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
          <defs>
            <mask id="lens-roi">
              <rect width="100%" height="100%" fill="white" />
              <rect x={roiView.x} y={roiView.y} width={roiView.w} height={roiView.h} fill="black" rx="10" />
            </mask>
          </defs>
          <rect width="100%" height="100%" fill="rgba(0,0,0,0.5)" mask="url(#lens-roi)" />
        </svg>
      )}
      {roiView && (
        <>
          <div
            className="pointer-events-none absolute rounded-xl border-2 border-mint"
            style={{ left: roiView.x, top: roiView.y, width: roiView.w, height: roiView.h }}
          />
          <button
            type="button"
            className="absolute z-20 rounded-full bg-mint px-3 py-1 text-xs font-semibold text-ink"
            style={{
              left: roiView.x + roiView.w / 2,
              top: Math.max(8, roiView.y - 36),
              transform: 'translateX(-50%)',
            }}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() => onRoi(null)}
          >
            Clear area
          </button>
        </>
      )}
      {draftView && (
        <div
          className="pointer-events-none absolute rounded-xl border-2 border-dashed border-mint"
          style={{ left: draftView.x, top: draftView.y, width: draftView.w, height: draftView.h }}
        />
      )}
      {!roi && (showVideo || stillUrl) && (
        <p className="pointer-events-none absolute bottom-3 left-1/2 w-[min(92%,22rem)] -translate-x-1/2 text-center text-xs text-paper/80">
          Drag on the picture to read just that area.
        </p>
      )}
    </div>
  );
}
