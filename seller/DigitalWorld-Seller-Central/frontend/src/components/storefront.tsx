import Image from 'next/image';
import type { Storefront as StorefrontData } from '../lib/store';

export default function Storefront({ store, assetPath, revision }: { store: StorefrontData; assetPath: string; revision?: number }) {
    const asset = (name: string) => assetPath + '/' + name + (revision === undefined ? '' : '?revision=' + revision);
    return <section className="storefront" style={{ borderTop: '4px solid ' + store.accent }}>
        {store.assets.includes('banner') && <Image unoptimized className="store-banner" src={asset('banner')} width={800} height={250} alt="" />}
        <div className="storefront-heading">
            {store.assets.includes('logo') && <Image unoptimized className="store-logo" src={asset('logo')} width={64} height={64} alt="" />}
            {revision === undefined ? <h1>{store.name}</h1> : <h3>{store.name}</h3>}
        </div>
        {store.description && <p className="store-copy">{store.description}</p>}
        {store.publicEmail && <p><a href={'mailto:' + store.publicEmail}>{store.publicEmail}</a></p>}
        {store.shippingPolicy && <section><h2>Shipping policy</h2><p className="store-copy">{store.shippingPolicy}</p></section>}
        {store.returnPolicy && <section><h2>Return policy</h2><p className="store-copy">{store.returnPolicy}</p></section>}
    </section>;
}
