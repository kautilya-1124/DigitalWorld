import io, os
from fastapi import FastAPI, UploadFile, File, Form, HTTPException
from fastapi.responses import Response
from PIL import Image
app=FastAPI(title='OpenWear FASHN VTON Worker')
pipeline=None
@app.on_event('startup')
def load_model():
 global pipeline
 if os.getenv('VTON_WEIGHTS_DIR'):
  from fashn_vton import TryOnPipeline
  pipeline=TryOnPipeline(weights_dir=os.environ['VTON_WEIGHTS_DIR'])
@app.get('/health')
def health(): return {'ready':pipeline is not None}
@app.post('/tryon')
async def tryon(person:UploadFile=File(...),garment:UploadFile=File(...),category:str=Form('tops')):
 if pipeline is None: raise HTTPException(503,'Model not loaded. Configure VTON_WEIGHTS_DIR.')
 if category not in ('tops','bottoms','one-pieces'): raise HTTPException(400,'Invalid category')
 try:
  raw_person=await person.read();raw_garment=await garment.read()
  if len(raw_person)>8*1024*1024 or len(raw_garment)>8*1024*1024: raise HTTPException(413,'Image too large')
  p=Image.open(io.BytesIO(raw_person)).convert('RGB');g=Image.open(io.BytesIO(raw_garment)).convert('RGB')
  if p.width*p.height>16000000 or g.width*g.height>16000000: raise HTTPException(413,'Image dimensions too large')
  result=pipeline(person_image=p,garment_image=g,category=category)
  out=io.BytesIO();result.images[0].save(out,format='PNG')
  return Response(out.getvalue(),media_type='image/png')
 except HTTPException: raise
 except Exception: raise HTTPException(422,'Invalid image or inference failure')
