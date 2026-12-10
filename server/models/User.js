import mongoose from 'mongoose';
const schema = new mongoose.Schema({name:{type:String,required:true,trim:true,maxlength:80},email:{type:String,required:true,unique:true,lowercase:true,trim:true},role:{type:String,enum:['customer','admin'],default:'customer',immutable:true},passwordHash:{type:String,required:true,select:false}},{timestamps:true});
export default mongoose.model('OpenWearUser',schema);
