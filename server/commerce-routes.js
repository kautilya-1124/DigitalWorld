import mongoose from 'mongoose';
import {Router} from 'express';
import {readFileSync} from 'node:fs';
const catalog=JSON.parse(readFileSync(new URL('./catalog.json',import.meta.url),'utf8'));
import {requireAuth} from './middleware/auth.js';
import Cart from './models/Cart.js';
import Order from './models/Order.js';
import Product from './models/Product.js';
const router=Router(); router.use(requireAuth);
const validItems=items=>Array.isArray(items)&&items.length<=50&&items.every(i=>typeof i.productId==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(i.productId)&&Number.isInteger(i.quantity)&&i.quantity>=1&&i.quantity<=99);
router.get('/cart',async(req,res)=>{try{const cart=await Cart.findOne({owner:req.userId}).lean();res.json({items:cart?.items||[]});}catch{res.status(500).json({error:'Could not load cart'});}});
router.put('/cart',async(req,res)=>{if(!validItems(req.body?.items))return res.status(400).json({error:'Invalid cart items'});try{await Cart.findOneAndUpdate({owner:req.userId},{items:req.body.items.map(({productId,quantity})=>({productId,quantity}))},{upsert:true,runValidators:true});res.json({ok:true});}catch{res.status(500).json({error:'Could not save cart'});}});
router.get('/orders',async(req,res)=>{try{res.json(await Order.find({owner:req.userId}).sort({createdAt:-1}).limit(50).lean());}catch{res.status(500).json({error:'Could not load orders'});}});
router.post('/orders',async(req,res)=>{
 const {items,shipping}=req.body||{};
 if(!validItems(items)||!items.length||!shipping||!['name','address','city','state','zip'].every(k=>typeof shipping[k]==='string'&&shipping[k].trim().length>0&&shipping[k].length<=160))return res.status(400).json({error:'Invalid order'});
 // Aggregate duplicate product IDs to prevent overselling via repeated cart lines.
 const quantities=new Map();for(const item of items)quantities.set(item.productId,(quantities.get(item.productId)||0)+item.quantity);
 if([...quantities.values()].some(q=>q>99))return res.status(400).json({error:'Invalid quantity'});
 const normalized=[...quantities].map(([productId,quantity])=>({productId,quantity}));
 const dbIds=normalized.filter(i=>i.productId.startsWith('db_')).map(i=>i.productId.slice(3));
 if(dbIds.some(id=>!mongoose.isValidObjectId(id)))return res.status(400).json({error:'Invalid product ID'});
 try{
 const dbProducts=await Product.find({_id:{$in:dbIds},active:true}).lean();const byId=new Map(dbProducts.map(p=>[String(p._id),p]));
 const priced=[];
 for(const item of normalized){
  if(item.productId.startsWith('db_')){const p=byId.get(item.productId.slice(3));if(!p)return res.status(400).json({error:'Product unavailable'});if(p.stock<item.quantity)return res.status(409).json({error:`Insufficient stock for ${p.name}`});priced.push({...item,price:p.price});}
  else {if(!Object.hasOwn(catalog,item.productId))return res.status(400).json({error:'Unknown product'});priced.push({...item,price:catalog[item.productId]});}
 }
 const subtotal=priced.reduce((sum,i)=>sum+i.price*i.quantity,0);
 const shippingCost=req.body.shippingMethod==='express'?1499:subtotal>=5000?0:499;
 const total=Math.round((subtotal*1.08+shippingCost)*100)/100;
 // Use MongoDB transaction for atomic stock deduction and order creation.
 const session=await mongoose.startSession();let order;
 try{await session.withTransaction(async()=>{
  for(const item of normalized.filter(i=>i.productId.startsWith('db_'))){const updated=await Product.updateOne({_id:item.productId.slice(3),active:true,stock:{$gte:item.quantity}},{$inc:{stock:-item.quantity}},{session});if(updated.modifiedCount!==1)throw Object.assign(new Error('Stock changed; please refresh cart'),{status:409});}
  const created=await Order.create([{owner:req.userId,items:priced,total,shipping}],{session});order=created[0];
  await Cart.deleteOne({owner:req.userId},{session});
 });}finally{await session.endSession();}
 res.status(201).json({id:String(order._id),date:order.createdAt,items:order.items,total:order.total,shipping:order.shipping});
 }catch(e){return res.status(e.status||500).json({error:e.status?e.message:'Order failed; ensure MongoDB Atlas transactions are available'});}
});
export default router;
