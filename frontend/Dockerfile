# ---- Build Stage ----
FROM node:20-alpine AS builder

WORKDIR /app

# Browser URLs are compiled into the static bundle. Production uses same-origin
# routing; the local Kubernetes tutorial supplies localhost port-forwards.
ARG VITE_API_URL
ARG VITE_WS_URL
ENV VITE_API_URL=$VITE_API_URL
ENV VITE_WS_URL=$VITE_WS_URL

# Copy workspace root and packages
COPY package.json package-lock.json ./
COPY shared/ ./shared/
COPY frontend/ ./frontend/

# Install dependencies
RUN npm ci

# Build shared and frontend
RUN npm run build --workspace=shared
RUN npm run build --workspace=frontend

# ---- Run Stage ----
FROM nginxinc/nginx-unprivileged:alpine

# Copy built assets from builder
COPY --from=builder /app/frontend/dist /usr/share/nginx/html
# The unprivileged image reads this location. Keep the SPA fallback and cache
# policy from the repository configuration rather than the image default.
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf

# Expose port 80
EXPOSE 8080

CMD ["nginx", "-g", "daemon off;"]
