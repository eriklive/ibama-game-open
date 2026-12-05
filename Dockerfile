# Servidor do Jogo do Ibama (modo online; ver docs/multiplayer.md, "Publicar online").
# Monta o build do jogo e o servidor num estágio e roda só o resultado (sem node_modules).
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm run server:build

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=8080
COPY --from=build /app/dist/ibama-game/browser ./dist/ibama-game/browser
COPY --from=build /app/dist/server/main.cjs ./dist/server/main.cjs
USER node
EXPOSE 8080
CMD ["node", "dist/server/main.cjs"]
