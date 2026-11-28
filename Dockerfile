# -------------------------
# Builder Stage
# -------------------------
FROM node:24-bookworm-slim AS builder

WORKDIR /app

# Prevent puppeteer from downloading chrome during npm/pnpm install (not used directly)
ENV PUPPETEER_SKIP_DOWNLOAD=true
ENV CI=false

# Install pnpm
RUN npm install -g pnpm

# Copy manifests first for optimal Docker layer caching
COPY package.json pnpm-lock.yaml* pnpm-workspace.yaml* ./

# Install dependencies using frozen lockfile
RUN pnpm install --frozen-lockfile

# Copy full source
COPY . .

# Build application
RUN pnpm run build

# Remove development dependencies
RUN pnpm prune --prod

# -------------------------
# Production Stage
# -------------------------
FROM node:24-bookworm-slim AS production

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=55913

# Install runtime dependencies: ffmpeg for media info, wget & ca-certificates for healthchecks and HTTPS
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    wget \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Copy compiled artifacts and runtime assets
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/drizzle ./drizzle
COPY --from=builder /app/drizzle.config.ts ./drizzle.config.ts
COPY --from=builder /app/drizzle-supporter.config.ts* ./
COPY --from=builder /app/public ./public
COPY --from=builder /app/CHANGELOG.md ./CHANGELOG.md

EXPOSE 55913

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=2 \
    CMD wget -q --spider http://127.0.0.1:55913/manifest.json || exit 1

LABEL maintainer="yastream"
LABEL description="Stremio addon to stream asian dramas, series and movie"
LABEL org.opencontainers.image.source="https://github.com/hoangtamthai/yastream"

CMD ["node", "dist/server.js"]
