import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button } from '../ui';
import { Sticker } from '../ui/Emoji';
import { scan, type CameraProblem, type CameraState } from './camera';

const PROBLEMS: Record<CameraProblem, { title: string; text: string; retry: boolean }> = {
  denied: {
    title: 'Camera access is off',
    text: 'Allow the camera for this site in the iPhone’s Settings, under Safari, then try again.',
    retry: true,
  },
  none: { title: 'No camera found', text: 'You can still look a product up by its barcode number.', retry: false },
  insecure: {
    title: 'The camera is not available here',
    text: 'Safari only allows the camera on a secure (https) address. You can still enter the number.',
    retry: false,
  },
  busy: { title: 'The camera stopped', text: 'Another app may be using it.', retry: true },
  decoder: {
    title: 'The scanner did not load',
    text: 'Check your connection and try again, or enter the number.',
    retry: true,
  },
};

const SLOW_MS = 8000;

/** `onScanning` is only for ending decoration, so nothing else is drawn while the camera scans. */
export function Scanner({ ignore, onCode, onScanning }: { ignore?: string; onCode(code: string): void; onScanning?(): void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const onCodeRef = useRef(onCode);
  const onScanningRef = useRef(onScanning);
  const [state, setState] = useState<CameraState>('starting');
  const [attempt, setAttempt] = useState(0);
  const [slow, setSlow] = useState(false);

  useEffect(() => { onCodeRef.current = onCode; onScanningRef.current = onScanning; });

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let session: AbortController | undefined;
    const start = () => {
      session = new AbortController();
      void scan({ video, ignore, signal: session.signal, onState: setState, onCode: (code) => onCodeRef.current(code) });
    };
    const onVisibility = () => {
      session?.abort();
      if (!document.hidden) start();
    };
    if (!document.hidden) start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      session?.abort();
    };
  }, [attempt, ignore]);

  // Before the frame is painted, so the decoration is never seen together with it.
  useLayoutEffect(() => { if (state === 'scanning') onScanningRef.current?.(); }, [state]);

  useEffect(() => {
    setSlow(false);
    if (state !== 'scanning') return;
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(timer);
  }, [state]);

  const problem = state === 'starting' || state === 'scanning' ? undefined : PROBLEMS[state];

  return (
    <>
      {/* The video stays mounted, only hidden, so a retry has an element to play in. */}
      <div className="scan-view" hidden={problem !== undefined}>
        <video ref={videoRef} className="scan-video" playsInline muted aria-hidden="true" />
        {state === 'starting' && (
          <ScanIcon size={72} className="scan-starting" />
        )}
        {state === 'scanning' && (
          <div className="scan-guide" aria-hidden="true">
            <Corner /><Corner /><Corner /><Corner />
            <span className="scan-line" />
          </div>
        )}
      </div>
      {problem ? (
        <div className="scan-notice" role="alert">
          <Sticker emoji="📷" size="xl" />
          <h3 className="scan-subtitle">{problem.title}</h3>
          <p>{problem.text}</p>
          {problem.retry && <Button variant="soft" onClick={() => setAttempt((n) => n + 1)}>Try again</Button>}
        </div>
      ) : (
        <p className="scan-hint" role="status">
          {state === 'starting' ? 'Starting the camera…'
            : slow ? 'Still looking. Try holding the phone a little further away, or enter the number.'
            : 'Hold the barcode inside the frame.'}
        </p>
      )}
    </>
  );
}

/** A barcode in a frame. The bars ripple while something is in progress. */
export function ScanIcon({ size, className = '' }: { size: number; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" className={`icon scan-icon ${className}`}>
      <path className="scan-marks" d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16" />
      <path className="scan-bar" d="M8 8.5v7" /><path className="scan-bar" d="M12 8.5v7" /><path className="scan-bar" d="M16 8.5v7" />
    </svg>
  );
}

/** White on a dark line, so it shows on any picture. */
function Corner() {
  const line = 'M5 35V21A16 16 0 0 1 21 5H35';
  return <svg viewBox="0 0 40 40" className="scan-corner"><path d={line} /><path d={line} /></svg>;
}
