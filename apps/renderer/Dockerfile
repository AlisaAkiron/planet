FROM node:26-slim

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3001

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN npm install -g "$(node -p "require('./package.json').packageManager")"
COPY packages/markdown/package.json ./packages/markdown/
COPY apps/renderer/package.json ./apps/renderer/

RUN pnpm install --frozen-lockfile --filter @planet/renderer...

COPY packages/markdown ./packages/markdown
COPY apps/renderer ./apps/renderer

USER node
EXPOSE 3001

CMD ["node", "apps/renderer/src/index.ts"]
