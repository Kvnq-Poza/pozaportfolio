import type { Point } from "./config";
import { BEACH, BLOCKS, BLOCK_HALF, BRIDGE_ROAD, DISTRICTS, ISLAND, MAINLAND, ROADS, ROAD_WIDTH, type District } from "./map";

const PX_PER_M = 1.5;
const LEFT = -235;
const TOP = -165;
const WIDTH_M = 610;
const HEIGHT_M = 375;
const RANGE_M = 82; // from the centre to the edge

export interface Blip extends Point {
  kind: "target" | "giver" | "bus" | "friend";
}

/** Map around the player, turned so that up is the way the camera looks, on a small canvas owned by the page. */
export class Minimap {
  private readonly plan = document.createElement("canvas");
  private lit = "";

  draw(canvas: HTMLCanvasElement, me: Point & { heading: number }, blips: Blip[], power: Record<District, number>, yaw: number) {
    const lit = DISTRICTS.filter((d) => power[d] > 0.5).join();
    if (lit !== this.lit || this.plan.width !== WIDTH_M * PX_PER_M) {
      this.lit = lit;
      this.paintPlan(power);
    }
    const size = Math.round(canvas.clientWidth * Math.min(2, window.devicePixelRatio));
    if (canvas.width !== size) canvas.width = canvas.height = size;
    const g = canvas.getContext("2d");
    if (!g || size === 0) return;
    const scale = size / (RANGE_M * 2);
    g.fillStyle = "#1f6f77";
    g.fillRect(0, 0, size, size);
    g.save();
    g.translate(size / 2, size / 2);
    g.rotate(yaw);
    g.drawImage(this.plan, (LEFT - me.x) * scale, (TOP - me.z) * scale, WIDTH_M * scale, HEIGHT_M * scale);
    g.restore();
    const cos = Math.cos(yaw), sin = Math.sin(yaw);
    const unit = size / 160;
    for (const blip of blips) {
      const east = (blip.x - me.x) * scale, south = (blip.z - me.z) * scale;
      const dx = east * cos - south * sin;
      const dz = east * sin + south * cos;
      const far = Math.hypot(dx, dz);
      const limit = size / 2 - 9 * unit;
      if (far > limit && (blip.kind === "giver" || blip.kind === "friend")) continue;
      const k = far > limit ? limit / far : 1;
      const x = size / 2 + dx * k;
      const y = size / 2 + dz * k;
      g.beginPath();
      if (blip.kind === "bus") g.rect(x - 4 * unit, y - 4 * unit, 8 * unit, 8 * unit);
      else g.arc(x, y, (blip.kind === "target" ? 6 : 4.5) * unit, 0, Math.PI * 2);
      g.fillStyle = blip.kind === "target" ? "#f4a91c" : blip.kind === "bus" ? "#f6ead2" : blip.kind === "friend" ? "#ff9ec4" : "#7fe0d4";
      g.fill();
      g.lineWidth = 2 * unit;
      g.strokeStyle = "#17130f";
      g.stroke();
    }
    g.save();
    g.translate(size / 2, size / 2);
    g.rotate(Math.PI - me.heading + yaw);
    g.beginPath();
    g.moveTo(0, -9 * unit);
    g.lineTo(6.5 * unit, 7 * unit);
    g.lineTo(0, 3.5 * unit);
    g.lineTo(-6.5 * unit, 7 * unit);
    g.closePath();
    g.fillStyle = "#ffffff";
    g.fill();
    g.stroke();
    g.restore();
    // North, riding round the rim
    const rim = size / 2 - 11 * unit;
    const nx = size / 2 + sin * rim, ny = size / 2 - cos * rim;
    g.beginPath();
    g.arc(nx, ny, 8 * unit, 0, Math.PI * 2);
    g.fillStyle = "#17130f";
    g.fill();
    g.fillStyle = "#f6ead2";
    g.font = `700 ${11 * unit}px sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("N", nx, ny + 0.5 * unit);
  }

  private paintPlan(power: Record<District, number>) {
    this.plan.width = WIDTH_M * PX_PER_M;
    this.plan.height = HEIGHT_M * PX_PER_M;
    const g = this.plan.getContext("2d");
    if (!g) return;
    g.scale(PX_PER_M, PX_PER_M);
    g.translate(-LEFT, -TOP);
    const rect = (x: number, z: number, hw: number, hd: number, fill: string) => {
      g.fillStyle = fill;
      g.fillRect(x - hw, z - hd, hw * 2, hd * 2);
    };
    rect(MAINLAND.x, MAINLAND.z, MAINLAND.hw, MAINLAND.hd, "#b5714c");
    rect(ISLAND.x, ISLAND.z, ISLAND.hw, ISLAND.hd, "#b5714c");
    rect(BEACH.x, BEACH.z, BEACH.hw, BEACH.hd, power.beach > 0.5 ? "#ffe3a3" : "#d9bf8c");
    rect(-100, 164, 2.4, 24, "#7a5230");
    rect(-100, 186, 26, 2.4, "#7a5230");
    for (const r of [...ROADS, BRIDGE_ROAD]) {
      const mid = (r.from + r.to) / 2;
      const half = (r.to - r.from) / 2 + 5;
      if (r.axis === "x") rect(mid, r.at, half, ROAD_WIDTH / 2, "#efe6d2");
      else rect(r.at, mid, ROAD_WIDTH / 2, half, "#efe6d2");
    }
    for (const b of BLOCKS) rect(b.x, b.z, BLOCK_HALF - 1, BLOCK_HALF - 1, power[b.district] > 0.5 ? "#ffc95c" : "#54463d");
  }
}
