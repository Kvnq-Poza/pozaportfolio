"use client";

import { useRef, useState } from "react";

const TRAVEL_PX = 44;

/** Thumb stick for touch screens. Reports x right and y up, from -1 to 1. */
export function TouchStick({ onMove }: { onMove: (x: number, y: number) => void }) {
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const pointer = useRef<number | null>(null);

  const track = (e: React.PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    let x = e.clientX - box.left - box.width / 2;
    let y = e.clientY - box.top - box.height / 2;
    const length = Math.hypot(x, y);
    if (length > TRAVEL_PX) {
      x *= TRAVEL_PX / length;
      y *= TRAVEL_PX / length;
    }
    setKnob({ x, y });
    onMove(x / TRAVEL_PX, -y / TRAVEL_PX);
  };
  const release = (e: React.PointerEvent) => {
    if (pointer.current !== e.pointerId) return;
    pointer.current = null;
    setKnob({ x: 0, y: 0 });
    onMove(0, 0);
  };

  return (
    <div
      aria-hidden="true"
      className="pointer-events-auto grid h-32 w-32 touch-none select-none place-items-center rounded-full border-[3px] border-[#f6ead2] bg-[#17130f]/40"
      onPointerDown={(e) => {
        pointer.current = e.pointerId;
        e.currentTarget.setPointerCapture(e.pointerId);
        track(e);
      }}
      onPointerMove={(e) => pointer.current === e.pointerId && track(e)}
      onPointerUp={release}
      onPointerCancel={release}
    >
      <div
        className="h-14 w-14 rounded-full bg-[#f4a91c]"
        style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }}
      />
    </div>
  );
}
