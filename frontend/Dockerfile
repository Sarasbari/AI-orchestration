# ---- Build Stage ----
FROM node:20-alpine AS builder

WORKDIR /app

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

# Expose port 80
EXPOSE 8080

CMD ["nginx", "-g", "daemon off;"]
