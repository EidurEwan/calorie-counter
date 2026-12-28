import { normalizeBarcode } from '../lib/barcode';

export type CameraProblem = 'denied' | 'none' | 'insecure' | 'busy' | 'decoder';
export type CameraState = 'starting' | 'scanning' | CameraProblem;

interface Read { text: string; format: string }
type Decode = (image: ImageData) => Promise<Read | undefined>;

interface NativeDetector { detect(image: ImageData): Promise<{ rawValue: string; format: string }[]> }
interface NativeDetectorClass {
  new (options: { formats: string[] }): NativeDetector;
  getSupportedFormats(): Promise<string[]>;
}

const NATIVE_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];
const DECODE_EVERY_MS = 120;
const MAX_DECODE_WIDTH = 1024;

async function zxingDecode(): Promise<Decode> {
  const zxing = await import('./zxing');
  await zxing.loadZxing();
  return zxing.readWithZxing;
}

async function createDecoder(): Promise<Decode> {
  const Native = (globalThis as { BarcodeDetector?: NativeDetectorClass }).BarcodeDetector;
  if (!Native) return zxingDecode();
  let detector: NativeDetector;
  try {
    const supported = await Native.getSupportedFormats();
    if (!supported.includes('ean_13')) return zxingDecode();
    detector = new Native({ formats: NATIVE_FORMATS.filter((f) => supported.includes(f)) });
  } catch {
    return zxingDecode();
  }
  let fallback: Decode | undefined;
  return async (image) => {
    if (fallback) return fallback(image);
    try {
      const hit = (await detector.detect(image))[0];
      return hit && { text: hit.rawValue, format: hit.format };
    } catch {
      fallback = await zxingDecode();
      return fallback(image);
    }
  };
}

export function problemFrom(error: unknown): CameraProblem {
  const name = error instanceof Error ? error.name : '';
  if (name === 'NotAllowedError') return 'denied';
  if (name === 'SecurityError') return 'insecure';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'none';
  return 'busy';
}

/** Opens the back camera. If the signal aborts while the permission prompt is up, the late stream is stopped. */
export async function openCamera(media: Pick<MediaDevices, 'getUserMedia'>, signal: AbortSignal): Promise<MediaStream> {
  const stream = await media.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
  });
  const stop = () => stream.getTracks().forEach((t) => t.stop());
  if (signal.aborted) {
    stop();
    signal.throwIfAborted();
  }
  signal.addEventListener('abort', stop, { once: true });
  return stream;
}

/**
 * The part of the video frame to decode: the central area of what the user can see,
 * given that the video fills its box with object-fit: cover. Slightly larger than the drawn guide.
 */
export function cropRect(videoW: number, videoH: number, boxW: number, boxH: number) {
  const scale = Math.max(boxW / videoW, boxH / videoH);
  const w = Math.round((boxW / scale) * 0.92);
  const h = Math.round((boxH / scale) * 0.5);
  return { x: Math.round((videoW - w) / 2), y: Math.round((videoH - h) / 2), w, h };
}

/**
 * Accepts a code once two reads agree within 1.5 s. `ignore` is the product just handled:
 * it stays blocked until it has been out of view for a second, so it is not picked up again at once.
 */
export function createConfirmer(ignore?: string) {
  let last: { code: string; at: number } | undefined;
  let blocked = ignore;
  let blockedSeenAt: number | undefined;
  return (read: Read | undefined, now: number): string | undefined => {
    blockedSeenAt ??= now;
    if (blocked && now - blockedSeenAt >= 1000) blocked = undefined;
    const code = read && normalizeBarcode(read.text, read.format);
    if (!code) return undefined;
    if (code === blocked) {
      blockedSeenAt = now;
      return undefined;
    }
    const agreed = last?.code === code && now - last.at <= 1500;
    last = { code, at: now };
    return agreed ? code : undefined;
  };
}

function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done);
  });
}

interface ScanOptions {
  video: HTMLVideoElement;
  signal: AbortSignal;
  ignore?: string;
  onState(state: CameraState): void;
  onCode(code: string): void;
}

/** Runs the camera until a code is confirmed or the signal aborts. Never calls back after an abort. */
export async function scan({ video, signal, ignore, onState, onCode }: ScanOptions): Promise<void> {
  if (signal.aborted) return;
  const session = new AbortController();
  const end = () => session.abort();
  signal.addEventListener('abort', end, { once: true });
  const report = (state: CameraState) => { if (!signal.aborted) onState(state); };
  let stream: MediaStream | undefined;

  report('starting');
  try {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) return report('insecure');

    // Load alongside the permission prompt; a failure is dealt with below.
    const decoder = createDecoder().catch(() => undefined);
    stream = await openCamera(navigator.mediaDevices, session.signal);
    stream.getVideoTracks()[0]?.addEventListener('ended', () => {
      report('busy');
      end();
    });
    video.srcObject = stream;
    await video.play();
    const decode = await decoder;
    if (session.signal.aborted) return;
    if (!decode) return report('decoder');
    report('scanning');

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return report('decoder');
    const confirm = createConfirmer(ignore);
    let failures = 0;

    while (!session.signal.aborted) {
      const started = performance.now();
      if (video.readyState >= 2 && video.videoWidth && video.clientWidth) {
        const c = cropRect(video.videoWidth, video.videoHeight, video.clientWidth, video.clientHeight);
        const shrink = Math.min(1, MAX_DECODE_WIDTH / c.w);
        const w = Math.max(1, Math.round(c.w * shrink));
        const h = Math.max(1, Math.round(c.h * shrink));
        if (canvas.width !== w) canvas.width = w;
        if (canvas.height !== h) canvas.height = h;
        ctx.drawImage(video, c.x, c.y, c.w, c.h, 0, 0, w, h);
        let read: Read | undefined;
        try {
          // Awaited before the next frame is taken, so decodes never overlap.
          read = await decode(ctx.getImageData(0, 0, w, h));
          failures = 0;
        } catch {
          if (++failures >= 5) return report('decoder');
        }
        if (session.signal.aborted) return;
        const code = confirm(read, performance.now());
        if (code) return onCode(code);
      }
      await wait(Math.max(30, DECODE_EVERY_MS - (performance.now() - started)), session.signal);
    }
  } catch (e) {
    if (!session.signal.aborted) report(problemFrom(e));
  } finally {
    end(); // stops the camera tracks
    signal.removeEventListener('abort', end);
    // A newer session may already own the element (StrictMode, returning from the background).
    if (stream && video.srcObject === stream) video.srcObject = null;
  }
}
