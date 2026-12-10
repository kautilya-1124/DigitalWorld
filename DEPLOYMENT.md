# Deployment

## Frontend on Vercel

Import the repository into Vercel from its root directory. Vercel detects the
Vite build (`npm run build`, output directory `dist`); `vercel.json` keeps
client-side routes working on refresh.

Set this project environment variable before deploying:

| Name | Value |
| --- | --- |
| `VITE_OPENWEAR_API_URL` | The deployed Render API URL, with no trailing slash |

Redeploy after changing the variable.

## API on Render

Create a Render Blueprint from the repository root using `render.yaml`. The
service builds and starts from `server/`. Provide these values when prompted:

| Name | Value |
| --- | --- |
| `MONGODB_URI` | MongoDB connection string for the production database |
| `FRONTEND_ORIGIN` | The Vercel production origin, for example `https://your-app.vercel.app` |

Render generates `JWT_SECRET` and sets `NODE_ENV=production`. Keep API keys
and database credentials in the hosting providers' environment settings; do
not commit local `.env` files.

After both services are deployed, make sure `VITE_OPENWEAR_API_URL` points to
the Render service and `FRONTEND_ORIGIN` exactly matches the Vercel origin.
If the frontend URL changes, update `FRONTEND_ORIGIN` in Render.

Optional integrations need their own server-side environment variables:
`DECART_API_KEY` for Decart features and `SERPAPI_KEY` for price search. The
photo try-on route also requires a separately hosted FASHN worker configured
with `VTON_SERVICE_URL` and its model weights; the Node API deployment does
not include that worker.
