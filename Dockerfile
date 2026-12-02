# syntax=docker/dockerfile:1

# ---- Build: Shared-Paket, Server-Bundle und Web-App bauen ----
FROM node:22-bookworm-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/app/package.json apps/app/
RUN npm ci
COPY tsconfig.base.json ./
COPY packages packages
COPY apps apps
# Expo soll beim Bauen keine Online-Dienste abfragen.
ENV EXPO_OFFLINE=1 CI=1
RUN npm run build
# Laufzeit-Abhängigkeiten, die nicht ins Bundle gehören (native Module, pg),
# mit exakt den Versionen aus dem Lockfile.
RUN node -e '\
  const v = (p) => require(`/src/node_modules/${p}/package.json`).version; \
  const pkg = { name: "aislo-runtime", private: true, type: "module", \
    dependencies: { "@node-rs/argon2": v("@node-rs/argon2"), pg: v("pg"), sharp: v("sharp") } }; \
  require("fs").writeFileSync("/src/runtime-package.json", JSON.stringify(pkg, null, 2));'

# ---- Runtime: nur Bundle, Migrationen, Web-Build und zwei Pakete ----
FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production
# Texterkennung für Fotos (lokal, ohne Cloud)
RUN apt-get update \
 && apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-deu \
 && rm -rf /var/lib/apt/lists/* \
 && mkdir -p /data/uploads && chown node:node /data/uploads
WORKDIR /app
COPY --from=build /src/runtime-package.json ./package.json
RUN npm install --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --from=build /src/apps/server/dist ./dist
COPY --from=build /src/apps/server/drizzle ./drizzle
COPY --from=build /src/apps/app/dist ./web
ENV PORT=3000 \
    WEB_DIST=/app/web \
    MIGRATIONS_DIR=/app/drizzle \
    UPLOAD_DIR=/data/uploads
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--enable-source-maps", "dist/index.js"]
