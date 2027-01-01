FROM node:24-bookworm-slim AS deps

WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Tahap build pengetahuan dipisah agar perubahan kode runtime (route/retrieve)
# tidak memicu ulang embedding 4.000+ dokumen saat rebuild image.
FROM node:24-bookworm-slim AS knowledge

WORKDIR /app
ENV NODE_ENV=production \
    KNOWLEDGE_MODEL_DIR=/app/models \
    KNOWLEDGE_DB_PATH=/app/knowledge/knowledge.db

COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY scripts/knowledge-fetch-model.mjs scripts/knowledge-build.mjs ./scripts/
COPY src/config.js src/db.js ./src/
COPY src/knowledge/embedder.js src/knowledge/dataset.js src/knowledge/store.js \
     src/knowledge/build.js src/knowledge/project.js src/knowledge/xlsx.js ./src/knowledge/
COPY knowledge ./knowledge

# JWT_SECRET build-only: config.js menolak NODE_ENV=production tanpa secret,
# sedangkan skrip build tidak memakai autentikasi. Nilai ini tidak disimpan
# sebagai ENV image; runtime tetap memakai JWT_SECRET dari env_file.
RUN export JWT_SECRET=build-only-secret-not-used-at-runtime \
    && node scripts/knowledge-fetch-model.mjs \
    && node scripts/knowledge-build.mjs --db /app/knowledge/knowledge.db --model-dir /app/models

FROM node:24-bookworm-slim

WORKDIR /app
ENV NODE_ENV=production

COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY scripts ./scripts
COPY src ./src
COPY knowledge ./knowledge
COPY --from=knowledge /app/models ./models
COPY --from=knowledge /app/knowledge/knowledge.db ./knowledge/knowledge.db

# Model embedding + indeks pengetahuan sudah di-bake ke image agar runtime
# tidak membutuhkan internet/GPU. bookworm-slim dipakai karena
# onnxruntime-node membutuhkan glibc (tidak jalan di Alpine/musl).
ENV KNOWLEDGE_MODEL_DIR=/app/models \
    KNOWLEDGE_DB_PATH=/app/knowledge/knowledge.db
RUN mkdir -p /app/data /app/uploads \
    && chown -R node:node /app

USER node

EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4000/api/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "src/server.js"]
