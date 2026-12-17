# syntax=docker/dockerfile:1.7
# Node base patch is explicit; refresh on security updates and record the new digest.
FROM node:24.24.0-bookworm-slim AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build

FROM node:24.24.0-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000 \
    LOG_LEVEL=info

ARG IMAGE_VERSION=1.0.0
ARG VCS_REF=unknown
LABEL org.opencontainers.image.title="CatalystLab DevOps Assessment Service" \
      org.opencontainers.image.description="Small observable HTTP service for the DevOps engineer assessment" \
      org.opencontainers.image.source="https://github.com/myself-aas/CatalystLab" \
      org.opencontainers.image.revision=${VCS_REF} \
      org.opencontainers.image.version=${IMAGE_VERSION}

COPY --chown=node:node package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
# Refresh Debian security revisions during the build; the base tag alone can lag the Debian security archive.
# hadolint ignore=DL3005
RUN apt-get update && apt-get upgrade -y --no-install-recommends && rm -rf /var/lib/apt/lists/*
# npm is only needed to install dependencies; it is not part of the app runtime.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
COPY --from=build --chown=node:node /app/dist ./dist
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]
