FROM node:24-alpine

WORKDIR /app

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8793 \
    ACTIONSDIET_DB_PATH=/app/data/actionsdiet.sqlite \
    ACTIONSDIET_EXPORT_DIR=/app/exports

COPY package.json LICENSE ./
COPY src ./src
COPY samples ./samples

RUN mkdir -p /app/data /app/exports \
    && chown -R node:node /app

USER node

EXPOSE 8793

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 8793) + '/api/health').then(async (r) => { if (!r.ok) process.exit(1); const body = await r.json(); process.exit(body && body.ok === true ? 0 : 1); }).catch(() => process.exit(1))"

CMD ["node", "src/server/index.mjs"]
