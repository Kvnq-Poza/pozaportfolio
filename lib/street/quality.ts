/** What this device is asked to draw. Phones start lower; anything that struggles steps down as it plays. */
export interface Quality {
  phone: boolean;
  /** Most pixels drawn per frame, whatever the size of the screen. */
  pixels: number;
  bloom: boolean;
  bumps: boolean;
  anisotropy: number;
  shadowSize: number;
  /** Shadows are redrawn every this many frames. */
  shadowEvery: number;
  /** Real lights, shared between the nearest street lamps and the stage. */
  lamps: number;
  wanderers: number;
  /** People nearer than this get the detailed model. */
  closeUpM: number;
  /** Small things further than this are not drawn. */
  detailM: number;
  /** Share of the grass that is planted. */
  grass: number;
}

const DESKTOP: Quality = {
  phone: false, pixels: 1_700_000, bloom: true, bumps: true, anisotropy: 4, shadowSize: 1536, shadowEvery: 2,
  lamps: 2, wanderers: 60, closeUpM: 13, detailM: 75, grass: 0.7,
};
const PHONE: Quality = {
  phone: true, pixels: 900_000, bloom: false, bumps: false, anisotropy: 2, shadowSize: 1024, shadowEvery: 3,
  lamps: 1, wanderers: 40, closeUpM: 7, detailM: 50, grass: 0.3,
};

export function pickQuality(): Quality {
  const touch = window.matchMedia("(hover: none) and (pointer: coarse)").matches;
  return touch || Math.min(window.innerWidth, window.innerHeight) < 600 ? PHONE : DESKTOP;
}

/** One rung of what to give up when frames run long. Each includes the ones before it. */
export interface Rung {
  /** Share of the pixel budget. */
  pixels: number;
  bloom: boolean;
  /** Extra frames between shadow redraws. */
  shadowWait: number;
  /** Share of the usual viewing distance for small things. */
  detail: number;
  fps: 60 | 30;
}
// Changing how many lights or shadows there are is not on the list: it recompiles every shader mid-game
export const LADDER: Rung[] = [
  { pixels: 1, bloom: true, shadowWait: 0, detail: 1, fps: 60 },
  { pixels: 0.8, bloom: true, shadowWait: 1, detail: 0.8, fps: 60 },
  { pixels: 0.65, bloom: false, shadowWait: 1, detail: 0.65, fps: 60 },
  { pixels: 0.65, bloom: false, shadowWait: 0, detail: 0.65, fps: 30 },
];
