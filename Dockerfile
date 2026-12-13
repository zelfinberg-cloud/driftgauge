# DriftGauge CLI image: runs the probe suite from any CI or cron host.
# docker build -t driftgauge . && docker run --rm driftgauge run --provider simulated --model sim/atlas-large
FROM node:24-alpine AS build
WORKDIR /src
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json .npmrc ./
COPY packages/core/package.json packages/core/
COPY packages/cli/package.json packages/cli/
RUN pnpm install --frozen-lockfile --filter @driftgauge/cli... --ignore-scripts
COPY packages/core packages/core
COPY packages/cli packages/cli
RUN pnpm --filter @driftgauge/core build && pnpm --filter @driftgauge/cli build \
 && pnpm --filter @driftgauge/cli deploy --legacy --prod /out

FROM node:24-alpine
LABEL org.opencontainers.image.source="https://github.com/zelfinberg-cloud/driftgauge" \
      org.opencontainers.image.description="DriftGauge: LLM reliability & silent-degradation probes" \
      org.opencontainers.image.licenses="Apache-2.0"
ENV NODE_ENV=production
WORKDIR /work
COPY --from=build /out /opt/driftgauge
RUN chown node:node /work
USER node
ENTRYPOINT ["node", "/opt/driftgauge/dist/index.js"]
CMD ["--help"]
