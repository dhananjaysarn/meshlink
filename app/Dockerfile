FROM node:22-alpine
WORKDIR /app
COPY src ./src
COPY package.json ./
EXPOSE 8787
USER node
CMD ["node", "src/relay.js", "8787"]
