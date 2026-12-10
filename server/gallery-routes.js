import {Router} from 'express';
import multer from 'multer';
import mongoose from 'mongoose';
import {requireAuth} from './middleware/auth.js';
import TryOnImage from './models/TryOnImage.js';
const router=Router();router.use(requireAuth);
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:3*1024*1024,files:1}});
function validImage(file){if(!file)return false;const b=file.buffer;return (file.mimetype==='image/png'&&b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))||(file.mimetype==='image/jpeg'&&b[0]===255&&b[1]===216&&b[2]===255)||(file.mimetype==='image/webp'&&b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP');}
router.get('/',async(req,res)=>{try{const images=await TryOnImage.find({owner:req.userId}).select('-bytes').sort({createdAt:-1}).limit(40).lean();res.json(images.map(({_id,name,productId,mime,size,createdAt})=>({id:String(_id),name,productId,mime,size,createdAt})));}catch{res.status(500).json({error:'Gallery unavailable'});}});
router.post('/',upload.single('image'),async(req,res)=>{if(!validImage(req.file))return res.status(400).json({error:'Upload a valid PNG, JPEG or WebP image (max 3 MB).'});const name=String(req.body.name||'Try-on result').trim();const productId=String(req.body.productId||'').trim();if(!name||name.length>80||productId.length>100)return res.status(400).json({error:'Invalid image metadata'});try{const count=await TryOnImage.countDocuments({owner:req.userId});if(count>=40)return res.status(409).json({error:'Gallery limit reached (40). Delete an old image first.'});const image=await TryOnImage.create({owner:req.userId,name,productId,mime:req.file.mimetype,bytes:req.file.buffer,size:req.file.size});res.status(201).json({id:String(image._id),name:image.name});}catch{res.status(500).json({error:'Could not save image'});}});
router.get('/:id/image',async(req,res)=>{if(!mongoose.isValidObjectId(req.params.id))return res.status(400).end();const item=await TryOnImage.findOne({_id:req.params.id,owner:req.userId});if(!item)return res.status(404).end();res.set({'Content-Type':item.mime,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Disposition':'inline'});res.send(item.bytes);});
router.delete('/:id',async(req,res)=>{if(!mongoose.isValidObjectId(req.params.id))return res.status(400).json({error:'Invalid ID'});const result=await TryOnImage.findOneAndDelete({_id:req.params.id,owner:req.userId});if(!result)return res.status(404).json({error:'Not found'});res.status(204).end();});
export default router;
