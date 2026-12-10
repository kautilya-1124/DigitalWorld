import { useState, useRef, useEffect } from 'react';
import { API } from '../lib/api';
import type { Product } from '../types';
import { isFashionProduct } from '../lib/fashion';
type Offer={title:string;store:string;price:number;link:string};
type Result={offers:Offer[];fetchedAt:string;cached:boolean;stale:boolean};
export default function PriceComparison({product,variant}:{product:Product;variant:string}){
 const [result,setResult]=useState<Result|null>(null);const [error,setError]=useState('');const [loading,setLoading]=useState(false);
 const request=useRef<AbortController|null>(null);
 useEffect(()=>()=>request.current?.abort(),[]);
 const fashion=isFashionProduct(product);
 const query=[product.brand,product.name,variant].filter(Boolean).join(' ').slice(0,180);
 async function load(){request.current?.abort();const controller=new AbortController();request.current=controller;setLoading(true);setError('');try{const response=await fetch(`${API}/api/prices?q=${encodeURIComponent(query)}`,{signal:controller.signal});const body=await response.json();if(!response.ok)throw new Error(body.error||'Price search failed');if(!controller.signal.aborted)setResult(body);}catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'Price search failed');}finally{if(!controller.signal.aborted)setLoading(false);}}
 const money=(n:number)=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2}).format(n);
 return <section className={`mt-8 rounded-2xl border p-5 sm:p-7 bg-white dark:bg-slate-900 ${fashion?'border-pink-500/40':'border-blue-500/40'}`}>
 <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-bold dark:text-white">Compare prices across stores</h2><p className="text-sm text-slate-500 dark:text-slate-400">India shopping results · INR</p></div><button type="button" disabled={loading} onClick={load} className={`rounded-xl px-5 py-3 font-semibold text-white disabled:opacity-50 ${fashion?'bg-pink-600':'bg-blue-600'}`}>{loading?'Searching…':result?'Check prices':'Compare prices'}</button></div>
 <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">Search: {query}. Results are possible matches, not verified identical products. Check model, size, color, seller and delivery costs. All displayed prices use Indian rupees (INR).</p>
 {error&&<p role="alert" className="mt-3 text-red-500">{error}</p>}
 {result&&<div className="mt-4 space-y-3"><p className="text-xs text-slate-500">{result.stale?'Older cached results':result.cached?'Cached results':'Fetched results'} · {new Date(result.fetchedAt).toLocaleString()} · Cache valid for six days</p>{!result.offers.length&&<p>No shopping offers found.</p>}{result.offers.map((offer,i)=><div key={`${offer.link}-${i}`} className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-700 p-3"><div className="flex-1 min-w-[150px]"><p className="font-semibold dark:text-white">{offer.store}</p><p className="text-sm text-slate-500 dark:text-slate-400">{offer.title}</p>{i===0&&<p className="text-xs text-green-600">Lowest returned listing price (unverified match)</p>}</div><strong className="dark:text-white">{money(offer.price)}</strong><a href={offer.link} target="_blank" rel="noopener noreferrer" className="rounded-lg border px-3 py-2 text-sm dark:text-white">View listing ↗</a></div>)}</div>}
 </section>;
}
