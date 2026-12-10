import mongoose from 'mongoose';
const CartSchema=new mongoose.Schema({owner:{type:mongoose.Schema.Types.ObjectId,ref:'User',unique:true,required:true},items:[{productId:{type:String,required:true},quantity:{type:Number,min:1,max:99,required:true}}]},{timestamps:true});
export default mongoose.model('Cart',CartSchema);
