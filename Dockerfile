FROM node:24-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package*.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY tsconfig.json next.config.mjs postcss.config.mjs proxy.ts instrumentation.ts ./
COPY mcp/protocol.ts mcp/server.ts ./mcp/
COPY public ./public
COPY app ./app
COPY src ./src
RUN --mount=type=cache,target=/app/.next/cache \
    SOLOMON_STANDALONE=1 npm run build
COPY db ./db
COPY scripts ./scripts
RUN node scripts/standalone.mjs

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build --chown=node:node /app/node_modules/zxing-wasm/dist/reader/zxing_reader.wasm ./node_modules/zxing-wasm/dist/reader/
USER node
EXPOSE 3000
CMD ["node","server.js"]
