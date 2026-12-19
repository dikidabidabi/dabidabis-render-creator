import type { DetailView } from "./detail3d-edit";

export type ManualCameraVector = { x: number; y: number; z: number };
export type ManualCameraPoint = "camera" | "target";
export const MANUAL_CAMERA_FOCAL_MIN_MM = 16;
export const MANUAL_CAMERA_FOCAL_MAX_MM = 120;
export const MANUAL_CAMERA_FOCAL_DEFAULT_MM = 35;
export const MANUAL_CAMERA_RATIOS = [
  { value: "16:9", label: "Lanskap 16:9", aspect: 16 / 9 },
  { value: "4:3", label: "Lanskap 4:3", aspect: 4 / 3 },
  { value: "1:1", label: "Persegi 1:1", aspect: 1 },
  { value: "3:4", label: "Portrait 3:4", aspect: 3 / 4 },
  { value: "9:16", label: "Portrait 9:16", aspect: 9 / 16 },
] as const;

/** Fit the entire camera frame inside the stage without stretching the model. */
export function manualCameraFrame(width: number, height: number, aspect: number) {
  const frameWidth = Math.min(width, height * aspect);
  return { width: frameWidth, height: frameWidth / aspect };
}

/** Calibrate the reference lens to the existing 40° vertical view. */
export function manualCameraFov(focalLengthMm: number): number {
  const focal = Number.isFinite(focalLengthMm)
    ? Math.max(MANUAL_CAMERA_FOCAL_MIN_MM, Math.min(MANUAL_CAMERA_FOCAL_MAX_MM, focalLengthMm))
    : MANUAL_CAMERA_FOCAL_DEFAULT_MM;
  return 2 * Math.atan(Math.tan(20 * Math.PI / 180) * MANUAL_CAMERA_FOCAL_DEFAULT_MM / focal) * 180 / Math.PI;
}
export type ManualCamera = {
  id: string;
  name: string;
  position: ManualCameraVector;
  target: ManualCameraVector;
};

const PLACEMENT_VIEWS: DetailView[] = ["top", "bottom", "south", "north", "west", "east"];

export function canPlaceManualCamera(view: DetailView): boolean {
  return PLACEMENT_VIEWS.includes(view);
}

/** Three.js uses Y for height; the architectural vertical axis is Z. */
export function manualCameraPlacementPoint(point: ManualCameraVector, floorElevationM: number): ManualCameraVector {
  return { ...point, y: floorElevationM + 1.7 };
}

export function moveManualCameraPoint(
  cameras: ManualCamera[],
  cameraId: string,
  point: ManualCameraPoint,
  delta: ManualCameraVector,
): ManualCamera[] {
  if (!Object.values(delta).every(Number.isFinite)) return cameras;
  return cameras.map((camera) => camera.id !== cameraId ? camera : {
    ...camera,
    ...(point === "camera"
      ? { position: { x: camera.position.x + delta.x, y: camera.position.y + delta.y, z: camera.position.z + delta.z } }
      : { target: { x: camera.target.x + delta.x, y: camera.target.y + delta.y, z: camera.target.z + delta.z } }),
  });
}

export function removeManualCamera(cameras: ManualCamera[], cameraId: string): ManualCamera[] {
  return cameras.filter((camera) => camera.id !== cameraId);
}

function isVector(value: unknown): value is ManualCameraVector {
  if (!value || typeof value !== "object") return false;
  const vector = value as Record<string, unknown>;
  return [vector.x, vector.y, vector.z].every((coordinate) => typeof coordinate === "number" && Number.isFinite(coordinate));
}

export function parseManualCameras(value: unknown): ManualCamera[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const camera = item as Record<string, unknown>;
    if (typeof camera.id !== "string" || !camera.id || seen.has(camera.id)) return [];
    if (typeof camera.name !== "string" || !isVector(camera.position) || !isVector(camera.target)) return [];
    seen.add(camera.id);
    return [{ id: camera.id, name: camera.name, position: camera.position, target: camera.target }];
  });
}