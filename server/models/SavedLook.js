import mongoose from 'mongoose';
const schema = new mongoose.Schema({owner:{type:mongoose.Schema.Types.ObjectId,ref:'OpenWearUser',required:true,index:true},name:{type:String,required:true,trim:true,maxlength:60},prompt:{type:String,required:true,maxlength:500}},{timestamps:true});
export default mongoose.model('OpenWearSavedLook',schema);
