FROM node:24-slim

WORKDIR /app
COPY package.json ./
COPY server.mjs ./
COPY lib ./lib
COPY public ./public

ENV NODE_ENV=production
ENV HOST=0.0.0.0

EXPOSE 3737
CMD ["node", "server.mjs"]
