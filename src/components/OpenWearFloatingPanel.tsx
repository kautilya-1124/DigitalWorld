import { useEffect, useRef, useState } from 'react';
import { Camera, X, Upload, Shirt, Power, Maximize2 } from 'lucide-react';
import type { Product } from '../types';

type Props = { product: Product; onClose: () => void };
export default function OpenWearFloatingPanel({ product, onClose }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [cameraOn, setCameraOn] = useState(false);
  const [error, setError] = useState('');
  const [garment, setGarment] = useState(product.images[0]);
  const [uploaded, setUploaded] = useState<string | null>(null);
  const [tab, setTab] = useState<'product' | 'upload'>('product');
  const [expanded, setExpanded] = useState(false);
  const stop = () => { streamRef.current?.getTracks().forEach(t => t.stop()); streamRef.current = null; setCameraOn(false); };
  useEffect(() => () => { streamRef.current?.getTracks().forEach(t => t.stop()); }, []);
  useEffect(() => { setGarment(product.images[0]); }, [product.id]);
  const start = async () => {
    setError('');
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera requires localhost or HTTPS.');
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
      streamRef.current = stream;
      if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play(); }
      setCameraOn(true);
    } catch (e) { setError(e instanceof Error ? e.message : 'Camera access denied.'); }
  };
  const acceptFile = (file?: File) => {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) { setError('Upload JPG, PNG or WebP under 10 MB.'); return; }
    if (uploaded) URL.revokeObjectURL(uploaded);
    const url = URL.createObjectURL(file);
    setUploaded(url); setGarment(url); setTab('upload'); setError('');
  };
  useEffect(() => () => { if (uploaded) URL.revokeObjectURL(uploaded); }, [uploaded]);
  return <div role="dialog" aria-modal="true" aria-label="OpenWear Live View" className={`fixed z-[90] right-3 top-20 bottom-3 w-[min(94vw,470px)] ${expanded ? 'sm:w-[min(94vw,680px)]' : ''} flex flex-col overflow-hidden rounded-2xl border border-pink-500/70 bg-[#1c1027] text-white shadow-[0_0_45px_rgba(236,72,153,.32)]`}>
    <div className="flex items-center justify-between px-4 py-3 bg-gradient-to-r from-[#371435] to-[#66204d] border-b border-pink-500/30"><strong className="text-lg">✦ OpenWear · Live View</strong><div className="flex gap-2"><button onClick={() => setExpanded(!expanded)} aria-label="Resize panel"><Maximize2 size={18}/></button><button onClick={() => { stop(); onClose(); }} aria-label="Close OpenWear"><X size={20}/></button></div></div>
    <div className="relative flex-1 min-h-0 bg-[#100d1b] overflow-hidden">
      <video ref={videoRef} autoPlay muted playsInline className={`h-full w-full object-cover scale-x-[-1] ${cameraOn ? '' : 'hidden'}`} />
      {!cameraOn && <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-center px-5"><Camera size={44} className="text-pink-400"/><strong>Live Camera Preview</strong><p className="text-sm text-slate-300">Enable your camera to start the fitting studio.</p><button onClick={start} className="rounded-xl bg-pink-600 px-5 py-2 font-semibold">Start Camera</button></div>}
      {cameraOn && <span className="absolute left-3 top-3 rounded-full bg-black/70 px-3 py-1 text-xs"><span className="text-green-400">●</span> Camera Live</span>}
      <div className="absolute right-3 top-3 flex gap-2"><button onClick={cameraOn ? stop : start} aria-label={cameraOn ? 'Stop camera' : 'Start camera'} className="rounded-lg bg-black/65 p-2"><Power size={18}/></button></div>
      {error && <p role="alert" className="absolute bottom-2 left-2 right-2 rounded-lg bg-red-900/90 p-2 text-xs">{error}</p>}
    </div>
    <div className="shrink-0 p-3 space-y-3 bg-[#26142f]">
      <div className="flex rounded-xl bg-[#120e20] p-1 gap-1"><button onClick={() => setTab('product')} className={`flex-1 rounded-lg py-2 text-sm ${tab === 'product' ? 'bg-pink-600' : ''}`}><Shirt size={15} className="inline mr-1"/>Product</button><button onClick={() => { setTab('upload'); fileRef.current?.click(); }} className={`flex-1 rounded-lg py-2 text-sm ${tab === 'upload' ? 'bg-pink-600' : ''}`}><Upload size={15} className="inline mr-1"/>Upload</button></div>
      <div className="flex gap-2 overflow-x-auto">{product.images.map((img,i) => <button key={i} onClick={() => { setGarment(img); setTab('product'); }} className={`shrink-0 rounded-lg border-2 ${garment === img ? 'border-pink-500' : 'border-transparent'}`}><img src={img} alt={`Garment ${i+1}`} className="w-16 h-16 object-cover rounded-md"/></button>)}{uploaded && <button onClick={() => setGarment(uploaded)} className="shrink-0"><img src={uploaded} alt="Uploaded garment" className="w-16 h-16 object-cover rounded-md"/></button>}</div>
      <div onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); acceptFile(e.dataTransfer.files[0]); }} onClick={() => fileRef.current?.click()} role="button" tabIndex={0} onKeyDown={e => { if (e.key === 'Enter') fileRef.current?.click(); }} className="cursor-pointer rounded-xl border-2 border-dashed border-pink-400/60 p-3 text-center text-sm text-slate-200"><Upload size={18} className="inline mr-2 text-pink-400"/>Drag & drop clothing image or click to upload<input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={e => { acceptFile(e.target.files?.[0]); e.target.value=''; }}/></div>
      <div className="flex items-center gap-2 text-xs text-slate-300"><img src={garment} alt="Selected garment" className="h-9 w-9 rounded object-cover"/><span>Selected garment ready. Camera preview is not AI-fitted output. Use the full OpenWear AI workflow for actual try-on processing.</span></div>
      <a href={`/openwear?product=${encodeURIComponent(product.id)}`} className="block rounded-xl bg-gradient-to-r from-pink-600 to-orange-500 py-2.5 text-center font-semibold">Open AI Fitting Studio</a>
    </div>
  </div>;
}
