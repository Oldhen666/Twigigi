"use client";

import Image from "next/image";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { ProductOption } from "@/lib/types";

const BALLOONS: Record<string, string> = {
  blush: "/seed/balloons/blush.png",
  sage: "/seed/balloons/sage.png",
  cream: "/seed/balloons/cream.png",
  gold: "/seed/balloons/gold.png",
  navy: "/seed/balloons/navy.png",
};

const SCALES: Record<string, number> = {
  small: 0.58,
  medium: 0.78,
  large: 1,
};

type BalloonDemoState = {
  size: string;
  color: string;
  set: (size: string, color: string) => void;
};

const BalloonSelection = createContext<BalloonDemoState | null>(null);

export function BalloonFrame({ active, children }: { active: boolean; children: React.ReactNode }) {
  const [size, setSize] = useState("Small");
  const [color, setColor] = useState("Blush");
  if (!active) return children;
  return (
    <BalloonSelection.Provider value={{ size, color, set: (nextSize, nextColor) => {
      setSize(nextSize);
      setColor(nextColor);
    } }}>
      {children}
    </BalloonSelection.Provider>
  );
}

export function BalloonHero() {
  const demo = useContext(BalloonSelection);
  const size = demo?.size || "Small";
  const color = demo?.color || "Blush";
  const src = BALLOONS[color.toLowerCase()] ?? BALLOONS.blush;
  const scale = SCALES[size.toLowerCase()] ?? SCALES.small;
  return (
    <div className="relative aspect-square w-full overflow-hidden bg-white">
      <Image
        src={src}
        alt={`${size} ${color} balloon`}
        fill
        priority
        sizes="440px"
        className="object-contain transition-transform duration-200"
        style={{ transform: `scale(${scale})` }}
      />
    </div>
  );
}

export function useReportBalloonSelection(options: ProductOption[], selected: string[]) {
  const demo = useContext(BalloonSelection);
  const setRef = useRef(demo?.set);
  setRef.current = demo?.set;
  const sizeIndex = options.findIndex((option) => option.name.toLowerCase() === "size");
  const colorIndex = options.findIndex((option) => option.name.toLowerCase() === "color");
  const size = sizeIndex >= 0 ? selected[sizeIndex] ?? "" : "";
  const color = colorIndex >= 0 ? selected[colorIndex] ?? "" : "";
  useEffect(() => {
    if (!size && !color) return;
    setRef.current?.(size, color);
  }, [size, color]);
}
