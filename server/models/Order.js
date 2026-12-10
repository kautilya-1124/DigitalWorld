import mongoose from 'mongoose';
const OrderSchema = new mongoose.Schema({owner:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true,index:true},items:[{productId:{type:String,required:true},quantity:{type:Number,min:1,max:99,required:true},price:{type:Number,required:true}}],total:{type:Number,required:true},shipping:{name:String,address:String,city:String,state:String,zip:String},status:{type:String,default:'demo-confirmed'}},{timestamps:true});
export default mongoose.model('Order',OrderSchema);
