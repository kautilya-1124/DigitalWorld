const legacyOrigin = process.env.NEXT_PUBLIC_API_URL;
export const sellerApiOrigin = process.env.SELLER_API_ORIGIN ||
    (legacyOrigin === 'http://localhost:5000' ? 'http://127.0.0.1:5000' : legacyOrigin) ||
    'http://127.0.0.1:5000';
