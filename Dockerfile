FROM node:26-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig*.json ./
COPY apps ./apps
COPY packages ./packages
COPY infrastructure ./infrastructure
COPY tools ./tools
ADD --chmod=0644 https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem /app/certificates/rds.pem
RUN npm ci --ignore-scripts --no-audit --no-fund
RUN npm run build

FROM build AS maintenance
ENV NODE_ENV=production
RUN mkdir -p /app/.data/files && chown -R node:node /app/.data
USER node
CMD ["node","--import","tsx","tools/cloud-restore.ts"]

FROM node:26-bookworm-slim AS runtime
ENV NODE_ENV=production PORT=3001
WORKDIR /app
COPY --from=build --chown=node:node /app /app
RUN npm prune --omit=dev --ignore-scripts --no-audit --no-fund
RUN mkdir -p /app/.data/files && chown -R node:node /app/.data
USER node
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD node -e "fetch('http://127.0.0.1:3001/api/v1/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node","apps/api/dist/main.js"]
