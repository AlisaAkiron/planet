FROM node:26-slim

ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3001

WORKDIR /app

RUN corepack enable

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/markdown/package.json ./packages/markdown/
COPY apps/renderer/package.json ./apps/renderer/

RUN pnpm install --frozen-lockfile --filter @planet/renderer...

COPY packages/markdown ./packages/markdown
COPY apps/renderer ./apps/renderer

EXPOSE 3001

CMD ["node", "apps/renderer/src/index.ts"]
