FROM node:22-slim
ENV NODE_ENV=production PORT=3000 LAN_DISCOVERY=0
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY . .
USER node
EXPOSE 3000
CMD ["node", "server/index.js"]
