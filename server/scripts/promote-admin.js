import 'dotenv/config';
import mongoose from 'mongoose';
import User from '../models/User.js';
const email=process.argv[2]?.trim().toLowerCase();
if(!email||!/^\S+@\S+\.\S+$/.test(email)||!process.env.MONGODB_URI){console.error('Usage: npm run promote-admin -- registered@email.com (requires MONGODB_URI)');process.exit(1);}
try{await mongoose.connect(process.env.MONGODB_URI);const user=await User.findOne({email});if(!user)throw new Error('Registered user not found');await User.collection.updateOne({_id:user._id},{$set:{role:'admin'}});console.log('Admin role granted to:',user.email);}catch(e){console.error(e.message);process.exitCode=1;}finally{await mongoose.disconnect();}
