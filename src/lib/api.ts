export const API=import.meta.env.VITE_OPENWEAR_API_URL||'http://localhost:4000';
export const TOKEN_KEY='openwear_account_token';
export async function api(path:string,options:RequestInit={}){const token=sessionStorage.getItem(TOKEN_KEY);const response=await fetch(`${API}${path}`,{...options,headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{ }),...options.headers}});const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.error||`Request failed (${response.status})`);return data;}
