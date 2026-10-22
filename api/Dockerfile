# ---- Build Stage ----
FROM node:20-alpine AS builder

WORKDIR /app

# Copy workspace root
COPY package.json package-lock.json ./
COPY shared/ ./shared/
COPY api/ ./api/

# Install dependencies
RUN npm ci

# Build shared first, then api
RUN npm run build --workspace=shared
RUN npm run build --workspace=api

# ---- Run Stage ----
FROM node:20-alpine

WORKDIR /app
ENV NODE_ENV=production

COPY --from=builder /app/package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/shared/package.json ./shared/package.json
COPY --from=builder /app/shared/dist ./shared/dist
COPY --from=builder /app/api/package.json ./api/package.json
COPY --from=builder /app/api/dist ./api/dist
COPY --from=builder /app/api/src/models/schema.sql ./api/dist/models/schema.sql
RUN chown -R node:node /app
# Kubernetes restricted security policies can verify a numeric UID but not the
# image's named `node` user. Node's standard non-root user is UID 1000.
USER 1000

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://localhost:3000/api/health || exit 1

CMD ["node", "api/dist/index.js"]
