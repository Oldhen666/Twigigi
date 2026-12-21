"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export type CarouselImage = { src: string; alt: string; unoptimized?: boolean };

const clampIndex = (value: number, count: number) => Math.max(0, Math.min(count - 1, value));

// Swipeable product photos: touch scroll-snap, mouse drag, arrows, dots.
// Clicking a photo opens a fullscreen lightbox (swipe, arrows, dots,
// pinch / double-tap zoom, Esc / backdrop / X to close).
export function ImageCarousel({
  images,
  aspectClass = "aspect-square",
  nextImage = false,
}: {
  images: CarouselImage[];
  aspectClass?: string;
  nextImage?: boolean;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ startX: number; startScroll: number; moved: boolean } | null>(null);
  const suppressClickRef = useRef(false);
  const [index, setIndex] = useState(0);
  const [lightbox, setLightbox] = useState<number | null>(null);
  const multi = images.length > 1;

  const goTo = useCallback(
    (next: number) => {
      const track = trackRef.current;
      if (!track) return;
      const clamped = clampIndex(next, images.length);
      track.scrollTo({ left: clamped * track.clientWidth, behavior: "smooth" });
      setIndex(clamped);
    },
    [images.length],
  );

  function onScroll() {
    const track = trackRef.current;
    if (!track || track.clientWidth === 0) return;
    setIndex(clampIndex(Math.round(track.scrollLeft / track.clientWidth), images.length));
  }

  function openLightbox(i: number) {
    if (suppressClickRef.current) return;
    setLightbox(i);
  }

  const arrowClass =
    "absolute top-1/2 z-10 grid size-9 -translate-y-1/2 place-items-center rounded-full border border-line bg-white/95 text-forest shadow-sm transition hover:bg-white disabled:opacity-40";

  return (
    <div className="relative">
      <div
        ref={trackRef}
        onScroll={onScroll}
        onPointerDown={(event) => {
          if (event.pointerType !== "mouse" || !multi) return;
          dragRef.current = { startX: event.clientX, startScroll: trackRef.current?.scrollLeft ?? 0, moved: false };
        }}
        onPointerMove={(event) => {
          const drag = dragRef.current;
          const track = trackRef.current;
          if (!drag || !track) return;
          const dx = event.clientX - drag.startX;
          if (Math.abs(dx) > 4) drag.moved = true;
          if (drag.moved) track.scrollLeft = drag.startScroll - dx;
        }}
        onPointerUp={() => {
          const drag = dragRef.current;
          dragRef.current = null;
          if (drag?.moved) {
            suppressClickRef.current = true;
            window.setTimeout(() => {
              suppressClickRef.current = false;
            }, 250);
            goTo(Math.round((trackRef.current?.scrollLeft ?? 0) / (trackRef.current?.clientWidth || 1)));
          }
        }}
        onPointerLeave={() => {
          dragRef.current = null;
        }}
        className={`flex snap-x snap-mandatory touch-pan-x overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${multi ? "cursor-grab active:cursor-grabbing" : ""}`}
      >
        {images.map((image, i) =>
          nextImage ? (
            <button
              key={image.src}
              type="button"
              aria-label={`View photo ${i + 1} full screen`}
              onClick={() => openLightbox(i)}
              className={`relative w-full shrink-0 cursor-zoom-in snap-center bg-paper-deep ${aspectClass}`}
            >
              <Image
                src={image.src}
                alt={image.alt}
                fill
                priority={i === 0}
                sizes="440px"
                unoptimized={image.unoptimized}
                draggable={false}
                className="object-cover"
              />
            </button>
          ) : (
            <button
              key={image.src}
              type="button"
              aria-label={`View photo ${i + 1} full screen`}
              onClick={() => openLightbox(i)}
              className="w-full shrink-0 cursor-zoom-in snap-center"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={image.src} alt={image.alt} draggable={false} className={`w-full object-cover ${aspectClass}`} />
            </button>
          ),
        )}
      </div>
      {multi ? (
        <>
          <button type="button" aria-label="Previous photo" disabled={index === 0} onClick={() => goTo(index - 1)} className={`${arrowClass} left-3`}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="m14.5 5.5-6.5 6.5 6.5 6.5" />
            </svg>
          </button>
          <button type="button" aria-label="Next photo" disabled={index === images.length - 1} onClick={() => goTo(index + 1)} className={`${arrowClass} right-3`}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="m9.5 5.5 6.5 6.5-6.5 6.5" />
            </svg>
          </button>
          <div className="absolute inset-x-0 bottom-3 z-10 flex justify-center gap-1.5">
            {images.map((image, i) => (
              <button
                key={image.src}
                type="button"
                aria-label={`Photo ${i + 1}`}
                onClick={() => goTo(i)}
                className={`size-2 rounded-full transition ${i === index ? "bg-forest" : "bg-white/80 ring-1 ring-line"}`}
              />
            ))}
          </div>
        </>
      ) : null}
      {lightbox !== null ? (
        <Lightbox
          images={images}
          start={lightbox}
          onClose={(finalIndex) => {
            setLightbox(null);
            goTo(finalIndex);
          }}
        />
      ) : null}
    </div>
  );
}

