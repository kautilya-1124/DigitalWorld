import OpenWearGallery from '../components/OpenWearGallery';
import OpenWearAccount from '../components/OpenWearAccount';
import OpenWearRealtime from '../components/OpenWearRealtime';
import OpenWearLiveStudio from '../components/OpenWearLiveStudio';
import OpenWearAI from '../components/OpenWearAI';
import OpenWearDecart from '../components/OpenWearDecart';
import OpenWearCamera from '../components/OpenWearCamera';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { fetchCatalogProducts } from '../lib/catalog';
import { products as localProducts } from '../data/products';
import { isWearable } from '../lib/fashion';
import type { Product } from '../types';
import { useStore } from '../store/StoreContext';
import { Camera, Download, Move, RotateCcw, Shirt, Trash2, Upload, ZoomIn, ZoomOut } from 'lucide-react';
import { formatINR } from '../lib/currency';

type Garment = { id: string; name: string; color: string; kind: 'shirt' | 'jacket' | 'dress'; price: number };
type Placed = { id: string; x: number; y: number; scale: number; rotation: number };
const garments: Garment[] = [
  { id: 'tee', name: 'Classic Tee', color: '#3b82f6', kind: 'shirt', price: 24 },
  { id: 'hoodie', name: 'Everyday Hoodie', color: '#7c3aed', kind: 'jacket', price: 59 },
  { id: 'jacket', name: 'Street Jacket', color: '#111827', kind: 'jacket', price: 79 },
  { id: 'dress', name: 'Summer Dress', color: '#ec4899', kind: 'dress', price: 49 },
  { id: 'white', name: 'Essential White Tee', color: '#f1f5f9', kind: 'shirt', price: 22 },
  { id: 'green', name: 'Forest Shirt', color: '#16a34a', kind: 'shirt', price: 34 },
];
function garmentSvg(g: Garment) {
  const shape = g.kind === 'dress' ? 'M78 15 L122 15 L148 42 L174 70 L148 92 L137 70 L165 205 L35 205 L63 70 L52 92 L26 70 L52 42 Z' : g.kind === 'jacket' ? 'M78 15 L122 15 L151 34 L182 91 L150 108 L133 70 L133 202 L67 202 L67 70 L50 108 L18 91 L49 34 Z' : 'M78 15 L122 15 L150 34 L184 69 L156 102 L133 79 L133 185 L67 185 L67 79 L44 102 L16 69 L50 34 Z';
  const detail = g.kind === 'jacket' ? '<path d="M100 20 V199" stroke="#fff" stroke-opacity=".55" stroke-width="3"/><path d="M76 139 H92 M108 139 H124" stroke="#fff" stroke-opacity=".45" stroke-width="3"/>' : '<path d="M78 15 Q100 49 122 15" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="4"/>';
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 220"><path d="${shape}" fill="${g.color}" stroke="#64748b" stroke-opacity=".45" stroke-width="2" stroke-linejoin="round"/>${detail}</svg>`)}`;
}
export default function OpenWearPage() {
  const [params] = useSearchParams();
  const { addToCart } = useStore();
  const [fashionProducts, setFashionProducts] = useState<Product[]>([]);
  const [catalogMessage, setCatalogMessage] = useState('');
  const [catalogSelected, setCatalogSelected] = useState<Product | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [custom, setCustom] = useState<string | null>(null);
  const [placed, setPlaced] = useState<Placed | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [message, setMessage] = useState('Upload a portrait photo, then drag an item onto the fitting room.');
  const roomRef = useRef<HTMLDivElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const clothingInput = useRef<HTMLInputElement>(null);
  const dragRef = useRef<{ startX: number; startY: number; x: number; y: number } | null>(null);
  const [positioning, setPositioning] = useState(false);
  const current = garments.find(g => g.id === selected);
  const source = selected === 'catalog' ? catalogSelected?.images[0] ?? null : selected === 'custom' ? custom : current ? garmentSvg(current) : null;
  const addGarment = (id: string) => { setSelected(id); setPlaced({ id, x: 50, y: 43, scale: 1, rotation: 0 }); setMessage('Drag the garment to position it. Use the controls to adjust its fit.'); };
  useEffect(() => {
    let active = true;
    fetchCatalogProducts().then(cloud => {
      if (!active) return;
      const wearable = [...localProducts, ...cloud].filter(p => isWearable(p) && Boolean(p.images[0]));
      setFashionProducts(wearable);
      const id = params.get('product');
      const requested = wearable.find(p => p.id === id);
      if (requested) { setCatalogSelected(requested); setSelected('catalog'); setPlaced({id:'catalog',x:50,y:43,scale:1,rotation:0}); setMessage(`Loaded ${requested.name} from the store.`); }
      else if (id) setCatalogMessage('Requested garment is unavailable or not a supported clothing product.');
    }).catch(() => { if (active) setCatalogMessage('Cloud catalog unavailable. Check that the backend is running.'); });
    return () => { active = false; };
  }, [params]);
  const chooseCatalog = (p: Product) => {
    setCatalogSelected(p); setSelected('catalog'); setPlaced({id:'catalog',x:50,y:43,scale:1,rotation:0});
    setMessage(`${p.name} selected. Adjust its position or use an AI fitting option below.`);
  };
  const loadImage = (file: File | undefined, type: 'photo' | 'garment') => {
    if (!file) return;
    if (!file.type.startsWith('image/')) { setMessage('Please select a valid image file.'); return; }
    if (file.size > 8 * 1024 * 1024) { setMessage('Image must be smaller than 8 MB.'); return; }
    const reader = new FileReader();
    reader.onerror = () => setMessage('Unable to read image. Try another file.');
    reader.onload = () => { if (typeof reader.result === 'string') { if (type === 'photo') setPhoto(reader.result); else { setCustom(reader.result); addGarment('custom'); } } };
    reader.readAsDataURL(file);
  };
  const change = (update: Partial<Placed>) => setPlaced(p => p ? { ...p, ...update } : p);
  const onPointerMove = (event: React.PointerEvent<HTMLImageElement>) => {
    if (!dragRef.current || !roomRef.current) return;
    const rect = roomRef.current.getBoundingClientRect();
    change({ x: Math.min(100, Math.max(0, dragRef.current.x + (event.clientX - dragRef.current.startX) / rect.width * 100)), y: Math.min(100, Math.max(0, dragRef.current.y + (event.clientY - dragRef.current.startY) / rect.height * 100)) });
  };
  const saveLook = async () => {
    if (!photo || !source || !placed || !roomRef.current) { setMessage('Upload your photo and choose a garment first.'); return; }
    try {
      const load = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => { const img = new Image(); img.crossOrigin = 'anonymous'; img.onload = () => resolve(img); img.onerror = reject; img.src = src; });
      const [background, item] = await Promise.all([load(photo), load(source)]);
      const canvas = document.createElement('canvas'); canvas.width = 900; canvas.height = 1125;
      const ctx = canvas.getContext('2d'); if (!ctx) throw Error('Canvas unavailable');
      const ratio = Math.max(canvas.width / background.width, canvas.height / background.height);
      ctx.drawImage(background, (canvas.width - background.width * ratio) / 2, (canvas.height - background.height * ratio) / 2, background.width * ratio, background.height * ratio);
      ctx.save(); ctx.translate(placed.x / 100 * canvas.width, placed.y / 100 * canvas.height); ctx.rotate(placed.rotation * Math.PI / 180);
      const w = canvas.width * .48 * placed.scale; ctx.drawImage(item, -w / 2, -w * item.height / item.width / 2, w, w * item.height / item.width); ctx.restore();
      const link = document.createElement('a'); link.download = 'openwear-look.png'; link.href = canvas.toDataURL('image/png'); link.click(); setMessage('Your look has been downloaded.');
    } catch { setMessage('Could not export the look. Try uploading local images instead.'); }
  };
  useEffect(() => () => { dragRef.current = null; }, []);
  return <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
    <section className="bg-gradient-to-r from-indigo-700 via-violet-700 to-fuchsia-700 text-white py-12 px-4 text-center"><div className="mx-auto max-w-3xl"><div className="flex justify-center items-center gap-2 text-sm font-semibold uppercase tracking-widest mb-3"><Shirt size={20}/> DigitalWorld Fashion Lab</div><h1 className="text-4xl md:text-5xl font-extrabold">OpenWear Fitting Room</h1><p className="mt-4 text-indigo-100">Drag clothes into your own virtual fitting room. Mix, position and preview before you shop.</p></div></section>
    <div className="max-w-7xl mx-auto px-4 py-8 grid gap-8 lg:grid-cols-[300px_minmax(0,1fr)_240px]">
      <aside className="bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-800 p-5 h-fit"><h2 className="font-bold text-xl mb-1">Fashion collection</h2><p className="text-sm text-slate-500 mb-5">Drag a garment or tap to try on.</p>{catalogMessage && <p role="status" className="text-xs text-amber-700 mb-3">{catalogMessage}</p>}
      {fashionProducts.length > 0 && <><h3 className="font-semibold text-sm mb-2">Shop garments</h3><div className="grid grid-cols-2 gap-3 mb-5">{fashionProducts.map(p => <button key={p.id} draggable onDragStart={e => e.dataTransfer.setData('application/x-openwear-product',p.id)} onClick={() => chooseCatalog(p)} className={`rounded-xl border p-2 text-left ${catalogSelected?.id===p.id && selected==='catalog'?'border-violet-600':'border-slate-200'}`}><img src={p.images[0]} alt={p.name} className="h-24 w-full object-contain rounded-lg"/><span className="text-xs font-semibold line-clamp-2">{p.name}</span>      <span className="block text-xs">{formatINR(p.price, 0)}</span></button>)}</div></>}
      <h3 className="font-semibold text-sm mb-2">Demo garments</h3><div className="grid grid-cols-2 gap-3">{garments.map(g => <button key={g.id} draggable onDragStart={e => e.dataTransfer.setData('text/plain', g.id)} onClick={() => addGarment(g.id)} className={`rounded-xl p-2 text-left border-2 transition hover:border-violet-500 ${selected === g.id ? 'border-violet-600 bg-violet-50 dark:bg-violet-950/30' : 'border-slate-100 dark:border-slate-800'}`}><div className="h-28 bg-slate-100 dark:bg-slate-800 rounded-lg flex justify-center"><img src={garmentSvg(g)} alt={g.name} className="h-full object-contain" draggable={false}/></div><div className="text-xs font-semibold mt-2">{g.name}</div>      <div className="text-xs text-violet-600">{formatINR(g.price, 0)}</div></button>)}</div><button onClick={() => clothingInput.current?.click()} className="mt-5 w-full rounded-xl border border-dashed border-violet-500 p-3 flex justify-center items-center gap-2 text-sm font-medium"><Upload size={17}/> Upload own garment PNG</button><input ref={clothingInput} className="hidden" type="file" accept="image/*" onChange={e => loadImage(e.target.files?.[0], 'garment')}/><p className="text-xs text-slate-500 mt-2">For best results, upload clothing with a transparent background.</p></aside>
      <section className="bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-800 p-5"><div className="flex flex-wrap justify-between items-center gap-3 mb-4"><div><h2 className="font-bold text-xl">Your fitting room</h2><p className="text-sm text-slate-500">Photo preview + camera pose-assisted positioning</p></div><button onClick={() => photoInput.current?.click()} className="bg-violet-600 hover:bg-violet-700 text-white px-4 py-2 rounded-lg text-sm font-semibold flex items-center gap-2"><Camera size={17}/> {photo ? 'Change photo' : 'Upload photo'}</button></div><input ref={photoInput} type="file" accept="image/*" className="hidden" onChange={e => loadImage(e.target.files?.[0], 'photo')}/><OpenWearCamera onCapture={image => { setPhoto(image); setMessage('Camera photo captured. Select a garment to preview.'); }} onFit={fit => { setPlaced(previous => ({ id: previous?.id ?? selected ?? 'tee', ...fit })); if (!selected) setSelected('tee'); }} />
      <div ref={roomRef} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); const catalogId=e.dataTransfer.getData('application/x-openwear-product'); const catalogItem=fashionProducts.find(p=>p.id===catalogId); if(catalogItem){chooseCatalog(catalogItem);return;} const id = e.dataTransfer.getData('text/plain'); if (garments.some(g => g.id === id)) addGarment(id); }} className="relative overflow-hidden mx-auto w-full max-w-[460px] aspect-[4/5] rounded-2xl bg-gradient-to-b from-slate-100 to-slate-200 dark:from-slate-800 dark:to-slate-950 border-2 border-dashed border-violet-300 touch-none select-none">
      {photo ? <img src={photo} alt="Your uploaded portrait" className="absolute inset-0 w-full h-full object-cover"/> : <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-8"><Camera size={58} className="text-violet-300 mb-4"/><h3 className="font-bold text-lg">Your photo goes here</h3><p className="text-sm text-slate-500 mt-2">Upload a front-facing portrait for the best manual preview.</p></div>}
      {placed && source && <img src={source} alt="Selected virtual garment" draggable={false} onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); dragRef.current = { startX: e.clientX, startY: e.clientY, x: placed.x, y: placed.y }; setPositioning(true); }} onPointerMove={onPointerMove} onPointerUp={() => { dragRef.current = null; setPositioning(false); }} onPointerCancel={() => { dragRef.current = null; setPositioning(false); }} className={`absolute w-[48%] cursor-grab ${positioning ? 'cursor-grabbing' : ''}`} style={{ left: `${placed.x}%`, top: `${placed.y}%`, transform: `translate(-50%, -50%) rotate(${placed.rotation}deg) scale(${placed.scale})`, touchAction: 'none', filter: 'drop-shadow(0 8px 12px rgba(0,0,0,.15))' }}/>}
      <div className="absolute bottom-3 left-3 bg-white/85 dark:bg-slate-900/85 rounded-full px-3 py-1 text-xs font-semibold flex gap-1 items-center"><Move size={13}/> Drag to reposition</div></div>
      <p role="status" className="text-sm text-slate-500 mt-4 text-center">{message}</p><div className="flex flex-wrap justify-center gap-3 mt-5"><button onClick={saveLook} className="flex items-center gap-2 rounded-xl bg-violet-600 text-white font-semibold px-5 py-3"><Download size={17}/> Save look</button><button onClick={() => { setPlaced(null); setSelected(null); setMessage('Fitting room reset.'); }} className="flex items-center gap-2 rounded-xl bg-slate-100 dark:bg-slate-800 px-5 py-3"><Trash2 size={17}/> Clear garment</button></div></section>
      <aside className="bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-800 p-5 h-fit"><h2 className="text-xl font-bold mb-1">Fit controls</h2><p className="text-sm text-slate-500 mb-6">Adjust garment position and size.</p><div className="space-y-5"><div><div className="flex justify-between text-sm font-semibold mb-2"><label htmlFor="scale">Size</label><span>{Math.round((placed?.scale ?? 1) * 100)}%</span></div><input id="scale" disabled={!placed} type="range" min="0.4" max="2.1" step="0.05" value={placed?.scale ?? 1} onChange={e => change({ scale: Number(e.target.value) })} className="w-full accent-violet-600"/><div className="flex justify-between text-slate-400"><ZoomOut size={16}/><ZoomIn size={16}/></div></div><div><div className="flex justify-between text-sm font-semibold mb-2"><label htmlFor="rotation">Rotation</label><span>{placed?.rotation ?? 0}°</span></div><input id="rotation" disabled={!placed} type="range" min="-60" max="60" step="1" value={placed?.rotation ?? 0} onChange={e => change({ rotation: Number(e.target.value) })} className="w-full accent-violet-600"/></div><button disabled={!placed} onClick={() => change({ x: 50, y: 43, scale: 1, rotation: 0 })} className="w-full border border-slate-300 dark:border-slate-700 rounded-lg py-2 flex items-center justify-center gap-2 disabled:opacity-50"><RotateCcw size={16}/> Reset fit</button></div><div className="mt-8 p-4 rounded-xl bg-violet-50 dark:bg-violet-950/30 text-sm"><strong>Privacy first</strong><p className="mt-2 text-slate-600 dark:text-slate-300">Your uploaded images stay in this browser session. Camera-based pose detection estimates garment placement locally. This remains a 2D overlay, not realistic AI cloth simulation or a size recommendation.</p></div></aside>
    </div>
    {catalogSelected && selected==='catalog' && <div className="max-w-7xl mx-auto px-4 pb-6"><div className="rounded-xl border border-violet-200 bg-violet-50 dark:bg-slate-900 p-4 flex flex-wrap items-center justify-between gap-3"><div><strong>Selected store garment: {catalogSelected.name}</strong><p className="text-sm text-slate-600 dark:text-slate-300">2D preview uses the product photo; realistic AI fitting requires a compatible model and garment reference input.</p></div><Link className="btn-primary" to={`/product/${catalogSelected.id}`}>View product</Link><button type="button" className="btn-primary" disabled={catalogSelected.stock <= 0} onClick={() => addToCart(catalogSelected, 1)}>{catalogSelected.stock > 0 ? 'Add to cart' : 'Out of stock'}</button></div></div>}
    <OpenWearAI selectedProduct={catalogSelected && selected === 'catalog' ? catalogSelected : null} />
    <OpenWearLiveStudio />
    <OpenWearRealtime />
    <OpenWearGallery />
      <OpenWearAccount />
      <OpenWearDecart />
  </div>;
}
