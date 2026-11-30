FROM livekit/livekit-server@sha256:25cd902de7cacbd5f1f779f6a6ac1eae20ba8f56b0935934ce6b0ab80d1e3d20 AS media
FROM node@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --omit=dev --no-audit --no-fund && npm cache clean --force
FROM node@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb
WORKDIR /app
COPY --from=media /livekit-server /livekit-server
COPY --from=dependencies /app/node_modules ./node_modules
COPY server.mjs capacity-policy.mjs ./
COPY guest-assets/ ./guest/
USER 10001:10001
EXPOSE 8443 7881 7882/udp
CMD ["node","server.mjs"]
