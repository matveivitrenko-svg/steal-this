# syntax=docker/dockerfile:1

# ---------- Этап 1: сборка фронтенда ----------
FROM node:24-bookworm-slim AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

# ---------- Этап 2: рабочий образ ----------
FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production \
    PORT=8787 \
    DATABASE_PATH=/app/data/steal.db \
    UPLOAD_DIR=/app/data/uploads
WORKDIR /app

# git нужен для резервного копирования данных в приватный GitHub-репозиторий (GITHUB_DATA_*).
RUN apt-get update \
    && apt-get install -y --no-install-recommends git ca-certificates \
    && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY server ./server
COPY shared ./shared
COPY seed-src ./seed-src
COPY seed-snapshot ./seed-snapshot
COPY scripts/set-admin-password.js ./scripts/set-admin-password.js
COPY --from=build /app/dist ./dist

# Папка для SQLite и загруженных фото должна быть доступна непривилегированному пользователю.
RUN mkdir -p /app/data/uploads && chown -R node:node /app/data
USER node

EXPOSE 8787
VOLUME ["/app/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 8787) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server/index.js"]
