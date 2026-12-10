import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Zap, Shirt, Search, Sun, Moon, Heart, ShoppingCart, User, Menu, X, LogOut } from 'lucide-react';
import { useStore } from '../store/StoreContext';
import { useFashionWorld } from '../lib/useFashionWorld';
import { useTheme } from '../store/ThemeContext';

export default function Navbar() {
  const location = useLocation();
  const navigate = useNavigate();
  const fashion = useFashionWorld();
  const { cartCount, wishlist, user, logout } = useStore();
  const { theme, toggleTheme } = useTheme();
  const [query, setQuery] = useState('');
  const [mobile, setMobile] = useState(false);
  const search = (e: React.FormEvent) => { e.preventDefault(); navigate(fashion ? `/fashion?search=${encodeURIComponent(query)}` : `/products?search=${encodeURIComponent(query)}`); };
  const links = fashion ? [ ['Home','/fashion'],['Men','/fashion?category=Men'],['Women','/fashion?category=Women'],['Kids','/fashion?category=Kids'],['New Arrivals','/fashion?category=All'],['Bestsellers','/fashion?category=All'],['Offers','/fashion?category=All'],['OpenWear ✦ AI','/openwear'],['About','/about'] ] : [ ['Home','/'],['Categories','/products'],["⚡ Today's Deals",'/products?tag=deal'],['New Arrivals','/products?tag=new'],['Best Sellers','/products?tag=bestseller'],['Brands','/products'],['About','/about'],['Contact','/contact'] ];
  return <header className={`world-header ${fashion ? 'world-header-fashion' : 'world-header-digital'}`}>
    <div className="world-header-top world-shell">
      <Link to={fashion ? '/fashion' : '/'} className="world-logo"><span className="world-logo-icon">{fashion ? <Shirt size={24}/> : <Zap size={25}/>}</span><span>{fashion ? <>Fashion<b>World</b></> : <>Digital<b>World</b></>}</span></Link>
      <form className="world-search" onSubmit={search}><Search size={21}/><input aria-label="Search products" value={query} onChange={e=>setQuery(e.target.value)} placeholder={fashion ? 'Search for clothes, brands, styles...' : 'Search for products, brands, categories...'}/></form>
      <div className="world-actions"><Link className="world-switch" to={fashion ? '/' : '/fashion'}>{fashion ? <Zap size={18}/> : <Shirt size={18}/>}<span>Switch to {fashion ? 'Digital' : 'Fashion'} World</span></Link><button title="Toggle theme" onClick={toggleTheme}>{theme === 'dark' ? <Sun size={22}/> : <Moon size={22}/>}</button><Link to="/wishlist" aria-label="Wishlist"><Heart size={23}/>{wishlist.length>0&&<i>{wishlist.length}</i>}</Link><Link to="/cart" aria-label="Cart"><ShoppingCart size={23}/>{cartCount>0&&<i>{cartCount}</i>}</Link>{user ? <button onClick={logout} title="Log out"><LogOut size={21}/></button> : <Link className="world-login" to="/login"><User size={18}/> Login</Link>}<button className="world-menu-toggle" onClick={()=>setMobile(!mobile)} aria-label="Toggle navigation">{mobile?<X/>:<Menu/>}</button></div>
    </div>
    <div className={`world-nav-wrap ${mobile?'world-nav-mobile-open':''}`}><nav className="world-nav world-shell">{links.map(([label,to])=><Link key={label} to={to} onClick={()=>setMobile(false)} className={(location.pathname===to || (to==='/fashion' && location.pathname==='/fashion'))?'active':''}>{label}</Link>)}{!fashion&&<div className="world-tab-switch"><Link className="selected" to="/"><Zap size={17}/> Digital World</Link><Link to="/fashion"><Shirt size={17}/> Fashion World</Link></div>}</nav></div>
  </header>;
}
