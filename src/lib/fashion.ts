import type { Product } from '../types';
export const isWearable = (p: Pick<Product,'category'>) => /^(fashion|clothing|apparel|shirts?|t-shirts?|tops?|jackets?|hoodies?|dresses?|menswear|womenswear|unisex)$/i.test(p.category.trim());
export const openWearLink = (p: Product) => `/openwear?product=${encodeURIComponent(p.id)}`;

export const isFashionProduct = (p: Pick<Product, "category">) => isWearable(p) || /^(men|women|kids|footwear|shoes|sneakers|fashion[- ]accessories|bags|skirts|jeans|trousers|sweaters)$/i.test(p.category.trim());
