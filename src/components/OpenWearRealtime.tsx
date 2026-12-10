import { useEffect, useRef, useState } from 'react';
const API = import.meta.env.VITE_OPENWEAR_API_URL || 'http://localhost:4000';
export default function OpenWearRealtime() {
 const local = useRef<HTMLVideoElement>(null), remote = useRef<HTMLVideoElement>(null);
 const stream = useRef<MediaStream|null>(null), ws = useRef<WebSocket|null>(null), pc = useRef<RTCPeerConnection|null>(null);
 const [status,setStatus] = useState('Idle'), [look,setLook] = useState('Change the person’s shirt to a blue denim jacket');
 const stop = () => { ws.current?.close(); pc.current?.close(); stream.current?.getTracks().forEach(t=>t.stop()); ws.current=null;pc.current=null;stream.current=null; if(local.current)local.current.srcObject=null;if(remote.current)remote.current.srcObject=null;setStatus('Stopped'); };
 useEffect(()=>()=>{ws.current?.close();pc.current?.close();stream.current?.getTracks().forEach(t=>t.stop());},[]);
 const start = async () => {
  try {
   setStatus('Connecting…');
   const check = await fetch(`${API}/api/decart/status`).then(r=>r.json());
   if(!check.liveEnabled)throw new Error('Set DECART_API_KEY in server/.env first.');
   const camera = await navigator.mediaDevices.getUserMedia({video:{width:{ideal:1280},height:{ideal:704},frameRate:{ideal:25}},audio:false});stream.current=camera;
   if(local.current){local.current.srcObject=camera;await local.current.play();}
   const peer = new RTCPeerConnection({iceServers:[{urls:'stun:stun.l.google.com:19302'}]});pc.current=peer;
   camera.getTracks().forEach(track=>peer.addTrack(track,camera));
   peer.ontrack = e => {if(remote.current){remote.current.srcObject=e.streams[0];void remote.current.play().catch(()=>{});}};
   const socket = new WebSocket(API.replace(/^http/,'ws')+'/api/decart/live');ws.current=socket;
   peer.onicecandidate = e => {if(e.candidate&&socket.readyState===WebSocket.OPEN)socket.send(JSON.stringify({type:'ice-candidate',candidate:e.candidate}));};
   socket.onmessage=async e=>{try{const msg=JSON.parse(e.data);if(msg.type==='ready'){const offer=await peer.createOffer();await peer.setLocalDescription(offer);socket.send(JSON.stringify({type:'offer',sdp:offer.sdp}));}else if(msg.type==='answer'){await peer.setRemoteDescription({type:'answer',sdp:msg.sdp});setStatus('Live AI stream connected');socket.send(JSON.stringify({type:'prompt',prompt:look}));}else if(msg.type==='ice-candidate'&&msg.candidate){await peer.addIceCandidate(msg.candidate);}else if(msg.type==='error'){setStatus(msg.message||'Decart error');}}catch{setStatus('Signaling error');}};
   socket.onerror=()=>setStatus('WebSocket connection failed');socket.onclose=()=>setStatus(s=>s==='Stopped'?s:'Session disconnected');
  }catch(e){stop();setStatus(e instanceof Error?e.message:'Unable to start live session');}
 };
 const apply=()=>{if(ws.current?.readyState===WebSocket.OPEN)ws.current.send(JSON.stringify({type:'prompt',prompt:look}));else setStatus('Start the live session first');};
 return <section className="max-w-5xl mx-auto px-4 pb-10"><div className="rounded-2xl bg-white dark:bg-slate-900 border dark:border-slate-700 p-6 space-y-4"><h2 className="text-2xl font-bold">Phase 8 · Decart Live AI Try-On (Beta)</h2><p className="text-sm text-slate-500">WebRTC video streaming through a server-side signaling relay. Uses paid Decart credits. Not a precise size estimator.</p><div className="grid md:grid-cols-2 gap-4"><div><p className="font-semibold mb-2">Camera</p><video ref={local} autoPlay playsInline muted className="w-full aspect-video bg-slate-950 rounded-xl"/></div><div><p className="font-semibold mb-2">AI result</p><video ref={remote} autoPlay playsInline muted className="w-full aspect-video bg-slate-950 rounded-xl"/></div></div><label className="block text-sm font-semibold" htmlFor="live-look">Clothing instruction</label><input id="live-look" value={look} onChange={e=>setLook(e.target.value)} className="w-full p-3 border rounded-lg text-slate-900" maxLength={300}/><div className="flex flex-wrap gap-3"><button onClick={start} disabled={!!stream.current} className="bg-indigo-600 text-white px-5 py-2 rounded-lg disabled:opacity-50">Start live AI</button><button onClick={apply} className="bg-violet-600 text-white px-5 py-2 rounded-lg">Apply look</button><button onClick={stop} className="border px-5 py-2 rounded-lg">Stop & disconnect</button></div><p role="status" className="text-sm">{status}</p><p className="text-xs text-slate-500">Beta: Decart may change its realtime signaling protocol. Browser camera access requires HTTPS or localhost. Video is transmitted to Decart while connected.</p></div></section>;
}
