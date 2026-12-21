"use client";

import Image from "next/image";
import { useRef, useState } from "react";

export type CarouselImage = { src: string; alt: string; unoptimized?: boolean };

// Swipeable product photos: touch scroll-snap, mouse drag, arrows, dots.
// Scrollbar hidden; arrows/dots only when there is more than one image.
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
  const [index, setIndex] = useState(0);
  const multi = images.length > 1;

  function goTo(next: number) {
    const track = trackRef.current;
    if (!track) return;
    const clamped = Math.max(0, Math.min(images.length - 1, next));
    track.scrollTo({ left: clamped * track.clientWidth, behavior: "smooth" });
    setIndex(clamped);
  }

  function onScroll() {
    const track = trackRef.current;
    if (!track || track.clientWidth === 0) return;
    setIndex(Math.round(track.scrollLeft / track.clientWidth));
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
          if (drag?.moved) goTo(Math.round((trackRef.current?.scrollLeft ?? 0) / (trackRef.current?.clientWidth || 1)));
        }}
        onPointerLeave={() => {
          dragRef.current = null;
        }}
        onClickCapture={(event) => {
          if (dragRef.current?.moved) event.preventDefault();
        }}
        className={`flex snap-x snap-mandatory touch-pan-x overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${multi ? "cursor-grab active:cursor-grabbing" : ""}`}
      >
        {images.map((image, i) =>
          nextImage ? (
            <div key={image.src} className={`relative w-full shrink-0 snap-center bg-paper-deep ${aspectClass}`}>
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
            </div>
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={image.src}
              src={image.src}
              alt={image.alt}
              draggable={false}
              className={`w-full shrink-0 snap-center object-cover ${aspectClass}`}
            />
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
    </div>
  );
}
