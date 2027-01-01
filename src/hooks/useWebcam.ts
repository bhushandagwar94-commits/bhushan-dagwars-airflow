import { useCallback, useEffect, useRef, useState } from 'react';

export type CameraStatus =
  | 'idle'
  | 'requesting'
  | 'active'
  | 'paused'
  | 'denied'
  | 'not-found'
  | 'disconnected'
  | 'error';

export function useWebcam(autoStart = true) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const mountedRef = useRef(true);
  const startIdRef = useRef(0);

  const [status, setStatus] = useState<CameraStatus>('idle');
  const [error, setError] = useState('');
  const [paused, setPaused] = useState(false);
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const [mirrored, setMirrored] = useState(true);

  const attachStream = useCallback((el: HTMLVideoElement | null) => {
    videoRef.current = el;
    if (el && streamRef.current && el.srcObject !== streamRef.current) {
      el.srcObject = streamRef.current;
      el.play().catch(() => {
        // Autoplay may wait for metadata/user gesture
      });
    }
  }, []);

  const stopTracks = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        track.onended = null;
        track.stop();
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const start = useCallback(
    async (requestedFacing?: 'user' | 'environment') => {
      const targetFacing = requestedFacing ?? facing;
      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
        setStatus('error');
        setError('Webcam API is unavailable. Open via http://localhost:5173 in Chrome or Edge.');
        return;
      }

      const myStartId = ++startIdRef.current;
      stopTracks();
      setStatus('requesting');
      setError('');

      let stream: MediaStream | null = null;
      try {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              width: { ideal: 640 },
              height: { ideal: 480 },
              frameRate: { ideal: 30, min: 20 },
              facingMode: { ideal: targetFacing },
            },
            audio: false,
          });
        } catch (firstErr) {
          const name = firstErr instanceof DOMException ? firstErr.name : '';
          // Permission denied / not found won't succeed on fallback
          if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'NotFoundError') {
            throw firstErr;
          }
          // Fallback to simplest constraint for Windows webcams that reject facingMode/resolution
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        }

        if (!mountedRef.current || myStartId !== startIdRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        const videoTrack = stream.getVideoTracks()[0];
        if (videoTrack) {
          videoTrack.onended = () => {
            if (!mountedRef.current) return;
            setStatus('disconnected');
            setError('Camera was disconnected. Click Retry to reconnect.');
          };
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          try {
            await videoRef.current.play();
          } catch {
            // Browser may play automatically once loadedmetadata fires
          }
        }
        setPaused(false);
        setStatus('active');
        setError('');
      } catch (err) {
        if (!mountedRef.current || myStartId !== startIdRef.current) return;
        const name = err instanceof DOMException ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setStatus('denied');
          setError('Camera permission denied. Click the lock/camera icon in your browser address bar, allow Camera, and click Retry.');
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setStatus('not-found');
          setError('No camera found. Connect a webcam and click Retry, or draw with your mouse.');
        } else if (name === 'NotReadableError' || name === 'TrackStartError') {
          setStatus('error');
          setError('Camera is busy in another app (Zoom, Teams, Camera app). Close it and click Retry.');
        } else {
          setStatus('error');
          setError(err instanceof Error ? err.message : 'Unable to start camera.');
        }
      }
    },
    [facing, stopTracks]
  );

  useEffect(() => {
    mountedRef.current = true;
    if (autoStart) {
      void start();
    }
    return () => {
      mountedRef.current = false;
      startIdRef.current++;
      stopTracks();
    };
  }, [autoStart, start, stopTracks]);

  const stop = useCallback(() => {
    startIdRef.current++;
    stopTracks();
    setPaused(false);
    setStatus('idle');
    setError('');
  }, [stopTracks]);

  const togglePause = useCallback(() => {
    const video = videoRef.current;
    if (!video || !streamRef.current) return;
    if (paused) {
      void video.play();
      setPaused(false);
      setStatus('active');
    } else {
      video.pause();
      setPaused(true);
      setStatus('paused');
    }
  }, [paused]);

  const flipCamera = useCallback(() => {
    setFacing((prev) => {
      const next = prev === 'user' ? 'environment' : 'user';
      setMirrored(next === 'user');
      return next;
    });
  }, []);

  const toggleMirror = useCallback(() => {
    setMirrored((m) => !m);
  }, []);

  return {
    videoRef,
    attachStream,
    status,
    error,
    paused,
    facing,
    mirrored,
    start,
    stop,
    togglePause,
    flipCamera,
    toggleMirror,
    retry: () => start(facing),
  };
}
