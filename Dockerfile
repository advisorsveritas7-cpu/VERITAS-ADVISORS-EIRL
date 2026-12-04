FROM node:20-bookworm-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY package.json ./
RUN npm install --omit=dev && apt-get purge -y python3 make g++ && apt-get autoremove -y
COPY server.js reportes.js ./
COPY public ./public
ENV PORT=8507 DATA_DIR=/app/data TZ=America/Lima
EXPOSE 8507
CMD ["node", "server.js"]
