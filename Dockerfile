FROM node:22-slim AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM python:3.13-slim
WORKDIR /srv
COPY backend/pyproject.toml ./
COPY backend/app ./app
RUN pip install --no-cache-dir ".[llm]"
COPY --from=web /web/dist ./web
ENV LCI_STATIC_DIR=/srv/web LCI_DATABASE_URL=sqlite:////srv/data/lci.db PORT=8000
RUN useradd --create-home app && mkdir data && chown app data
USER app
EXPOSE 8000
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT}"]
