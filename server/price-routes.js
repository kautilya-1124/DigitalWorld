import express from 'express';
import mongoose from 'mongoose';
import rateLimit from 'express-rate-limit';
import { createHash } from 'node:crypto';
const router=express.Router();
const Cache=mongoose.model('PriceComparisonCache',new mongoose.Schema({ _id:String, offers:[mongoose.Schema.Types.Mixed], fetchedAt:Date },{versionKey:false}));
const Budget=mongoose.model('PriceSearchBudget',new mongoose.Schema({_id:String,count:{type:Number,default:0}},{versionKey:false}));
const pending=new Map();
const memoryCache=new Map();
const ttl=6*86400000;
router.use(rateLimit({windowMs:60000,limit:10,message:{error:'Please wait before searching again.'}}));
export function normalizeOffers(rows){
 return (Array.isArray(rows)?rows:[]).flatMap(r=>{
 const price=r.extracted_price; const link=r.link||r.product_link; const title=r.title; const store=r.source;
 if(typeof price!=='number'||!Number.isFinite(price)||price<=0||typeof title!=='string'||typeof store!=='string'||typeof r.price!=='string'||!/(₹|INR)/i.test(r.price))return [];
 try{const u=new URL(link);if(u.protocol!=='https:'||u.username||u.password)return [];return [{title,store,price,link:u.href}];}catch{return [];}
 }).sort((a,b)=>a.price-b.price).slice(0,30);
}
async function search(key,q){
 if(!process.env.SERPAPI_KEY)throw new Error('Configure SERPAPI_KEY in server/.env.');
 const providerUrl=new URL('https://serpapi.com/search.json');
 providerUrl.search=new URLSearchParams({engine:'google_shopping',q,gl:'in',hl:'en',api_key:process.env.SERPAPI_KEY}).toString();
 const providerResponse=await fetch(providerUrl,{signal:AbortSignal.timeout(20000)});
 if(!providerResponse.ok)throw new Error('Shopping provider unavailable or quota exhausted.');
 const providerData=await providerResponse.json();if(providerData.error)throw new Error('Shopping provider returned an error.');
 const result={offers:normalizeOffers(providerData.shopping_results),fetchedAt:new Date()};
 if(mongoose.connection.readyState===1){
 const month=new Date().toISOString().slice(0,7);
 const cap=Math.min(250,Math.max(1,Number(process.env.PRICE_MONTHLY_LIMIT)||200));
 await Budget.updateOne({_id:month},{$setOnInsert:{count:0}},{upsert:true});
 const reserved=await Budget.findOneAndUpdate({_id:month,count:{$lt:cap}},{$inc:{count:1}});
 if(!reserved)throw new Error('Monthly price search budget reached.');
 await Cache.updateOne({_id:key},{$set:result},{upsert:true});return result;
 }
 memoryCache.set(key,result);
 return result;
}
router.get('/',async(req,res)=>{
 const q=typeof req.query.q==='string'?req.query.q.trim().replace(/\s+/g,' '):'';
 if(q.length<3||q.length>180)return res.status(400).json({error:'Invalid product search.'});
 const key=createHash('sha256').update(q.toLowerCase()).digest('hex');let cached;
 try{
 if(mongoose.connection.readyState===1){cached=await Cache.findById(key).lean();}
 else{cached=memoryCache.get(key);if(cached&&Date.now()-new Date(cached.fetchedAt).getTime()>=ttl)cached=undefined;}
 if(cached&&Date.now()-new Date(cached.fetchedAt).getTime()<ttl)return res.json({...cached,cached:true,stale:false});
 if(!process.env.SERPAPI_KEY)throw new Error('Configure SERPAPI_KEY in server/.env.');
 if(!pending.has(key))pending.set(key,search(key,q).finally(()=>pending.delete(key)));
 const result=await pending.get(key);return res.json({...result,cached:false,stale:false});
 }catch(e){if(cached)return res.json({...cached,cached:true,stale:true});return res.status(503).json({error:e.message?.startsWith('Configure')||e.message?.startsWith('Monthly')?e.message:'Price search unavailable. Try again later.'});}
});
export default router;
