FROM node:22-alpine AS ui
WORKDIR /build
COPY frontend/package.json ./
RUN npm install --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

FROM python:3.12-slim
WORKDIR /app

RUN apt-get update && \
    apt-get install -y --no-install-recommends openssh-client && \
    rm -rf /var/lib/apt/lists/*

COPY backend/requirements.txt /app/backend/requirements.txt
RUN pip install --no-cache-dir -r /app/backend/requirements.txt

COPY backend/app /app/backend/app
COPY --from=ui /build/dist /app/frontend/dist
COPY start.sh /app/start.sh

ENV SAATHI_DB_PATH=/data/saathi-demo.db

WORKDIR /app/backend
EXPOSE 8000

CMD ["sh", "/app/start.sh"]
