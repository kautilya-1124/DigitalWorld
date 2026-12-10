# Phase 16 — Private AI fitting gallery

Run MongoDB Atlas, Express backend and React frontend as in Phase 15. Sign in to OpenWear, visit `/openwear`, and find **AI Fitting Results Gallery**. Generate a try-on image using your configured AI service, download it, then upload the resulting PNG/JPEG/WebP to the gallery. Gallery images are stored as binary in MongoDB, accessible only to their owner using JWT authentication. Max 3 MB/image, 40/account. Avoid uploading sensitive photos without consent.

This phase does NOT automatically capture Decart video output or the FASHN result: manual image upload is required. It does not use S3 or Cloudinary, and it does not claim GPU inference is configured. MongoDB document storage is intended for a small student project; use object storage for production scale. Do not commit server/.env.
