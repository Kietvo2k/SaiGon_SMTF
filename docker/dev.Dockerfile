# Môi trường dev cục bộ cho SaiGon SMTF (M1-FUNCTIONS): Firebase Emulator + seed + API dev + web Vite.
# Không còn FastAPI/SQLite; mọi thao tác cần quyền đi qua handler api/index.ts chạy trên emulator.
FROM node:24-bookworm-slim

ENV NODE_ENV=development \
    HOST=0.0.0.0 \
    PORT=8900 \
    VITE_PORT=5173 \
    SMTF_FIREBASE_CONFIG=/app/docker/firebase.docker.json

# Firestore/Database emulator chạy bằng Java; firebase-tools khóa cùng phiên bản với máy dev.
RUN apt-get update \
    && apt-get install -y --no-install-recommends openjdk-17-jre-headless \
    && rm -rf /var/lib/apt/lists/* \
    && npm install -g firebase-tools@15.40.0

WORKDIR /app

# Cài dependency trước để tận dụng cache layer (bỏ qua script tải binary không cần cho dev).
COPY package.json package-lock.json ./
COPY shared/package.json ./shared/package.json
COPY outputs/smart-traffic/web/package.json ./outputs/smart-traffic/web/package.json
RUN npm ci --ignore-scripts --no-audit --no-fund

COPY api ./api
COPY server ./server
COPY scripts ./scripts
COPY shared ./shared
COPY firebase ./firebase
COPY docker ./docker
COPY vercel.json ./vercel.json
COPY outputs/smart-traffic/web/index.html outputs/smart-traffic/web/index-citizen.html outputs/smart-traffic/web/index-officer.html ./outputs/smart-traffic/web/
COPY outputs/smart-traffic/web/vite.config.ts outputs/smart-traffic/web/tsconfig.json ./outputs/smart-traffic/web/
COPY outputs/smart-traffic/web/src ./outputs/smart-traffic/web/src
COPY outputs/smart-traffic/web/public ./outputs/smart-traffic/web/public

EXPOSE 8900 5173 8180 9099 9000

HEALTHCHECK --interval=15s --timeout=5s --start-period=60s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:8900/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "scripts/dev/api-dev.mjs", "--all"]
