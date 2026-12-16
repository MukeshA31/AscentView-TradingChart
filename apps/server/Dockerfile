# ==============================================================================
# AscentView Backend API Server — Multi-Stage Production Dockerfile
# ==============================================================================

# ------------------------------------------------------------------------------
# Stage 1: Build Dependencies & Compile TypeScript
# ------------------------------------------------------------------------------
FROM node:22-alpine AS builder

WORKDIR /app

# Copy root & server package manifests
COPY package.json ./
COPY apps/server/package*.json ./apps/server/
COPY apps/server/tsconfig.json ./apps/server/

# Install dependencies
RUN npm config set fetch-retries 5 && \
    npm config set fetch-retry-maxtimeout 120000 && \
    npm install --no-audit --no-fund --workspace=@ascentview/server

# Copy server source code
COPY apps/server/src ./apps/server/src

# Compile TypeScript
RUN npm --prefix apps/server run build

# Prune dev dependencies for lean production deployment
RUN npm prune --omit=dev --workspace=@ascentview/server

# ------------------------------------------------------------------------------
# Stage 2: Minimal Production Runtime Container
# ------------------------------------------------------------------------------
FROM node:22-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=4000

# Security: Non-root service account
RUN addgroup -S -g 1001 ascentview && \
    adduser -S -u 1001 -G ascentview ascentview

COPY --from=builder --chown=ascentview:ascentview /app/node_modules ./node_modules
COPY --from=builder --chown=ascentview:ascentview /app/apps/server/dist ./dist
COPY --from=builder --chown=ascentview:ascentview /app/apps/server/package.json ./package.json

USER ascentview

EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://localhost:4000/health || exit 1

CMD ["node", "dist/index.js"]
