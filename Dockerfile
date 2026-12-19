FROM livekit/livekit-server:v1.14.1 AS livekit
FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY vendor/ vendor/
COPY frontend/package.json frontend/
COPY server/package.json server/
RUN --mount=type=cache,target=/app/.npm-cache npm ci --no-fund --no-audit

FROM deps AS build
COPY frontend/ frontend/
COPY server/ server/
RUN npm test && npm run build

FROM node:24-alpine AS runtime-deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY vendor/ vendor/
COPY server/package.json server/
COPY frontend/package.json frontend/
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev --workspace=server --no-audit --no-fund

FROM node:24-alpine
ENV NODE_ENV=production PORT=8080 DATA_DIR=/data LIVEKIT_BUNDLED=true
WORKDIR /app
COPY --from=livekit /livekit-server /usr/local/bin/livekit-server
COPY --from=runtime-deps /app/node_modules ./node_modules
COPY --from=build /app/frontend/dist ./frontend/dist
COPY server/index.mjs server/server.mjs server/db.mjs server/rooms.mjs server/meeting.mjs server/calendar.mjs server/push.mjs server/local-rtc.mjs ./server/
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 8080 7880 7881 7882/udp
HEALTHCHECK --interval=30s --timeout=6s --start-period=10s --retries=3 CMD node -e "Promise.all(['http://127.0.0.1:'+process.env.PORT+'/healthz',...(process.env.LIVEKIT_BUNDLED==='true'?['http://127.0.0.1:7880/']:[])].map(async url=>{if(!(await fetch(url)).ok)process.exit(1)})).catch(()=>process.exit(1))"
CMD ["node","server/index.mjs"]

