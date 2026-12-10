import mongoose from 'mongoose';
const schema=new mongoose.Schema({owner:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true,index:true},name:{type:String,required:true,maxlength:80},productId:{type:String,maxlength:100,default:''},mime:{type:String,enum:['image/png','image/jpeg','image/webp'],required:true},bytes:{type:Buffer,required:true},size:{type:Number,required:true}},{timestamps:true});
schema.index({owner:1,createdAt:-1});
export default mongoose.model('TryOnImage',schema);
