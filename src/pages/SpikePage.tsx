import { useState, useRef } from 'react';
import { removeBackground, type Config } from '@imgly/background-removal';
import * as ort from 'onnxruntime-web';
import { cleanMaskLargestComponent, inspectAlpha, type AlphaInspection } from '../lib/imageMask';
import type { ApiResponse } from '../types/cup';

interface UploadResult {
  fileId: string;
  bytes: number;
  thumbnailUrl: string;
  lh3Url: string;
}

interface PastedImageInfo {
  source: 'paste' | 'clipboard-api' | 'file-input';
  mimeType: string;
  bytes: number;
  width: number;
  height: number;
  alpha: AlphaInspection;
  previewUrl: string;
}

interface BenchmarkRecord {
  run1Ms: number | null;
  run2Ms: number | null;
}

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function resizeImageToMax(file: Blob, maxSide: number): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context tidak tersedia.');
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Gagal mengonversi gambar.'))),
      'image/png'
    );
  });
}

async function blobToWebpDataUrl(
  blob: Blob,
  maxSide: number,
  quality = 0.85
): Promise<{ dataUrl: string; bytes: number }> {
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context tidak tersedia.');
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const webpBlob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Gagal export WebP.'))),
      'image/webp',
      quality
    );
  });

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Gagal membaca DataURL.'));
    reader.readAsDataURL(webpBlob);
  });

  return { dataUrl, bytes: webpBlob.size };
}

async function analyzeBlobPixels(blob: Blob): Promise<{
  width: number;
  height: number;
  alpha: AlphaInspection;
  imageData: ImageData;
}> {
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context tidak tersedia.');
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();

  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const alpha = inspectAlpha(imageData.data);
  return { width: canvas.width, height: canvas.height, alpha, imageData };
}

async function imageDataToPngBlob(width: number, height: number, data: Uint8ClampedArray): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context tidak tersedia.');
  const imgData = new ImageData(new Uint8ClampedArray(data), width, height);
  ctx.putImageData(imgData, 0, 0);
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Gagal membuat PNG bersih.'))), 'image/png');
  });
}

