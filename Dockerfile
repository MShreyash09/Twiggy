FROM node:26-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY tsconfig.json index.html ./
COPY src ./src
COPY web ./web
RUN npm run build && ./node_modules/.bin/tsc --noEmit false --rewriteRelativeImportExtensions --outDir build && npm prune --omit=dev

FROM node:26-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 DB_PATH=/app/data/twiggy.sqlite
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/build/src ./build/src
COPY package.json ./
COPY ["twiggy_genie_v1 dataset/restaurants.json", "twiggy_genie_v1 dataset/dishes.json", "./twiggy_genie_v1 dataset/"]
RUN mkdir /app/data && chown node:node /app/data
USER node
EXPOSE 3000
CMD ["node", "build/src/main.js"]
