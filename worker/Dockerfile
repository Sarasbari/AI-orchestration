# ---- Build Stage ----
FROM node:20-alpine AS builder

WORKDIR /app

# Copy workspace root
COPY package.json package-lock.json ./
COPY shared/ ./shared/
COPY worker/ ./worker/

# Install dependencies
RUN npm ci

# Build shared first, then worker
RUN npm run build --workspace=shared
RUN npm run build --workspace=worker

# ---- Run Stage ----
FROM node:20-alpine

WORKDIR /app
ENV NODE_ENV=production

COPY --from=builder /app/package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/shared/package.json ./shared/package.json
COPY --from=builder /app/shared/dist ./shared/dist
COPY --from=builder /app/worker/package.json ./worker/package.json
COPY --from=builder /app/worker/dist ./worker/dist
RUN npm prune --omit=dev && chown -R node:node /app
# See api/Dockerfile: retain the non-root user while making the UID explicit
# for Kubernetes admission/runtime checks.
USER 1000

# SIGTERM-compatible — no npm, direct node
CMD ["node", "worker/dist/index.js"]
