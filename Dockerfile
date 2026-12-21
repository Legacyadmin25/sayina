FROM node:20-bookworm-slim

# Install LibreOffice (headless Word -> PDF conversion), fonts, and curl for healthchecks
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
      libreoffice-writer-nogui \
      fonts-dejavu-core \
      fonts-liberation \
      ca-certificates \
      curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install production Node dependencies first for better layer caching
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# Copy backend source and Knex configuration
COPY knexfile.js ./
COPY server ./server

# Prepare writable directories for temporary uploads and logs
RUN mkdir -p /app/uploads /app/logs && chown -R node:node /app

USER node

EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD curl -fsS http://127.0.0.1:5000/health || exit 1

CMD ["sh", "-c", "npx knex migrate:latest --env production && node server/index.js"]
