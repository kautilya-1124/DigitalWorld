import User from '../models/User.js';
import {requireAuth} from './auth.js';
export const requireAdmin=[requireAuth,async(req,res,next)=>{try{const user=await User.findById(req.userId).select('role').lean();if(!user)return res.status(401).json({error:'Account not found'});if(user.role!=='admin')return res.status(403).json({error:'Admin access required'});next();}catch{return res.status(500).json({error:'Authorization failed'});}}];
