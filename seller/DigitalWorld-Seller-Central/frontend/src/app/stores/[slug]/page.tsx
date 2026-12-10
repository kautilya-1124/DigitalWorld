import { notFound } from 'next/navigation';
import Image from 'next/image';
import Link from 'next/link';
import { z } from 'zod';
import Storefront from '../../../components/storefront';
import { sellerApiOrigin } from '../../../lib/server-api';
import { storefrontSchema } from '../../../lib/store';
import { displayPrice, productData } from '../../../lib/catalog';

const publicProducts = z.object({
    items: z.array(productData.extend({ id: z.string(), images: z.array(z.string()) })),
    next: z.string().nullable(),
});

export default async function PublicStore({ params, searchParams }: {
    params: Promise<{ slug: string }>;
    searchParams: Promise<{ before?: string | string[] }>;
}) {
    const { slug } = await params;
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) notFound();
    const path = '/v1/public/stores/' + encodeURIComponent(slug);
    const { before } = await searchParams;
    const query = typeof before === 'string' && /^[a-f\d]{24}$/i.test(before) ? '?' + new URLSearchParams({ before }) : '';
    const request = (resource: string) => fetch(sellerApiOrigin + '/api' + resource, {
        cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(5_000),
    }).catch(() => undefined);
    const [response, listings] = await Promise.all([request(path), request(path + '/products' + query)]);
    if (response?.status === 404) notFound();
    const store = storefrontSchema.safeParse(response?.ok ? await response.json().catch(() => undefined) : undefined);
    const products = publicProducts.safeParse(listings?.ok ? await listings.json().catch(() => undefined) : undefined);
    return <main className="storefront-page">
        {store.success ? <>
            <Storefront store={store.data} assetPath={'/seller-api' + path + '/assets'} />
            <section className="storefront">
                <h2>Products</h2>
                {!products.success ? <p>Product listings are temporarily unavailable.</p> : products.data.items.length === 0
                    ? <p>This store has no published products.</p> : <ul className="public-products">{products.data.items.map(product => <li key={product.id}>
                        {product.images[0] && <Image unoptimized width={150} height={150}
                            src={'/seller-api' + path + '/products/' + product.id + '/images/' + product.images[0]} alt="" />}
                        <h3>{product.name}</h3><p>{displayPrice(product.priceMinor, product.currency)}</p>
                    </li>)}</ul>}
                {products.success && products.data.next && <Link href={'/stores/' + slug + '?before=' + products.data.next}>Next products</Link>}
            </section>
        </> : <p role="status">Storefront is temporarily unavailable.</p>}
    </main>;
}
