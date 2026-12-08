import { buildCirculationAxonometric, type CirculationLevel } from "./circulation-axonometric";

export type CirculationWorkerResponse =
  | { ok: true; data: ReturnType<typeof buildCirculationAxonometric> }
  | { ok: false; error: string };

type WorkerScope = {
  onmessage: ((event: MessageEvent<CirculationLevel[]>) => void) | null;
  postMessage: (message: CirculationWorkerResponse) => void;
};

const scope = self as unknown as WorkerScope;
scope.onmessage = (event) => {
  try {
    scope.postMessage({ ok: true, data: buildCirculationAxonometric(event.data) });
  } catch (error) {
    scope.postMessage({ ok: false, error: error instanceof Error ? error.message : String(error) });
  }
};

export {};
