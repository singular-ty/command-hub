# Singular/ty Command Hub — self-host image.
# Multi-stage: install+build, then a lean runtime. Serves on port 3100.
#
# Build:  docker build -t command-hub .
# Run:    docker run -p 3100:3100 --env-file .env.local command-hub
# Compose: docker compose up -d --build   (see docker-compose.yml)

FROM node:22-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json .npmrc ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-slim AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3100 \
    HOSTNAME=0.0.0.0
# Ship the full built tree (not just .next): API routes read modules/, scripts/,
# lib/, docs/, config/ and friends from process.cwd() at request time, so a
# .next-only runtime renders a stripped hub. data/ + local-data/ stay volumes.
COPY --from=build /app ./
# python3: DIMM Drive's dimmctl.sh (scripts/dimm-drive) uses it for config/status JSON.
RUN apt-get update && apt-get install -y --no-install-recommends python3 && \
    rm -rf /var/lib/apt/lists/*
# Local-first stores live under these (mount as volumes to persist).
RUN mkdir -p data local-data && \
    useradd -m hub && chown -R hub:hub /app
USER hub
EXPOSE 3100
# Same liveness as compose: GET /api/health must answer. Timeout covers the
# parallel probes (default 2s each). Restart policy and the 5-attempt cap live
# in docker-compose.yml (on-failure:5, dockerd delay cap 1 minute).
HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3100/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["npx", "next", "start", "-H", "0.0.0.0", "-p", "3100"]
