import { useEffect, useRef, useState } from 'react';

const API = import.meta.env.VITE_OPENWEAR_API_URL || 'http://localhost:4000';
const looks = ['Classic white shirt', 'Black blazer', 'Blue denim jacket', 'Red hoodie'];

/** Local camera studio. Does not transmit video or pretend to be Decart AI output. */
export default function OpenWearLiveStudio() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [active, setActive] = useState(false);
  const [look, setLook] = useState(looks[0]);
  const [instruction, setInstruction] = useState('');
  const [message, setMessage] = useState('');
  const [ready, setReady] = useState(false);
  const stop = () => {
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setActive(false);
  };
  useEffect(() => {
    fetch(`${API}/api/decart/status`).then(r => r.json()).then(data => setReady(Boolean(data.liveEnabled))).catch(() => setReady(false));
    return () => { streamRef.current?.getTracks().forEach(track => track.stop()); };
  }, []);
  const start = async () => {
    setMessage('');
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera requires localhost or HTTPS and a supported browser.');
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 } }, audio: false });
      streamRef.current = stream;
      if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play(); }
      setActive(true);
    } catch (e) { setMessage(e instanceof Error ? e.message : 'Camera access failed.'); stop(); }
  };
  return <section className="max-w-5xl mx-auto px-4 pb-10"><div className="rounded-2xl border border-indigo-200 bg-white dark:bg-slate-900 dark:border-slate-700 p-6 space-y-4">
    <h2 className="text-2xl font-bold">OpenWear Live Studio · Phase 7</h2>
    <p className="text-sm text-slate-600 dark:text-slate-300">Live camera preview and look selection are available locally. Decart WebRTC AI transformation is <strong>not enabled</strong> until a verified browser-safe session authentication flow is available. Your camera is not sent to Decart from this studio.</p>
    <div className="grid md:grid-cols-2 gap-5"><div className="space-y-2"><video ref={videoRef} autoPlay muted playsInline className="w-full aspect-video object-cover rounded-xl bg-slate-950" aria-label="Local camera preview"/><div className="flex gap-2"><button onClick={() => void start()} disabled={active} className="rounded-lg bg-indigo-700 text-white px-4 py-2 disabled:opacity-50">Start camera</button><button onClick={stop} disabled={!active} className="rounded-lg border px-4 py-2 disabled:opacity-50">Stop camera</button></div></div>
    <div className="space-y-3"><label className="block text-sm font-semibold">Choose a look<select value={look} onChange={e => setLook(e.target.value)} className="block mt-2 w-full border rounded-lg p-2 text-slate-900">{looks.map(item => <option key={item}>{item}</option>)}</select></label><label className="block text-sm font-semibold">Edit instruction<textarea value={instruction} onChange={e => setInstruction(e.target.value)} maxLength={300} placeholder={`Try on a ${look.toLowerCase()}`} className="block mt-2 w-full border rounded-lg p-2 text-slate-900" rows={3}/></label><p className="text-xs text-slate-500">Prepared prompt: {instruction.trim() || `Try on a ${look.toLowerCase()}`}</p><p className="text-sm">Decart live session: <strong>{ready ? 'Server reports enabled (requires validation)' : 'Not configured'}</strong></p><button disabled className="rounded-lg bg-indigo-700 text-white px-4 py-2 opacity-50 cursor-not-allowed">Start Decart AI stream (not available)</button></div></div>
    {message && <p role="alert" className="text-red-600 text-sm">{message}</p>}
  </div></section>;
}
