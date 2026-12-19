// Web Worker chạy ONNX Runtime Web (WASM) cho khe mô hình nhận diện (AI-01, M4-MODEL-SLOT).
// Nạp bằng `new Worker(new URL('./onnx-worker.ts', import.meta.url), { type: 'module' })`
// qua createWorkerDetector() trong shared/ai/detector.ts. Mỗi lúc chỉ một inference:
// khung mới tới khi đang chạy thì giữ khung mới nhất trong hàng đợi và bỏ khung cũ.
import {
  DetectorError,
  assertValidManifest,
  postProcess,
  preprocessImage,
} from './detector.ts';
import type {
  Detection,
  DetectorErrorCode,
  ModelManifest,
  WorkerDetectMessage,
  WorkerDetectErrorMessage,
  WorkerLoadErrorMessage,
  WorkerRequest,
  WorkerRequestMessages,
  WorkerResultMessage,
  WorkerReadyMessage,
} from './detector.ts';

interface OrtTensorLike {
  data: Float32Array | number[];
  dims: number[];
}

interface OrtSessionLike {
  inputNames: string[];
  outputNames: string[];
  run(feeds: Record<string, unknown>): Promise<Record<string, OrtTensorLike>>;
}

interface OrtModuleLike {
  env: { wasm: { numThreads: number; simd: boolean; wasmPaths?: string | string[] } };
  Tensor: new (type: 'float32', data: Float32Array, dims: readonly number[]) => unknown;
  InferenceSession: {
    create(bytes: Uint8Array, options: { executionProviders: string[]; graphOptimizationLevel?: string }): Promise<OrtSessionLike>;
  };
}

const scope = globalThis as unknown as {
  onmessage: ((event: { data: WorkerRequest }) => void) | null;
  postMessage(message: unknown, transfer?: Transferable[]): void;
};

let ortModule: OrtModuleLike | null = null;
let session: OrtSessionLike | null = null;
let manifest: ModelManifest | null = null;
let running = false;
let queued: WorkerDetectMessage | null = null;

function errorInfo(error: unknown): { code: DetectorErrorCode; message: string } {
  if (error instanceof DetectorError) return { code: error.code, message: error.message };
  const message = error instanceof Error ? error.message : String(error);
  return { code: 'WORKER_ERROR', message };
}

async function handleLoad(message: WorkerRequestMessages): Promise<void> {
  try {
    const checked = assertValidManifest(message.manifest);
    const ort = (await import('onnxruntime-web')) as unknown as OrtModuleLike;
    ortModule = ort;
    const wasm = ort.env.wasm;
    wasm.numThreads = message.options?.numThreads ?? 1;
    wasm.simd = true;
    if (message.options?.wasmPaths !== undefined) wasm.wasmPaths = message.options.wasmPaths;
    const bytes = message.bytes instanceof Uint8Array ? message.bytes : new Uint8Array(message.bytes as ArrayBuffer);
    if (bytes.byteLength === 0) {
      throw new DetectorError('MODEL_MISSING', `Thiếu tệp mô hình cho ${checked.name}.`);
    }
    session = await ort.InferenceSession.create(bytes, {
      executionProviders: ['wasm'],
      graphOptimizationLevel: 'all',
    });
    manifest = checked;
    running = false;
    queued = null;
    const ready: WorkerReadyMessage = { type: 'ready' };
    scope.postMessage(ready);
  } catch (error) {
    session = null;
    manifest = null;
    const { code, message: text } = errorInfo(error);
    const failure: WorkerLoadErrorMessage = { type: 'load-error', code, message: text };
    scope.postMessage(failure);
  }
}

async function runDetect(message: WorkerDetectMessage): Promise<void> {
  running = true;
  const started = typeof performance !== 'undefined' ? performance.now() : Date.now();
  try {
    if (!session || !manifest || !ortModule) {
      throw new DetectorError('NOT_LOADED', 'Worker chưa có mô hình.');
    }
    const image = {
      data: message.image.data,
      width: message.image.width,
      height: message.image.height,
      channels: 4,
    };
    const preprocessed = preprocessImage(image, manifest.input);
    const inputName = manifest.output.inputName ?? session.inputNames[0];
    const outputName = manifest.output.outputName ?? session.outputNames[0];
    const tensor = new ortModule.Tensor('float32', preprocessed.data, preprocessed.dims);
    const feeds: Record<string, unknown> = {};
    feeds[inputName] = tensor;
    const raw = await session.run(feeds);
    const output = raw[outputName] ?? raw[session.outputNames[0]];
    if (!output) throw new DetectorError('BAD_OUTPUT', `Không thấy tensor đầu ra ${outputName}.`);
    const detections: Detection[] = postProcess(
      manifest,
      { data: output.data, dims: output.dims },
      {
        originalWidth: message.image.width,
        originalHeight: message.image.height,
        frameId: message.frameId,
        transform: preprocessed.transform,
      },
      {
        scoreThreshold: message.scoreThreshold ?? 0.25,
        iouThreshold: message.iouThreshold ?? 0.45,
      },
    );
    const timingMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - started;
    const result: WorkerResultMessage = {
      type: 'result',
      id: message.id,
      frameId: message.frameId,
      status: detections.length > 0 ? 'ok' : 'empty',
      detections,
      timingMs,
    };
    scope.postMessage(result);
  } catch (error) {
    const { code, message: text } = errorInfo(error);
    const failure: WorkerDetectErrorMessage = { type: 'detect-error', id: message.id, code, message: text };
    scope.postMessage(failure);
  } finally {
    running = false;
    if (queued) {
      const next = queued;
      queued = null;
      void runDetect(next);
    }
  }
}

scope.onmessage = (event: { data: WorkerRequest }): void => {
  const message = event?.data;
  if (!message || typeof message !== 'object') return;
  if (message.type === 'load') {
    void handleLoad(message);
    return;
  }
  if (message.type === 'detect') {
    if (running) {
      // Bỏ khung chờ cũ, chỉ giữ khung mới nhất (mỗi lúc một inference).
      queued = message;
      return;
    }
    void runDetect(message);
    return;
  }
  if (message.type === 'dispose') {
    queued = null;
    session = null;
    manifest = null;
    running = false;
  }
};
