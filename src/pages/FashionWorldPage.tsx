import { useMemo, useState, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, Camera, Heart, ShoppingCart, Shirt, Truck, RotateCcw, ShieldCheck, Sparkles, Flame } from 'lucide-react';
import { products } from '../data/products';
import type { Product } from '../types';
import { useStore } from '../store/StoreContext';
import OpenWearFloatingPanel from '../components/OpenWearFloatingPanel';
import { formatINR } from '../lib/currency';

import { isFashionProduct } from '../lib/fashion';
import { fetchCatalogProducts } from '../lib/catalog';
const categories = [
  { name:'Men', description:'Shirts, T-Shirts, Jackets & More', image:'https://images.unsplash.com/photo-1617127365659-c47fa864d8bc?auto=format&fit=crop&w=500&q=85' },
  { name:'Women', description:'Dresses, Tops, Kurtas & More', image:'https://images.unsplash.com/photo-1539109136881-3be0616acf4b?auto=format&fit=crop&w=500&q=85' },
  { name:'Kids', description:'Trendy & Comfortable Outfits', image:'https://images.unsplash.com/photo-1503919005314-30d93d07d823?auto=format&fit=crop&w=500&q=85' },
  { name:'Footwear', description:'Sneakers, Casual & Sports', image:'https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=500&q=85' },
  { name:'Accessories', description:'Watches, Belts, Bags & More', image:'https://images.unsplash.com/photo-1511499767150-a48a237f0083?auto=format&fit=crop&w=500&q=85' },
  { name:'OpenWear', description:'Try Clothes Virtually with AI', image:'https://images.unsplash.com/photo-1598032895397-b9472444bf93?auto=format&fit=crop&w=500&q=85' },
];
const classify = (p:Product) => p.id==='f4'||p.id==='f6'?'Women':p.id==='f1'||p.id==='f2'||p.id==='f3'||p.id==='f5'?'Men':'Kids';
export default function FashionWorldPage(){
 const [params,setParams] = useSearchParams();
 const [cloud,setCloud] = useState<Product[]>([]);
 useEffect(()=>{let active=true;fetchCatalogProducts().then(rows=>{if(active)setCloud(rows);}).catch(()=>{});return()=>{active=false;};},[]);
 const clothing=useMemo(()=>[...products,...cloud].filter(isFashionProduct),[cloud]);
 const [filter,setFilter]=useState('All');
 const [panel,setPanel]=useState<Product|null>(null);
 const {addToCart,toggleWishlist,isInWishlist}=useStore();
 const active=params.get('category')||filter;
 const search=params.get('search')?.toLowerCase()||'';
 const shown=useMemo(()=>clothing.filter(p=>(active==='All'||classify(p)===active||p.name.toLowerCase().includes(active.toLowerCase())) && (!search||p.name.toLowerCase().includes(search)||p.brand.toLowerCase().includes(search))),[active,search,clothing]);
 const changeFilter=(f:string)=>{setFilter(f);setParams(f==='All'?{}:{category:f});};
 return <div className="fashion-store world-shell">
  <section className="fashion-hero"><div className="fashion-hero-copy"><p className="eyebrow">NEW SEASON COLLECTION <span>━━━━</span></p><h1>Latest Fashion <em>Trends</em></h1><p>Discover stylish clothes, daily wear, and premium outfits for every occasion.</p><div className="hero-buttons"><a href="#trending" className="gradient-button"><Shirt size={20}/> Shop Now <ArrowRight size={18}/></a><Link className="outline-pink" to="/openwear"><Camera size={20}/> Try in OpenWear <small>AI</small></Link></div></div><div className="fashion-hero-visual"><img src="https://images.unsplash.com/photo-1483985988355-763728e1935b?auto=format&fit=crop&w=1100&q=85" alt="New season fashion collection"/></div><div className="fashion-hero-perks"><div><Truck/> <span><b>Free Shipping</b><small>On orders over ₹999</small></span></div><div><RotateCcw/><span><b>Easy Returns</b><small>7-day hassle-free</small></span></div><div><ShieldCheck/><span><b>100% Authentic</b><small>Genuine brands only</small></span></div></div></section>
  <section className="world-section"><div className="section-heading"><div><h2><span className="pink-stripe"/>Shop by Category</h2><p>Find your style in every category</p></div><a href="#trending">View All Categories <ArrowRight size={17}/></a></div><div className="fashion-categories">{categories.map(cat=><button key={cat.name} onClick={()=>cat.name==='OpenWear'?window.location.assign('/openwear'):changeFilter(cat.name)} className="fashion-category"><img src={cat.image} alt=""/><span><b>{cat.name}</b><small>{cat.description}</small></span><ArrowRight size={16}/></button>)}</div></section>
  <section className="world-section" id="trending"><div className="section-heading"><div><h2><Flame className="orange-icon"/> Trending Collection</h2><p>Most loved styles of the season</p></div><div className="filter-pills">{['All','Men','Women','T-Shirt','Jacket','Dress'].map(f=><button key={f} onClick={()=>changeFilter(f)} className={active===f?'active':''}>{f}</button>)}</div></div><div className="fashion-products">{shown.map(p=><article className="fashion-product" key={p.id}><Link to={`/product/${p.id}`} className="fashion-product-image"><img src={p.images[0]} alt={p.name} loading="lazy"/><span className="sale-pill">{Math.round((1-p.price/p.originalPrice)*100)}% OFF</span></Link><button aria-label={`Toggle wishlist for ${p.name}`} onClick={()=>toggleWishlist(p)} className={`heart-button ${isInWishlist(p.id)?'hearted':''}`}><Heart size={20} fill={isInWishlist(p.id)?'currentColor':'none'}/></button><div className="fashion-product-info"><Link to={`/product/${p.id}`}><h3>{p.name}</h3></Link>  <p><b>{formatINR(p.price, 0)}</b> <del>{formatINR(p.originalPrice, 0)}</del> <span>{Math.round((1-p.price/p.originalPrice)*100)}% OFF</span></p><div className="fashion-product-buttons"><button onClick={()=>addToCart(p)}><ShoppingCart size={15}/> Add to Cart</button><button onClick={()=>setPanel(p)}><Camera size={15}/> Try in OpenWear</button></div></div></article>)}</div>{shown.length===0&&<div className="empty-fashion">No matching fashion products. <button onClick={()=>changeFilter('All')}>Show all</button></div>}</section>
  <section className="fashion-promo"><Sparkles size={28}/><div><h2>Meet OpenWear AI Fitting Room</h2><p>Preview outfits with your camera, upload garments, and explore photo-based AI try-on.</p></div><Link className="gradient-button" to="/openwear">Explore OpenWear <ArrowRight size={18}/></Link></section>
  {panel&&<OpenWearFloatingPanel product={panel} onClose={()=>setPanel(null)}/>}
 </div>
}