function Lightbox({
  images,
  start,
  onClose,
}: {
  images: CarouselImage[];
  start: number;
  onClose: (finalIndex: number) => void;
}) {
  const [index, setIndex] = useState(start);
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const closeRef = useRef<HTMLButtonElement>(null);
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const gestureRef = useRef<{
    mode: "swipe" | "pan" | "pinch";
    startX: number;
    startY: number;
    startOffset: { x: number; y: number };
    startDistance: number;
    startScale: number;
  } | null>(null);
  const multi = images.length > 1;
  const image = images[index];

  const resetZoom = useCallback(() => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
  }, []);

  const move = useCallback(
    (next: number) => {
      setIndex((current) => {
        const clamped = clampIndex(next, images.length);
        if (clamped !== current) resetZoom();
        return clamped;
      });
    },
    [images.length, resetZoom],
  );

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const previouslyFocused = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose(index);
      if (event.key === "ArrowLeft") move(index - 1);
      if (event.key === "ArrowRight") move(index + 1);
    }
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKey);
      previouslyFocused?.focus?.();
    };
  }, [index, move, onClose]);

  function pointerDistance() {
    const points = [...pointersRef.current.values()];
    if (points.length < 2) return 0;
    return Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
  }

  const arrowClass =
    "absolute top-1/2 z-10 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-white/15 text-white backdrop-blur transition hover:bg-white/25 disabled:opacity-30";

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Photo ${index + 1} of ${images.length}`}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/95"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose(index);
      }}
    >
      <button
        ref={closeRef}
        type="button"
        aria-label="Close full screen photo"
        onClick={() => onClose(index)}
        className="absolute right-4 top-4 z-10 grid size-11 place-items-center rounded-full bg-white/15 text-white backdrop-blur transition hover:bg-white/25"
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
      <div
        className="flex h-full w-full touch-none items-center justify-center overflow-hidden"
        onClick={(event) => {
          if (event.target === event.currentTarget && scale === 1) onClose(index);
        }}
        onPointerDown={(event) => {
          pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
          if (pointersRef.current.size === 2) {
            gestureRef.current = {
              mode: "pinch",
              startX: event.clientX,
              startY: event.clientY,
              startOffset: offset,
              startDistance: pointerDistance(),
              startScale: scale,
            };
          } else if (pointersRef.current.size === 1) {
            gestureRef.current = {
              mode: scale > 1 ? "pan" : "swipe",
              startX: event.clientX,
              startY: event.clientY,
              startOffset: offset,
              startDistance: 0,
              startScale: scale,
            };
          }
        }}
        onPointerMove={(event) => {
          if (!pointersRef.current.has(event.pointerId)) return;
          pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
          const gesture = gestureRef.current;
          if (!gesture) return;
          if (gesture.mode === "pinch" && pointersRef.current.size >= 2 && gesture.startDistance > 0) {
            const next = Math.max(1, Math.min(4, gesture.startScale * (pointerDistance() / gesture.startDistance)));
            setScale(next);
            if (next === 1) setOffset({ x: 0, y: 0 });
          } else if (gesture.mode === "pan") {
            setOffset({
              x: gesture.startOffset.x + (event.clientX - gesture.startX),
              y: gesture.startOffset.y + (event.clientY - gesture.startY),
            });
          }
        }}
        onPointerUp={(event) => {
          const gesture = gestureRef.current;
          pointersRef.current.delete(event.pointerId);
          if (pointersRef.current.size === 0) {
            if (gesture?.mode === "swipe") {
              const dx = event.clientX - gesture.startX;
              if (dx <= -48) move(index + 1);
              else if (dx >= 48) move(index - 1);
            }
            gestureRef.current = null;
          } else if (gesture?.mode === "pinch") {
            // One finger remains after pinch: switch to pan/swipe from here.
            const remaining = [...pointersRef.current.values()][0];
            gestureRef.current = {
              mode: scale > 1 ? "pan" : "swipe",
              startX: remaining.x,
              startY: remaining.y,
              startOffset: offset,
              startDistance: 0,
              startScale: scale,
            };
          }
        }}
        onPointerCancel={(event) => {
          pointersRef.current.delete(event.pointerId);
          if (pointersRef.current.size === 0) gestureRef.current = null;
        }}
        onDoubleClick={() => {
          if (scale > 1) resetZoom();
          else setScale(2);
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          key={image.src}
          src={image.src}
          alt={image.alt}
          draggable={false}
          className="max-h-full max-w-full select-none object-contain"
          style={{
            transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})`,
            transition: gestureRef.current ? "none" : "transform 180ms ease",
            cursor: scale > 1 ? "grab" : "zoom-in",
          }}
        />
      </div>
      {multi ? (
        <>
          <button type="button" aria-label="Previous photo" disabled={index === 0} onClick={() => move(index - 1)} className={`${arrowClass} left-3`}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="m14.5 5.5-6.5 6.5 6.5 6.5" />
            </svg>
          </button>
          <button type="button" aria-label="Next photo" disabled={index === images.length - 1} onClick={() => move(index + 1)} className={`${arrowClass} right-3`}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="m9.5 5.5 6.5 6.5-6.5 6.5" />
            </svg>
          </button>
          <div className="absolute inset-x-0 bottom-5 z-10 flex justify-center gap-2">
            {images.map((item, i) => (
              <button
                key={item.src}
                type="button"
                aria-label={`Photo ${i + 1}`}
                aria-current={i === index}
                onClick={() => move(i)}
                className={`size-2.5 rounded-full transition ${i === index ? "bg-white" : "bg-white/40"}`}
              />
            ))}
          </div>
        </>
      ) : null}
    </div>,
    document.body,
  );
}
