import type { Product } from '../types';
import { API } from './api';
export type CatalogRecord={_id:string;sku:string;name:string;brand:string;category:string;description:string;price:number;stock:number;imageUrl:string;active:boolean};
export function mapCatalogProduct(p:CatalogRecord):Product {return {id:`db_${p._id}`,name:p.name,brand:p.brand,category:p.category,description:p.description||'',price:p.price,originalPrice:p.price,rating:0,reviewCount:0,stock:p.stock,images:p.imageUrl?[p.imageUrl]:[],features:[],specs:[{label:'SKU',value:p.sku}],reviews:[],tags:['new']};}
export async function fetchCatalogProducts():Promise<Product[]> {const response=await fetch(`${API}/api/catalog/products`);if(!response.ok)throw new Error('Catalog unavailable');const rows:CatalogRecord[]=await response.json();return rows.map(mapCatalogProduct);}
