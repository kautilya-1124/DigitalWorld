import OpenWearLiveCapture from './OpenWearLiveCapture';
import { useEffect, useRef, useState } from 'react';

const API = import.meta.env.VITE_OPENWEAR_API_URL || 'http://localhost:4000';
type SavedLook = { id: string; name: string; prompt: string; createdAt: string };
const LOOKS_KEY = 'openwear-saved-looks-v1';
type Job = { job_id?: string; id?: string; status?: string; error?: string; [key: string]: unknown };
export default function OpenWearDecart() {
  const [savedLooks, setSavedLooks] = useState<SavedLook[]>(() => { try { const parsed: unknown = JSON.parse(localStorage.getItem(LOOKS_KEY) || '[]'); return Array.isArray(parsed) ? parsed.filter((x): x is SavedLook => typeof x?.id === 'string' && typeof x?.prompt === 'string' && typeof x?.name === 'string').slice(0, 30) : []; } catch { return []; } });
  const [lookName, setLookName] = useState('My outfit');
  const [video, setVideo] = useState<File | null>(null);
  const [garment, setGarment] = useState<File | null>(null);
  const [prompt, setPrompt] = useState('Dress the person in the reference garment, preserving identity and scene.');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [job, setJob] = useState<Job | null>(null);
  const [jobIdInput, setJobIdInput] = useState('');
  const [autoPoll, setAutoPoll] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [previewUrl, setPreviewUrl] = useState('');
  const previewRef = useRef('');
  const jobId = job?.job_id || job?.id || '';
  const status = String(job?.status || '').toLowerCase();
  const completed = status === 'completed' || status === 'succeeded' || status === 'success';
  const terminal = completed || ['failed', 'error', 'cancelled', 'canceled'].includes(status);
  useEffect(() => () => { if (previewRef.current) URL.revokeObjectURL(previewRef.current); }, []);
  const checkStatus = async (id: string) => {
    const response = await fetch(`${API}/api/decart/jobs/${encodeURIComponent(id)}`);
    const data: Job = await response.json();
    if (!response.ok) throw new Error(data.error || `Status failed (${response.status})`);
    setJob({ ...data, job_id: data.job_id || data.id || id });
  };
  useEffect(() => {
    if (!jobId || !autoPoll || terminal) return;
    const timer = window.setInterval(() => { void checkStatus(jobId).catch(e => { setError(e instanceof Error ? e.message : 'Status request failed'); setAutoPoll(false); }); }, 5000);
    return () => window.clearInterval(timer);
  }, [jobId, autoPoll, terminal]);
  const saveLook = () => {
    const item: SavedLook = { id: crypto.randomUUID(), name: lookName.trim().slice(0, 60) || 'My outfit', prompt: prompt.trim().slice(0, 500), createdAt: new Date().toISOString() };
    const next = [item, ...savedLooks].slice(0, 30); setSavedLooks(next); localStorage.setItem(LOOKS_KEY, JSON.stringify(next));
  };
  const deleteLook = (id: string) => { const next = savedLooks.filter(x => x.id !== id); setSavedLooks(next); localStorage.setItem(LOOKS_KEY, JSON.stringify(next)); };
  const submit = async () => {
    if (!video || !garment) { setError('Choose a video and a garment image.'); return; }
    setBusy(true); setError(''); setJob(null); setPreviewUrl('');
    try {
      const form = new FormData(); form.append('video', video); form.append('garment', garment); form.append('prompt', prompt);
      const response = await fetch(`${API}/api/decart/video-tryon`, { method: 'POST', body: form });
      const data: Job = await response.json();
      if (!response.ok) throw new Error(data.error || `Submission failed (${response.status})`);
      setJob(data);
      setJobIdInput(data.job_id || data.id || '');
      setAutoPoll(true);
    } catch (e) { setError(e instanceof Error ? e.message : 'Submission failed'); }
    finally { setBusy(false); }
  };
  const downloadResult = async () => {
    if (!jobId) return;
    setDownloading(true); setError('');
    try {
      const response = await fetch(`${API}/api/decart/jobs/${encodeURIComponent(jobId)}/content`);
      if (!response.ok) { const d = await response.json().catch(() => ({})); throw new Error(d.error || 'Video download failed'); }
      const blob = await response.blob();
      if (!blob.type.startsWith('video/')) throw new Error('Unexpected file format.');
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
      const url = URL.createObjectURL(blob); previewRef.current = url; setPreviewUrl(url);
    } catch (e) { setError(e instanceof Error ? e.message : 'Download failed'); }
    finally { setDownloading(false); }
  };
  return <section className="max-w-5xl mx-auto px-4 pb-10"><div className="rounded-2xl border border-violet-200 bg-white dark:bg-slate-900 dark:border-slate-700 p-6 space-y-4">
    <h2 className="text-2xl font-bold">Decart AI · Video Virtual Try-On</h2>
    <p className="text-sm text-slate-500">Record a video with your camera or upload one, monitor processing, then preview and save the result. This is not live Decart WebRTC fitting. API credits may be charged.</p>
    <OpenWearLiveCapture onRecording={file => { setVideo(file); setError(''); }} />
    {video && <p className="text-sm text-green-700 dark:text-green-400">Selected video: {video.name} ({(video.size / 1024 / 1024).toFixed(1)} MB)</p>}
    <div className="grid md:grid-cols-2 gap-4"><label className="text-sm font-semibold">Person video (MP4/WebM, max 25 MB)<input className="block mt-2 w-full" type="file" accept="video/mp4,video/webm" onChange={e=>setVideo(e.target.files?.[0] || null)}/></label><label className="text-sm font-semibold">Garment image (PNG/JPEG/WebP, max 8 MB)<input className="block mt-2 w-full" type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>setGarment(e.target.files?.[0] || null)}/></label></div>
    <label className="block text-sm font-semibold">Instruction<textarea className="block w-full rounded-lg border p-3 mt-2 text-slate-900" rows={2} maxLength={500} value={prompt} onChange={e=>setPrompt(e.target.value)}/></label>
    <div className="rounded-xl border p-4 space-y-3"><h3 className="font-semibold">Saved outfit presets · Phase 9</h3><p className="text-xs text-slate-500">Presets are stored only in this browser. Garment images and videos are not saved; select them again when applying a preset.</p><div className="flex flex-wrap gap-2"><input aria-label="Outfit preset name" value={lookName} maxLength={60} onChange={e => setLookName(e.target.value)} className="border rounded-lg p-2 text-slate-900 flex-1"/><button type="button" onClick={saveLook} className="rounded-lg bg-indigo-700 text-white px-4 py-2">Save preset</button></div><div className="space-y-2">{savedLooks.map(item => <div key={item.id} className="flex items-center justify-between gap-2 border rounded-lg p-2"><span className="text-sm truncate">{item.name}</span><div className="flex gap-2"><button type="button" onClick={() => { setPrompt(item.prompt); setLookName(item.name); }} className="text-indigo-700 dark:text-indigo-300 text-sm">Apply</button><button type="button" onClick={() => deleteLook(item.id)} className="text-red-600 text-sm">Delete</button></div></div>)}</div></div>
    <button disabled={busy || !video || !garment} onClick={submit} className="rounded-xl bg-violet-700 text-white px-5 py-3 font-semibold disabled:opacity-50">{busy ? 'Submitting…' : 'Generate AI Try-On Video'}</button>
    <div className="border-t pt-4 space-y-3"><h3 className="font-semibold">Track a Decart job</h3><div className="flex flex-wrap gap-2"><input aria-label="Decart job ID" className="flex-1 min-w-48 border rounded-lg p-2 text-slate-900" placeholder="Paste job ID" value={jobIdInput} onChange={e=>setJobIdInput(e.target.value)}/><button className="rounded-lg bg-slate-800 text-white px-4 py-2" onClick={()=>{setError('');void checkStatus(jobIdInput.trim()).catch(e=>setError(e.message));}} disabled={!jobIdInput.trim()}>Check status</button></div>
    <label className="flex gap-2 items-center text-sm"><input type="checkbox" checked={autoPoll} onChange={e=>setAutoPoll(e.target.checked)}/>Auto-check every 5 seconds</label>
    {job && <div role="status" className="rounded-lg bg-slate-100 dark:bg-slate-800 p-4 text-sm space-y-2"><p><strong>Job:</strong> {jobId || 'No job ID in response'}</p><p><strong>Status:</strong> {job.status || 'Unknown'}</p>{completed && <button disabled={downloading} onClick={()=>void downloadResult()} className="rounded-lg bg-green-700 text-white px-4 py-2">{downloading?'Loading video…':'Load generated video'}</button>}{!jobId && <p>Submission response did not include a job ID. Inspect the raw response below.</p>}<details><summary>Raw Decart response</summary><pre className="whitespace-pre-wrap break-all">{JSON.stringify(job,null,2)}</pre></details></div>}
    {previewUrl && <div className="space-y-2"><video className="w-full rounded-lg" controls playsInline src={previewUrl}/><a href={previewUrl} download={`openwear-${jobId}.mp4`} className="inline-block rounded-lg bg-violet-700 text-white px-4 py-2">Download video</a></div>}
    {error && <p role="alert" className="text-red-600 text-sm">{error}</p>}</div>
  </div></section>;
}
