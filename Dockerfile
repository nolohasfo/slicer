FROM node:22-bookworm-slim

# Install PrusaSlicer CLI headless + minimal OpenGL/GTK libs required by binary
RUN apt-get update && apt-get install -y --no-install-recommends \
    prusa-slicer \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package*.json ./
RUN npm install --no-audit --no-fund

COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV PORT=3001
ENV CORS_ORIGINS=https://sibi.uno,https://www.sibi.uno,https://slicer.sibi.uno

EXPOSE 3001
CMD ["node", "server/index.js"]
