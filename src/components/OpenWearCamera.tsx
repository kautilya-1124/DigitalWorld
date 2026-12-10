import { useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, ScanFace } from 'lucide-react';

type Fit = { x: number; y: number; scale: number; rotation: number };
type PoseLandmark = { x: number; y: number; visibility?: number };
type PoseResult = { poseLandmarks?: PoseLandmark[] };
type PoseInstance = { setOptions: (options: Record<string, unknown>) => void; onResults: (cb: (results: PoseResult) => void) => void; send: (input: { image: HTMLVideoElement }) => Promise<void>; close: () => void };
type PoseConstructor = new (config: { locateFile: (file: string) => string }) => PoseInstance;
declare global { interface Window { Pose?: PoseConstructor } }
const POSE_CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/pose@0.5.1675469404/';
function loadPoseScript(): Promise<void> {
  if (window.Pose) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-openwear-pose]');
    if (existing) { existing.addEventListener('load', () => resolve(), { once: true }); existing.addEventListener('error', () => reject(Error('Pose model failed to load')), { once: true }); return; }
    const script = document.createElement('script'); script.dataset.openwearPose = 'true'; script.src = `${POSE_CDN}pose.js`;
    script.onload = () => resolve(); script.onerror = () => { script.remove(); reject(Error('Pose model failed to load')); }; document.head.appendChild(script);
  });
}
export default function OpenWearCamera({ onCapture, onFit }: { onCapture: (image: string) => void; onFit: (fit: Fit) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const poseRef = useRef<PoseInstance | null>(null);
  const activeRef = useRef(false);
  const [active, setActive] = useState(false);
  const [tracking, setTracking] = useState(false);
  const [status, setStatus] = useState('Camera is off. Images are processed locally in your browser.');
  const fitRef = useRef<Fit | null>(null);
  const stop = () => { activeRef.current = false; streamRef.current?.getTracks().forEach(track => track.stop()); streamRef.current = null; if (videoRef.current) videoRef.current.srcObject = null; poseRef.current?.close(); poseRef.current = null; setActive(false); setTracking(false); };
  useEffect(() => () => { activeRef.current = false; streamRef.current?.getTracks().forEach(t => t.stop()); poseRef.current?.close(); }, []);
  const start = async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw Error('Camera requires HTTPS or localhost and a supported browser.');
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 720 }, height: { ideal: 900 } }, audio: false });
      streamRef.current = stream; activeRef.current = true;
      if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play(); }
      setActive(true); setStatus('Camera ready. Keep your upper body in frame and select Auto detect pose.');
    } catch (error) { stop(); setStatus(error instanceof Error ? error.message : 'Unable to access camera. Check permissions.'); }
  };
  const detect = async () => {
    if (!activeRef.current || !videoRef.current) return;
    setStatus('Loading body landmark model…');
    try {
      await loadPoseScript(); if (!activeRef.current || !window.Pose) return;
      const pose = new window.Pose({ locateFile: f => `${POSE_CDN}${f}` }); poseRef.current = pose;
      pose.setOptions({ modelComplexity: 1, smoothLandmarks: true, minDetectionConfidence: 0.55, minTrackingConfidence: 0.55 });
      pose.onResults(results => {
        const landmarks = results.poseLandmarks; if (!landmarks) return;
        const left = landmarks[11], right = landmarks[12], hipL = landmarks[23], hipR = landmarks[24];
        if (!left || !right || (left.visibility ?? 1) < .5 || (right.visibility ?? 1) < .5) return;
        const shoulderWidth = Math.hypot(left.x - right.x, left.y - right.y);
        const shoulderMidX = (left.x + right.x) / 2, shoulderMidY = (left.y + right.y) / 2;
        const hipY = hipL && hipR ? (hipL.y + hipR.y) / 2 : shoulderMidY + shoulderWidth * 1.5;
        const torsoCenterY = shoulderMidY + Math.max(.05, hipY - shoulderMidY) * .43;
        // The room uses a 4:5 object-cover viewport. This estimate works best for matching camera captures.
        const fit = { x: shoulderMidX * 100, y: torsoCenterY * 100, scale: Math.max(.4, Math.min(2.1, shoulderWidth / .48 * 1.5)), rotation: Math.max(-25, Math.min(25, Math.atan2(right.y - left.y, right.x - left.x) * 180 / Math.PI)) };
        fitRef.current = fit;
      });
      setTracking(true); setStatus('Pose tracking active. Capture a photo to apply the detected fit.');
      const loop = async () => { while (activeRef.current && poseRef.current === pose) { const video = videoRef.current; if (video && video.readyState >= 2) { try { await pose.send({ image: video }); } catch { setStatus('Pose processing failed. You can still capture manually.'); break; } } await new Promise<void>(resolve => requestAnimationFrame(() => resolve())); } };
      void loop();
    } catch { setStatus('Pose model unavailable. Check internet connection; manual fitting still works.'); }
  };
  const capture = () => {
    const video = videoRef.current; if (!video || !video.videoWidth) return;
    const canvas = document.createElement('canvas'); canvas.width = video.videoWidth; canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d'); if (!ctx) return;
    ctx.drawImage(video, 0, 0); onCapture(canvas.toDataURL('image/jpeg', .92));
    if (fitRef.current) { onFit(fitRef.current); setStatus('Photo captured. Pose-based approximate fit applied; adjust manually if needed.'); }
    else setStatus('Photo captured. Select a garment and adjust its placement manually.');
    stop();
  };
  return <div className="mt-4 rounded-xl border border-violet-200 dark:border-slate-700 p-3 bg-violet-50/50 dark:bg-slate-800/40">
    <div className="flex flex-wrap gap-2 items-center justify-between"><h3 className="font-semibold text-sm">Live camera + pose detection</h3><span className="text-xs text-slate-500">Phase 2 beta</span></div>
    <video ref={videoRef} playsInline muted autoPlay className={`mt-3 w-full max-h-72 object-contain rounded-lg bg-slate-900 ${active ? '' : 'hidden'}`} />
    <div className="flex flex-wrap gap-2 mt-3">
      {!active ? <button type="button" onClick={start} className="px-3 py-2 bg-violet-600 text-white rounded-lg text-sm flex gap-2 items-center"><Camera size={16}/> Start camera</button> : <>
        <button type="button" onClick={detect} disabled={tracking} className="px-3 py-2 bg-indigo-600 text-white rounded-lg text-sm flex gap-2 items-center disabled:opacity-50"><ScanFace size={16}/> {tracking ? 'Tracking' : 'Auto detect pose'}</button>
        <button type="button" onClick={capture} className="px-3 py-2 bg-violet-600 text-white rounded-lg text-sm flex gap-2 items-center"><Camera size={16}/> Capture & fit</button>
        <button type="button" onClick={stop} className="px-3 py-2 border rounded-lg text-sm flex gap-2 items-center"><CameraOff size={16}/> Stop</button>
      </>}
    </div>
    <p role="status" className="mt-2 text-xs text-slate-500">{status}</p>
    <p className="mt-1 text-xs text-slate-500">Camera frames are not uploaded. The pose model loads from a third-party CDN. Use HTTPS or localhost.</p>
  </div>;
}
