# ==============================================================================
# AscentView Web Frontend — Multi-Stage Production Dockerfile (Angular + Nginx)
# ==============================================================================

# ------------------------------------------------------------------------------
# Stage 1: Build Angular Standalone Production Bundle
# ------------------------------------------------------------------------------
FROM node:22-alpine AS builder

WORKDIR /app

# Copy root and web package configs
COPY package.json ./
COPY apps/web/package*.json ./apps/web/

# Install workspace dependencies
RUN npm install --workspace=@ascentview/web

# Copy source code and configurations
COPY apps/web ./apps/web

# Compile Angular production distribution
RUN npm --prefix apps/web run build -- --configuration=production

# ------------------------------------------------------------------------------
# Stage 2: High-Performance Production Nginx Server
# ------------------------------------------------------------------------------
FROM nginx:1.27-alpine AS runner

# Remove default boilerplate configuration
RUN rm -rf /etc/nginx/conf.d/*

# Copy customized Nginx configuration with security headers & gzip
COPY deploy/nginx/nginx.conf /etc/nginx/nginx.conf
COPY deploy/nginx/default.conf /etc/nginx/conf.d/default.conf

# Copy compiled static HTML/JS/CSS assets
COPY --from=builder /app/apps/web/dist/ascentview-web/browser /usr/share/nginx/html

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://localhost/ || exit 1

CMD ["nginx", "-g", "daemon off;"]
