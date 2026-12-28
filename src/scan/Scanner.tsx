import { useEffect, useRef, useState } from 'react';
import { Button } from '../ui';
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

export function Scanner({ ignore, onCode }: { ignore?: string; onCode(code: string): void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const onCodeRef = useRef(onCode);
  const [state, setState] = useState<CameraState>('starting');
  const [attempt, setAttempt] = useState(0);
  const [slow, setSlow] = useState(false);

  useEffect(() => { onCodeRef.current = onCode; });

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
        {state === 'scanning' && (
          <div className="scan-guide" aria-hidden="true">
            <span className="scan-corner" /><span className="scan-corner" /><span className="scan-corner" /><span className="scan-corner" />
          </div>
        )}
      </div>
      {problem ? (
        <div className="scan-notice" role="alert">
          <svg viewBox="0 0 24 24" width="36" height="36" aria-hidden="true" className="icon"><path d="M8.5 6.5 9.7 5h4.6l1.7 2.5h2A1.5 1.5 0 0 1 19.5 9v7.5M17 19H6a1.5 1.5 0 0 1-1.5-1.5V9A1.5 1.5 0 0 1 6 7.5M9.6 11.2a3.3 3.3 0 0 0 4.6 4.6M4 4l16 16" /></svg>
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
