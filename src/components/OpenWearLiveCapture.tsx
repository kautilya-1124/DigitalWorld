import { useEffect, useRef, useState } from 'react';

type Props = { onRecording: (file: File) => void };
export default function OpenWearLiveCapture({ onRecording }: Props) {
  const preview = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const [cameraOn, setCameraOn] = useState(false);
  const [recording, setRecording] = useState(false);
  const [message, setMessage] = useState('Record a short camera clip, then send it to Decart video try-on below.');
  const stopCamera = () => {
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
    streamRef.current?.getTracks().forEach(t => t.stop()); streamRef.current = null;
    if (preview.current) preview.current.srcObject = null;
    setCameraOn(false);
  };
  useEffect(() => () => { recorderRef.current?.stop(); streamRef.current?.getTracks().forEach(t => t.stop()); }, []);
  const startCamera = async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera requires localhost or HTTPS and browser permission.');
      const stream = await navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:{ideal:1280},height:{ideal:720}},audio:false});
      streamRef.current=stream;
      if(preview.current){preview.current.srcObject=stream;await preview.current.play();}
      setCameraOn(true); setMessage('Camera ready. Record up to 10 seconds.');
    } catch(e){setMessage(e instanceof Error ? e.message : 'Could not access camera.');}
  };
  const startRecording = () => {
    if(!streamRef.current || typeof MediaRecorder === 'undefined'){setMessage('Recording is not supported in this browser.');return;}
    const mime = ['video/webm;codecs=vp8','video/webm','video/mp4'].find(t=>MediaRecorder.isTypeSupported(t));
    if(!mime){setMessage('No supported recording format.');return;}
    chunks.current=[];
    const recorder = new MediaRecorder(streamRef.current,{mimeType:mime,videoBitsPerSecond:1500000});
    recorderRef.current=recorder;
    recorder.ondataavailable=e=>{if(e.data.size)chunks.current.push(e.data);};
    recorder.onstop=()=>{
      const blob=new Blob(chunks.current,{type:mime});
      if(blob.size){const ext=mime.includes('mp4')?'mp4':'webm';onRecording(new File([blob],`openwear-camera-${Date.now()}.${ext}`,{type:blob.type}));setMessage('Recording attached to the Decart form below. Select a garment and submit when ready.');}
      setRecording(false);
    };
    recorder.start(250);setRecording(true);setMessage('Recording… click Stop recording when ready (maximum 10 seconds).');
    window.setTimeout(()=>{if(recorder.state==='recording')recorder.stop();},10000);
  };
  return <div className="rounded-xl border border-violet-200 dark:border-slate-700 p-4 space-y-3">
    <h3 className="font-bold">Camera recording · Phase 6</h3>
    <p className="text-sm text-slate-500">Local camera preview is live. Decart AI processing happens after submission, not in real time.</p>
    <video ref={preview} autoPlay muted playsInline className="w-full max-w-lg rounded-lg bg-slate-900 aspect-video object-cover" aria-label="Live camera preview" />
    <div className="flex flex-wrap gap-2">
      {!cameraOn ? <button onClick={()=>void startCamera()} className="rounded-lg bg-violet-700 text-white px-4 py-2">Start camera</button> : <>
        <button disabled={recording} onClick={startRecording} className="rounded-lg bg-violet-700 text-white px-4 py-2 disabled:opacity-50">Record clip</button>
        <button disabled={!recording} onClick={()=>recorderRef.current?.stop()} className="rounded-lg bg-amber-600 text-white px-4 py-2 disabled:opacity-50">Stop recording</button>
        <button onClick={stopCamera} className="rounded-lg bg-slate-700 text-white px-4 py-2">Turn camera off</button>
      </>}
    </div><p role="status" className="text-sm text-slate-600 dark:text-slate-300">{message}</p>
  </div>;
}
