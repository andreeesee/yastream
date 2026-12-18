# -------------------------
# Static FFprobe Stage (multi-arch, ~40MB vs ~400MB apt ffmpeg)
# -------------------------
FROM mwader/static-ffmpeg:7.1 AS ffprobe

# -------------------------
# Builder Stage
# -------------------------
FROM --platform=$BUILDPLATFORM node:24-bookworm-slim AS builder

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

# Install ARM64 production dependencies natively on BUILDPLATFORM (pulls linux-arm64 optional native binaries like lightningcss)
FROM --platform=$BUILDPLATFORM node:24-bookworm-slim AS prod-deps
WORKDIR /app
ENV PUPPETEER_SKIP_DOWNLOAD=true
ENV CI=false
RUN npm install -g pnpm
COPY package.json pnpm-lock.yaml* pnpm-workspace.yaml* ./
RUN pnpm install --prod --frozen-lockfile --config.supportedArchitectures.os=linux --config.supportedArchitectures.cpu=arm64 --config.supportedArchitectures.libc=glibc

# -------------------------
# Production Stage
# -------------------------
FROM node:24-bookworm-slim AS production

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=55913

# Install minimal runtime dependencies: tini for PID-1 zombie reaping, wget for healthcheck, ca-certificates for HTTPS
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    tini \
    wget \
    && rm -rf /var/lib/apt/lists/*

# Copy static ffprobe binary (built with OpenSSL HTTPS/TLS support)
COPY --from=ffprobe /ffprobe /usr/local/bin/ffprobe

# Copy compiled artifacts and runtime assets owned by non-root node user
COPY --from=builder --chown=node:node /app/dist ./dist
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/package.json ./package.json
COPY --from=builder --chown=node:node /app/drizzle ./drizzle
COPY --from=builder --chown=node:node /app/public ./public
COPY --from=builder --chown=node:node /app/CHANGELOG.md ./CHANGELOG.md

RUN chown node:node /app

USER node

EXPOSE 55913

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=2 \
    CMD wget -q --spider http://127.0.0.1:55913/manifest.json || exit 1

LABEL maintainer="yastream"
LABEL description="Stremio addon to stream asian dramas, series and movie"
LABEL org.opencontainers.image.source="https://github.com/andreeesee/yastream"

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "dist/server.js"]
