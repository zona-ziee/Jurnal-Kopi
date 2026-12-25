/// <reference types="vite/client" />

declare module 'onnxruntime-web' {
  export const env: {
    wasm: {
      numThreads?: number;
      simd?: boolean;
    };
  };
}
