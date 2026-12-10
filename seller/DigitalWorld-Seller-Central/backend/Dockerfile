FROM node:24-bookworm-slim AS manifests
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json backend/package.json
COPY frontend/package.json frontend/package.json

FROM manifests AS build
RUN npm ci --workspace backend --include=dev
COPY backend/tsconfig.json backend/tsconfig.json
COPY backend/src backend/src
RUN npm run build --workspace backend

FROM manifests AS runtime
ENV NODE_ENV=production HOST=0.0.0.0 PORT=5000
RUN npm ci --workspace backend --omit=dev
COPY --from=build /app/backend/dist ./backend/dist
USER node
WORKDIR /app/backend
EXPOSE 5000
CMD ["node", "dist/index.js"]
