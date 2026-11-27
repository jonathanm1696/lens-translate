import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { cameraErrorMessage } from '../lib/platform.ts';

export type Facing = 'environment' | 'user';

export function useCamera(videoRef: RefObject<HTMLVideoElement | null>) {
  const streamRef = useRef<MediaStream | null>(null);
  const [facing, setFacing] = useState<Facing>('environment');
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    const video = videoRef.current;
    if (video) video.srcObject = null;
    setReady(false);
  }, [videoRef]);

  const start = useCallback(async (which: Facing) => {
    setError(null);
    if (!window.isSecureContext) {
      setError('The camera needs HTTPS (or localhost). You can still upload a photo.');
      return false;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('This browser cannot open the camera. Upload a photo instead.');
      return false;
    }
    stop();
    try {
      const stream = await openCamera(which);
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) throw new Error('The viewfinder is not ready yet.');
      video.srcObject = stream;
      video.muted = true;
      video.setAttribute('playsinline', 'true');
      video.setAttribute('webkit-playsinline', 'true');
      await video.play();
      await waitForDimensions(video);
      setFacing(which);
      setReady(true);
      return true;
    } catch (cause) {
      stop();
      setError(cameraErrorMessage(cause));
      setReady(false);
      return false;
    }
  }, [stop, videoRef]);

  useEffect(() => () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  return { start, stop, facing, ready, error, setError };
}

async function openCamera(facing: Facing): Promise<MediaStream> {
  const attempts: MediaStreamConstraints[] = [
    {
      audio: false,
      video: {
        facingMode: { ideal: facing },
        width: { ideal: 1920 },
        height: { ideal: 1080 },
      },
    },
    { audio: false, video: { facingMode: facing } },
    { audio: false, video: true },
  ];
  let last: unknown;
  for (const constraints of attempts) {
    try {
      return await navigator.mediaDevices.getUserMedia(constraints);
    } catch (error) {
      last = error;
      if (error instanceof DOMException && (error.name === 'NotAllowedError' || error.name === 'SecurityError')) {
        throw error;
      }
    }
  }
  throw last instanceof Error ? last : new Error('The camera did not start.');
}

function waitForDimensions(video: HTMLVideoElement): Promise<void> {
  if (video.videoWidth > 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      cleanup();
      reject(new Error('The camera did not send a picture.'));
    }, 8000);
    const onReady = () => {
      if (video.videoWidth > 0) {
        cleanup();
        resolve();
      }
    };
    const cleanup = () => {
      window.clearTimeout(timer);
      video.removeEventListener('loadedmetadata', onReady);
      video.removeEventListener('loadeddata', onReady);
    };
    video.addEventListener('loadedmetadata', onReady);
    video.addEventListener('loadeddata', onReady);
  });
}
