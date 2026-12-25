import type { Clading } from "./clading";
import type { Roof } from "./roofs";

/** Only sketch-pixel coordinates change; physical dimensions stay in meters. */
export function scaleSketchObjects(
  sketch: { roofs?: Roof[]; clading?: Clading[] },
  factor: number,
): { roofs: Roof[]; clading: Clading[] } {
  const point = (p: { x: number; y: number }) => ({ x: p.x * factor, y: p.y * factor });
  return {
    roofs: (sketch.roofs ?? []).map(roof => ({
      ...roof,
      points: roof.points.map(point),
      ...(roof.spine ? { spine: roof.spine.map(point) } : {}),
    })),
    clading: (sketch.clading ?? []).map(item => ({
      ...item,
      boxes: item.boxes.map(box => ({
        ...box,
        min: { ...box.min, ...point(box.min) },
        max: { ...box.max, ...point(box.max) },
        ...(box.points ? { points: box.points.map(point) } : {}),
      })),
    })),
  };
}