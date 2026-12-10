import jwt from 'jsonwebtoken';
export function requireAuth(req,res,next){const token=/^Bearer (.+)$/i.exec(req.get('authorization')||'')?.[1];if(!token)return res.status(401).json({error:'Sign in required'});try{const data=jwt.verify(token,process.env.JWT_SECRET,{algorithms:['HS256']});req.userId=data.sub;next();}catch{return res.status(401).json({error:'Invalid or expired session'});}}
