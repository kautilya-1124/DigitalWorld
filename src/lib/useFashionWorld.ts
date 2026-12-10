import { useLocation } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { products } from '../data/products';
import { fetchCatalogProducts } from './catalog';
import { isFashionProduct } from './fashion';
export function useFashionWorld() {
 const { pathname } = useLocation();
 const id = pathname.startsWith('/product/') ? pathname.split('/')[2] : '';
 const local = products.find(p => p.id === id);
 const [remote, setRemote] = useState<{id:string; fashion:boolean}|null>(null);
 useEffect(() => { if (!id.startsWith('db_')) return; let active = true; fetchCatalogProducts().then(rows => { const p = rows.find(x => x.id === id); if(active) setRemote({id, fashion: !!p && isFashionProduct(p)}); }).catch(()=>{}); return ()=>{active=false;}; }, [id]);
 return pathname === '/fashion' || pathname.startsWith('/openwear') || (!!local && isFashionProduct(local)) || (remote?.id === id && remote.fashion);
}
