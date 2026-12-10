import {Router} from 'express';
import mongoose from 'mongoose';
import Product from './models/Product.js';
const router=Router();
router.get('/products',async(req,res)=>{try{
 const filter={active:true};
 if(typeof req.query.category==='string'&&req.query.category.length<=80)filter.category=req.query.category;
 if(req.query.inStock==='true')filter.stock={$gt:0};
 if(typeof req.query.search==='string'&&req.query.search.trim()){const term=req.query.search.trim().slice(0,80).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');filter.$or=['name','brand','description'].map(k=>({[k]:{$regex:term,$options:'i'}}));}
 const sort=req.query.sort==='price-asc'?{price:1}:req.query.sort==='price-desc'?{price:-1}:{createdAt:-1};
 res.json(await Product.find(filter).sort(sort).limit(200).select('-__v').lean());
}catch{return res.status(500).json({error:'Could not load products'});}});
router.get('/products/:id',async(req,res)=>{if(!mongoose.isValidObjectId(req.params.id))return res.status(400).json({error:'Invalid product ID'});try{const product=await Product.findOne({_id:req.params.id,active:true}).lean();if(!product)return res.status(404).json({error:'Product not found'});res.json(product);}catch{res.status(500).json({error:'Could not load product'});}});
export default router;
