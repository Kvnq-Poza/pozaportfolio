// Shared look of the street HUD: bus paint, ticket paper, ink
const focus =
  "focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-[#1f7f86]";

export const DISPLAY = "font-[family-name:var(--font-danfo)] font-normal";
export const MONO = "font-[family-name:var(--font-jetbrains-mono)]";
export const PRIMARY_BUTTON = `inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-[#f4a91c] px-5 text-[#17130f] transition-colors hover:bg-[#ffbd3d] disabled:cursor-wait disabled:opacity-70 ${focus}`;
export const DARK_BUTTON = `inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-[#17130f] px-4 text-[#f6ead2] transition-colors hover:bg-[#3a312a] ${focus}`;
export const PAPER_LINK = `inline-flex min-h-11 items-center gap-1.5 text-[#8a3a14] underline decoration-2 underline-offset-4 hover:text-[#17130f] ${focus}`;
export const FOCUS = focus;

/** The two black lines down the side of every danfo. */
export function stripes(thicknessPx: number) {
  const t = thicknessPx;
  return {
    height: t * 5,
    background: `linear-gradient(#f4a91c 0 ${t}px, #17130f ${t}px ${t * 2}px, #f4a91c ${t * 2}px ${t * 3}px, #17130f ${t * 3}px ${t * 4}px, #f4a91c ${t * 4}px)`,
  };
}