export default function SpikePage() {
  const [apiUrl, setApiUrl] = useState<string>(
    () => localStorage.getItem('cj_test_api_url') ?? import.meta.env.VITE_API_URL ?? ''
  );
  const [apiToken, setApiToken] = useState<string>(
    () => localStorage.getItem('cj_test_api_token') ?? import.meta.env.VITE_API_TOKEN ?? ''
  );

  // Environment / WASM / WebGPU diagnostics
  const isolated = typeof window !== 'undefined' ? window.crossOriginIsolated : false;
  const hwThreads = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency ?? 1 : 1;
  const hasWebGpu = typeof navigator !== 'undefined' && 'gpu' in navigator;
  const [ortThreads, setOrtThreads] = useState<number>(() => (isolated ? Math.min(4, hwThreads) : 1));

  // Paste / PNG Subject Copy test
  const [pastedInfo, setPastedInfo] = useState<PastedImageInfo | null>(null);
  const [pasteError, setPasteError] = useState<string>('');
  const pasteBoxRef = useRef<HTMLDivElement>(null);
  const pngInputRef = useRef<HTMLInputElement>(null);

  // Background removal benchmarks & mask cleanup
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [originalUrl, setOriginalUrl] = useState<string>('');
  const [processing, setProcessing] = useState(false);
  const [activeTestLabel, setActiveTestLabel] = useState<string>('');
  const [progressText, setProgressText] = useState<string>('');
  const [downloadedBytes, setDownloadedBytes] = useState<number>(0);
  const [progressTotalBytes, setProgressTotalBytes] = useState<number>(0);

  const [fp16Bench, setFp16Bench] = useState<BenchmarkRecord>({ run1Ms: null, run2Ms: null });
  const [quint8Bench, setQuint8Bench] = useState<BenchmarkRecord>({ run1Ms: null, run2Ms: null });
  const [gpuMs, setGpuMs] = useState<number | null>(null);
  const [gpuResultUrl, setGpuResultUrl] = useState<string>('');
  const [gpuError, setGpuError] = useState<string>('');

  const [rawResultUrl, setRawResultUrl] = useState<string>('');
  const [cleanedResultUrl, setCleanedResultUrl] = useState<string>('');
  const [cleanStats, setCleanStats] = useState<{
    componentCount: number;
    keptPixels: number;
    removedPixels: number;
  } | null>(null);

  const [webpDataUrl, setWebpDataUrl] = useState<string>('');
  const [webpBytes, setWebpBytes] = useState<number>(0);
  const [bgError, setBgError] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Apps Script test state
  const [pingLoading, setPingLoading] = useState(false);
  const [pingResult, setPingResult] = useState<string>('');
  const [uploadLoading, setUploadLoading] = useState(false);
  const [uploadResult, setUploadResult] = useState<UploadResult | null>(null);
  const [uploadError, setUploadError] = useState<string>('');
  const [thumbStatus, setThumbStatus] = useState<'idle' | 'loaded' | 'error'>('idle');
  const [lh3Status, setLh3Status] = useState<'idle' | 'loaded' | 'error'>('idle');
  const [fallbackDataUrl, setFallbackDataUrl] = useState<string>('');
  const [fallbackLoading, setFallbackLoading] = useState(false);

  const saveConfig = (url: string, token: string) => {
    setApiUrl(url);
    setApiToken(token);
    localStorage.setItem('cj_test_api_url', url);
    localStorage.setItem('cj_test_api_token', token);
  };

  const inspectIncomingBlob = async (blob: Blob, source: PastedImageInfo['source']) => {
    setPasteError('');
    try {
      const { width, height, alpha } = await analyzeBlobPixels(blob);
      const previewUrl = URL.createObjectURL(blob);
      setPastedInfo({
        source,
        mimeType: blob.type || '(tidak diketahui)',
        bytes: blob.size,
        width,
        height,
        alpha,
        previewUrl
      });

      const webp = await blobToWebpDataUrl(blob, 512, 0.85);
      setWebpDataUrl(webp.dataUrl);
      setWebpBytes(webp.bytes);
    } catch (err) {
      setPasteError(err instanceof Error ? err.message : String(err));
    }
  };

  const handlePasteEvent = async (e: React.ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    const el = e.currentTarget;
    el.innerHTML = '';
    setPasteError('');

    const files = Array.from(e.clipboardData?.files ?? []);
    const imgFile = files.find((f) => f.type.startsWith('image/'));
    if (imgFile) {
      await inspectIncomingBlob(imgFile, 'paste');
      return;
    }

    const items = Array.from(e.clipboardData?.items ?? []);
    const imgItem = items.find((item) => item.type.startsWith('image/'));
    if (imgItem) {
      const file = imgItem.getAsFile();
      if (file) {
        await inspectIncomingBlob(file, 'paste');
        return;
      }
    }

    // Fallback: Safari sometimes pastes HTML <img> tag
    const html = e.clipboardData?.getData('text/html') ?? '';
    const srcMatch = html.match(/src=["']([^"']+)["']/i);
    if (srcMatch?.[1]) {
      try {
        const res = await fetch(srcMatch[1]);
        const blob = await res.blob();
        if (blob.type.startsWith('image/')) {
          await inspectIncomingBlob(blob, 'paste');
          return;
        }
      } catch {
        // fall through to not-an-image error
      }
    }

    setPasteError('Yang ditempel bukan gambar');
  };

  const handlePasteInputCleanup = (e: React.FormEvent<HTMLDivElement>) => {
    if (e.currentTarget.innerHTML !== '') {
      e.currentTarget.innerHTML = '';
    }
  };

  const handleClipboardRead = async () => {
    setPasteError('');
    if (!navigator.clipboard || typeof navigator.clipboard.read !== 'function') {
      setPasteError('navigator.clipboard.read() tidak tersedia di browser ini.');
      return;
    }
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imageType = item.types.find((t) => t.startsWith('image/'));
        if (imageType) {
          const blob = await item.getType(imageType);
          await inspectIncomingBlob(blob, 'clipboard-api');
          return;
        }
      }
      setPasteError('Yang ditempel bukan gambar');
    } catch (err) {
      setPasteError(`navigator.clipboard.read() gagal: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handlePngFileInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await inspectIncomingBlob(file, 'file-input');
    e.target.value = '';
  };

  const handleSourceFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSourceFile(file);
    setOriginalUrl(URL.createObjectURL(file));
    setBgError('');
    setGpuError('');
  };

  const runModelOnce = async (
    file: File,
    model: 'isnet_fp16' | 'isnet_quint8',
    device: 'cpu' | 'gpu',
    label: string
  ): Promise<number> => {
    setActiveTestLabel(label);
    setProgressText('Menyiapkan gambar...');
    const perfBeforeCount = performance.getEntriesByType('resource').length;
    const totalsByKey = new Map<string, number>();

    const startTime = performance.now();
    const resizedPng = await resizeImageToMax(file, 1024);

    const config: Config = {
      model,
      device,
      progress: (key: string, current: number, total: number) => {
        if (total > 0) {
          totalsByKey.set(key, total);
          const sumTotal = Array.from(totalsByKey.values()).reduce((a, b) => a + b, 0);
          setProgressTotalBytes(sumTotal);
          const pct = Math.min(100, Math.round((current / total) * 100));
          setProgressText(`${key}: ${pct}%`);
        } else {
          setProgressText(`Memproses: ${key}`);
        }
      }
    };

    const outputBlob = await removeBackground(resizedPng, config);
    const elapsed = Math.round(performance.now() - startTime);

    const entries = performance.getEntriesByType('resource').slice(perfBeforeCount) as PerformanceResourceTiming[];
    const netBytes = entries.reduce((acc, entry) => {
      const size = entry.transferSize > 0 ? entry.transferSize : entry.encodedBodySize;
      return acc + (size || 0);
    }, 0);
    setDownloadedBytes(netBytes);

    const configuredThreads = ort.env.wasm.numThreads ?? (isolated ? hwThreads : 1);
    setOrtThreads(configuredThreads);

    const rawUrl = URL.createObjectURL(outputBlob);
    if (device === 'gpu') {
      setGpuResultUrl(rawUrl);
    } else {
      setRawResultUrl(rawUrl);
    }

    const analyzed = await analyzeBlobPixels(outputBlob);
    const cleaned = cleanMaskLargestComponent(analyzed.width, analyzed.height, analyzed.imageData.data, 128);
    setCleanStats({
      componentCount: cleaned.componentCount,
      keptPixels: cleaned.keptPixels,
      removedPixels: cleaned.removedPixels
    });

    const cleanedBlob = await imageDataToPngBlob(analyzed.width, analyzed.height, cleaned.data);
    setCleanedResultUrl(URL.createObjectURL(cleanedBlob));

    const webp = await blobToWebpDataUrl(cleanedBlob, 512, 0.85);
    setWebpDataUrl(webp.dataUrl);
    setWebpBytes(webp.bytes);

    return elapsed;
  };

  const handleRunBenchmark = async (model: 'isnet_fp16' | 'isnet_quint8') => {
    if (!sourceFile) {
      setBgError('Pilih foto kopi terlebih dahulu.');
      return;
    }
    setProcessing(true);
    setBgError('');
    try {
      const run1 = await runModelOnce(sourceFile, model, 'cpu', `${model} (Run 1)`);
      if (model === 'isnet_fp16') {
        setFp16Bench((prev) => ({ ...prev, run1Ms: run1 }));
      } else {
        setQuint8Bench((prev) => ({ ...prev, run1Ms: run1 }));
      }

      const run2 = await runModelOnce(sourceFile, model, 'cpu', `${model} (Run 2 — cached)`);
      if (model === 'isnet_fp16') {
        setFp16Bench({ run1Ms: run1, run2Ms: run2 });
      } else {
        setQuint8Bench({ run1Ms: run1, run2Ms: run2 });
      }
      setProgressText('Benchmark selesai');
    } catch (err) {
      setBgError(err instanceof Error ? err.message : String(err));
      setProgressText('Gagal');
    } finally {
      setProcessing(false);
      setActiveTestLabel('');
    }
  };

  const handleRunGpuTest = async () => {
    if (!sourceFile) {
      setGpuError('Pilih foto kopi terlebih dahulu.');
      return;
    }
    setProcessing(true);
    setGpuError('');
    try {
      const ms = await runModelOnce(sourceFile, 'isnet_fp16', 'gpu', 'isnet_fp16 (device: gpu)');
      setGpuMs(ms);
      setProgressText('Tes GPU selesai');
    } catch (err) {
      setGpuError(err instanceof Error ? err.message : String(err));
      setProgressText('GPU gagal');
    } finally {
      setProcessing(false);
      setActiveTestLabel('');
    }
  };

  const handlePing = async () => {
    if (!apiUrl.trim()) {
      setPingResult('Error: VITE_API_URL belum diisi.');
      return;
    }
    setPingLoading(true);
    setPingResult('');
    const t0 = performance.now();
    try {
      const getUrl = `${apiUrl.trim()}?action=ping&token=${encodeURIComponent(apiToken.trim())}`;
      const getRes = await fetch(getUrl, { method: 'GET' });
      const getJson = (await getRes.json()) as ApiResponse;
      const getMs = Math.round(performance.now() - t0);

      const t1 = performance.now();
      const postRes = await fetch(apiUrl.trim(), {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: 'ping', token: apiToken.trim() })
      });
      const postJson = (await postRes.json()) as ApiResponse;
      const postMs = Math.round(performance.now() - t1);

      setPingResult(
        `GET (${getMs} ms): ${JSON.stringify(getJson)}\nPOST (${postMs} ms): ${JSON.stringify(postJson)}`
      );
    } catch (err) {
      setPingResult(`Fetch gagal: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setPingLoading(false);
    }
  };

  const handleUploadDrive = async () => {
    if (!apiUrl.trim()) {
      setUploadError('API URL wajib diisi.');
      return;
    }
    if (!webpDataUrl) {
      setUploadError('Tempel/pilih stiker atau proses foto terlebih dahulu.');
      return;
    }
    setUploadLoading(true);
    setUploadError('');
    setUploadResult(null);
    setThumbStatus('idle');
    setLh3Status('idle');
    setFallbackDataUrl('');

    try {
      const res = await fetch(apiUrl.trim(), {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: 'uploadTest',
          token: apiToken.trim(),
          imageBase64: webpDataUrl,
          mimeType: 'image/webp',
          filename: `uji-tahap0b-${Date.now()}.webp`
        })
      });
      const json = (await res.json()) as ApiResponse<UploadResult>;
      if (!json.ok || !json.data) {
        throw new Error(json.error || 'Upload gagal tanpa pesan error.');
      }
      setUploadResult(json.data);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : String(err));
    } finally {
      setUploadLoading(false);
    }
  };

  const handleFallbackGetImage = async () => {
    if (!uploadResult?.fileId || !apiUrl.trim()) return;
    setFallbackLoading(true);
    setUploadError('');
    try {
      const url = `${apiUrl.trim()}?action=getImage&fileId=${encodeURIComponent(uploadResult.fileId)}&token=${encodeURIComponent(apiToken.trim())}`;
      const res = await fetch(url, { method: 'GET' });
      const json = (await res.json()) as ApiResponse<{ dataUrl: string }>;
      if (!json.ok || !json.data?.dataUrl) {
        throw new Error(json.error || 'Gagal mengambil base64 gambar.');
      }
      setFallbackDataUrl(json.data.dataUrl);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : String(err));
    } finally {
      setFallbackLoading(false);
    }
  };

  return (
    <main className="mx-auto min-h-dvh max-w-md px-4 pt-5 pb-12 space-y-5">
      <header className="flex items-center justify-between border-b-[1.5px] border-ink pb-3">
        <div>
          <span className="label-kecil">Tahap 0B — Halaman Uji HTTPS</span>
          <h1 className="font-display text-2xl">Spike &amp; Benchmark</h1>
        </div>
        <a
          href="#/"
          className="min-h-[44px] inline-flex items-center border border-ink px-3 text-xs font-semibold uppercase tracking-wider"
        >
          Ke App
        </a>
      </header>

      {/* Diagnostics */}
      <section className="border-[1.5px] border-ink p-4 space-y-3">
        <h2 className="font-display text-base">Diagnostik Browser &amp; WASM</h2>
        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="border border-hair p-2.5">
            <div className="label-kecil">crossOriginIsolated</div>
            <div className="mt-0.5 font-mono font-semibold">{String(isolated)}</div>
          </div>
          <div className="border border-hair p-2.5">
            <div className="label-kecil">Mode Thread WASM</div>
            <div className="mt-0.5 font-mono font-semibold">
              {isolated ? `Multi (${ortThreads})` : `Single (${ortThreads})`}
            </div>
          </div>
          <div className="border border-hair p-2.5">
            <div className="label-kecil">&apos;gpu&apos; in navigator</div>
            <div className="mt-0.5 font-mono font-semibold">{String(hasWebGpu)}</div>
          </div>
          <div className="border border-hair p-2.5">
            <div className="label-kecil">CPU Threads</div>
            <div className="mt-0.5 font-mono font-semibold">{hwThreads}</div>
          </div>
          <div className="border border-hair p-2.5">
            <div className="label-kecil">Unduhan (Perf API)</div>
            <div className="mt-0.5 font-mono font-semibold">{formatBytes(downloadedBytes)}</div>
          </div>
          <div className="border border-hair p-2.5">
            <div className="label-kecil">Total Aset Model</div>
            <div className="mt-0.5 font-mono font-semibold">{formatBytes(progressTotalBytes)}</div>
          </div>
        </div>
      </section>

      {/* 1. Kotak Tempel (iOS Copy Subject) */}
      <section className="border-[1.5px] border-ink p-4 space-y-3">
        <h2 className="font-display text-base">1. Uji Kotak Tempel (Salin Subjek iOS)</h2>
        <p className="text-xs text-[var(--fg-muted)]">
          Tahan subjek cangkir di Foto iPhone &rarr; <strong>Salin</strong>, lalu tempel di kotak di bawah. Kotak otomatis bersih setelah tempel.
        </p>

        <div
          ref={pasteBoxRef}
          contentEditable
          suppressContentEditableWarning
          data-placeholder="Ketuk di sini lalu Tempel (Paste)..."
          onPaste={handlePasteEvent}
          onInput={handlePasteInputCleanup}
          className="paste-box min-h-[64px] w-full border border-dashed border-ink p-3 text-xs outline-none"
        />

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleClipboardRead}
            className="min-h-[44px] bg-[var(--fg-ink)] text-[var(--bg-paper)] px-3 py-2 text-xs font-semibold uppercase tracking-wider"
          >
            clipboard.read()
          </button>
          <button
            type="button"
            onClick={() => pngInputRef.current?.click()}
            className="min-h-[44px] border border-ink px-3 py-2 text-xs font-semibold uppercase tracking-wider"
          >
            Pilih Berkas PNG
          </button>
        </div>
        <input
          ref={pngInputRef}
          type="file"
          accept="image/png,image/*"
          onChange={handlePngFileInput}
          className="hidden"
        />

        {pasteError && (
          <div className="border-[1.5px] border-ink p-3 text-xs font-medium">
            ! {pasteError}
          </div>
        )}

        {pastedInfo && (
          <div className="space-y-2 border border-hair p-3 text-xs">
            <div className="grid grid-cols-2 gap-1.5">
              <div><span className="text-[var(--fg-muted)]">Sumber:</span> <strong>{pastedInfo.source}</strong></div>
              <div><span className="text-[var(--fg-muted)]">MIME:</span> <span className="font-mono">{pastedInfo.mimeType}</span></div>
              <div><span className="text-[var(--fg-muted)]">Ukuran:</span> {formatBytes(pastedInfo.bytes)}</div>
              <div><span className="text-[var(--fg-muted)]">Dimensi:</span> {pastedInfo.width} &times; {pastedInfo.height}</div>
              <div className="col-span-2">
                <span className="text-[var(--fg-muted)]">Kanal Alpha:</span>{' '}
                <strong>{pastedInfo.alpha.hasTransparency ? 'YA (Transparan)' : 'TIDAK (Opaque)'}</strong>{' '}
                <span className="text-[var(--fg-muted)]">
                  (alpha=0: {pastedInfo.alpha.transparentPixels}, semi: {pastedInfo.alpha.semiTransparentPixels})
                </span>
              </div>
            </div>
            <div className="checkerboard mx-auto aspect-square w-36 overflow-hidden border border-hair">
              <img src={pastedInfo.previewUrl} alt="Pasted" className="h-full w-full object-contain" />
            </div>
          </div>
        )}
      </section>

      {/* 2. Benchmark Model & GPU & Pembersihan */}
      <section className="border-[1.5px] border-ink p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-base">2. Benchmark Model &amp; GPU</h2>
          {webpBytes > 0 && <span className="text-xs text-[var(--fg-muted)]">WebP: {formatBytes(webpBytes)}</span>}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleSourceFileSelect}
          className="hidden"
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={processing}
          className="min-h-[44px] w-full border border-ink px-4 py-2 text-xs font-semibold uppercase tracking-wider disabled:opacity-50"
        >
          {sourceFile ? `Foto: ${sourceFile.name} (${formatBytes(sourceFile.size)})` : 'Pilih Foto Uji'}
        </button>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => handleRunBenchmark('isnet_fp16')}
            disabled={processing || !sourceFile}
            className="min-h-[44px] bg-[var(--fg-ink)] text-[var(--bg-paper)] px-3 py-2 text-xs font-semibold uppercase tracking-wider disabled:opacity-40"
          >
            isnet_fp16 (2&times;)
          </button>
          <button
            type="button"
            onClick={() => handleRunBenchmark('isnet_quint8')}
            disabled={processing || !sourceFile}
            className="min-h-[44px] bg-[var(--fg-ink)] text-[var(--bg-paper)] px-3 py-2 text-xs font-semibold uppercase tracking-wider disabled:opacity-40"
          >
            isnet_quint8 (2&times;)
          </button>
        </div>

        <button
          type="button"
          onClick={handleRunGpuTest}
          disabled={processing || !sourceFile || !hasWebGpu}
          className="min-h-[44px] w-full border border-ink px-3 py-2 text-xs font-semibold uppercase tracking-wider disabled:opacity-40"
        >
          {hasWebGpu ? "Tes device: 'gpu' (isnet_fp16)" : "device: 'gpu' tidak tersedia"}
        </button>

        {processing && (
          <div className="hatch-loading border border-ink p-3 text-xs">
            Menjalankan: <strong>{activeTestLabel}</strong> — {progressText}
          </div>
        )}

        <div className="border border-hair p-3 text-xs space-y-1.5">
          <div className="flex justify-between">
            <span className="text-[var(--fg-muted)]">isnet_fp16 (Run 1 / Run 2):</span>
            <span className="font-mono font-semibold">
              {fp16Bench.run1Ms !== null ? `${(fp16Bench.run1Ms / 1000).toFixed(2)}s` : '-'} /{' '}
              {fp16Bench.run2Ms !== null ? `${(fp16Bench.run2Ms / 1000).toFixed(2)}s` : '-'}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-[var(--fg-muted)]">isnet_quint8 (Run 1 / Run 2):</span>
            <span className="font-mono font-semibold">
              {quint8Bench.run1Ms !== null ? `${(quint8Bench.run1Ms / 1000).toFixed(2)}s` : '-'} /{' '}
              {quint8Bench.run2Ms !== null ? `${(quint8Bench.run2Ms / 1000).toFixed(2)}s` : '-'}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-[var(--fg-muted)]">device: &apos;gpu&apos; (fp16):</span>
            <span className="font-mono font-semibold">
              {gpuMs !== null ? `${(gpuMs / 1000).toFixed(2)}s` : '-'}
            </span>
          </div>
        </div>

        {(bgError || gpuError) && (
          <div className="border-[1.5px] border-ink p-3 text-xs font-medium">
            ! {bgError || gpuError}
          </div>
        )}

        {cleanStats && (
          <div className="border border-hair p-3 text-xs">
            Pembersihan: <strong>{cleanStats.componentCount}</strong> komponen,{' '}
            <strong>{cleanStats.keptPixels.toLocaleString()}</strong> px dipertahankan,{' '}
            <strong>{cleanStats.removedPixels.toLocaleString()}</strong> px dibuang.
          </div>
        )}

        {(originalUrl || rawResultUrl || cleanedResultUrl || gpuResultUrl) && (
          <div className="grid grid-cols-2 gap-3">
            {originalUrl && (
              <div className="space-y-1">
                <div className="label-kecil">Asli</div>
                <div className="aspect-square overflow-hidden border border-hair">
                  <img src={originalUrl} alt="Asli" className="h-full w-full object-contain" />
                </div>
              </div>
            )}
            {rawResultUrl && (
              <div className="space-y-1">
                <div className="label-kecil">Mentah</div>
                <div className="checkerboard aspect-square overflow-hidden border border-hair">
                  <img src={rawResultUrl} alt="Mentah" className="h-full w-full object-contain" />
                </div>
              </div>
            )}
            {cleanedResultUrl && (
              <div className="space-y-1">
                <div className="label-kecil">Sesudah Bersih</div>
                <div className="checkerboard aspect-square overflow-hidden border border-hair">
                  <img src={cleanedResultUrl} alt="Bersih" className="h-full w-full object-contain" />
                </div>
              </div>
            )}
            {gpuResultUrl && (
              <div className="space-y-1">
                <div className="label-kecil">Hasil GPU</div>
                <div className="checkerboard aspect-square overflow-hidden border border-hair">
                  <img src={gpuResultUrl} alt="GPU" className="h-full w-full object-contain" />
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* 3. Apps Script & Drive test */}
      <section className="border-[1.5px] border-ink p-4 space-y-3">
        <h2 className="font-display text-base">3. Uji Apps Script &amp; Drive</h2>

        <div className="space-y-2">
          <label className="block">
            <span className="label-kecil">URL Web App (/exec)</span>
            <input
              type="url"
              value={apiUrl}
              onChange={(e) => saveConfig(e.target.value, apiToken)}
              placeholder="https://script.google.com/macros/s/.../exec"
              className="mt-1 min-h-[44px] w-full rounded-[2px] border border-ink bg-transparent px-3 py-2 text-xs outline-none"
            />
          </label>
          <label className="block">
            <span className="label-kecil">API Token</span>
            <input
              type="text"
              value={apiToken}
              onChange={(e) => saveConfig(apiUrl, e.target.value)}
              placeholder="Token dari Script Properties"
              className="mt-1 min-h-[44px] w-full rounded-[2px] border border-ink bg-transparent px-3 py-2 text-xs outline-none"
            />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handlePing}
            disabled={pingLoading}
            className="min-h-[44px] border border-ink px-3 py-2 text-xs font-semibold uppercase tracking-wider disabled:opacity-50"
          >
            {pingLoading ? 'Mengirim...' : 'Tes Ping'}
          </button>
          <button
            type="button"
            onClick={handleUploadDrive}
            disabled={uploadLoading || !webpDataUrl}
            className="min-h-[44px] bg-[var(--fg-ink)] text-[var(--bg-paper)] px-3 py-2 text-xs font-semibold uppercase tracking-wider disabled:opacity-40"
          >
            {uploadLoading ? 'Mengunggah...' : 'Upload Drive'}
          </button>
        </div>

        {pingResult && (
          <pre className="whitespace-pre-wrap break-all border border-hair p-3 text-[11px]">
            {pingResult}
          </pre>
        )}

        {uploadError && (
          <div className="border-[1.5px] border-ink p-3 text-xs font-medium">
            ! {uploadError}
          </div>
        )}

        {uploadResult && (
          <div className="space-y-3 border border-hair p-3">
            <div className="text-xs">
              File ID: <span className="font-mono">{uploadResult.fileId}</span> ({formatBytes(uploadResult.bytes)})
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <div className="label-kecil">Thumbnail ({thumbStatus})</div>
                <div className="checkerboard aspect-square overflow-hidden border border-hair">
                  <img
                    src={uploadResult.thumbnailUrl}
                    alt="Drive Thumbnail"
                    onLoad={() => setThumbStatus('loaded')}
                    onError={() => setThumbStatus('error')}
                    className="h-full w-full object-contain"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <div className="label-kecil">LH3 ({lh3Status})</div>
                <div className="checkerboard aspect-square overflow-hidden border border-hair">
                  <img
                    src={uploadResult.lh3Url}
                    alt="LH3 Thumbnail"
                    onLoad={() => setLh3Status('loaded')}
                    onError={() => setLh3Status('error')}
                    className="h-full w-full object-contain"
                  />
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={handleFallbackGetImage}
              disabled={fallbackLoading}
              className="min-h-[44px] w-full border border-ink px-3 py-2 text-xs font-semibold uppercase tracking-wider"
            >
              {fallbackLoading ? 'Mengambil base64...' : 'Tes Fallback getImage'}
            </button>

            {fallbackDataUrl && (
              <div className="checkerboard mx-auto aspect-square w-32 overflow-hidden border border-hair">
                <img src={fallbackDataUrl} alt="Fallback Base64" className="h-full w-full object-contain" />
              </div>
            )}
          </div>
        )}
      </section>
    </main>
  );
}
