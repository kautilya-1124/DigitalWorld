FROM node:24-bookworm-slim AS manifests
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json backend/package.json
COPY frontend/package.json frontend/package.json

FROM manifests AS build
ARG SELLER_API_ORIGIN=http://backend:5000
ENV SELLER_API_ORIGIN=$SELLER_API_ORIGIN NEXT_TELEMETRY_DISABLED=1
RUN npm ci --workspace frontend --include=dev
COPY frontend/ frontend/
RUN mkdir -p frontend/public && npm run build --workspace frontend && rm -rf frontend/.next-production/cache

FROM manifests AS runtime
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 SELLER_API_ORIGIN=http://backend:5000
RUN npm ci --workspace frontend --omit=dev
COPY --from=build --chown=node:node /app/frontend/.next-production ./frontend/.next-production
COPY --from=build /app/frontend/next.config.js ./frontend/next.config.js
COPY --from=build /app/frontend/public ./frontend/public
USER node
WORKDIR /app/frontend
EXPOSE 3000
CMD ["node", "../node_modules/next/dist/bin/next", "start", "-H", "0.0.0.0", "-p", "3000"]
