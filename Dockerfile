FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-bookworm-slim
ENV NODE_ENV=production PORT=3001 CACHE_DIR=/app/.cache
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev && mkdir .cache && chown node:node .cache
COPY --from=build /app/dist ./dist
COPY server ./server
COPY src/types.ts ./src/types.ts
USER node
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:3001/api/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"
CMD ["npm", "start"]
