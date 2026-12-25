# mirador: the server (FastAPI over one SQLite file), with git for the nightly backup and tzdata for its timetable.
FROM python:3.12-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends git ca-certificates tzdata \
 && rm -rf /var/lib/apt/lists/*

# uv (MIT or Apache-2.0), the official image, installs exactly what uv.lock pins.
COPY --from=ghcr.io/astral-sh/uv:0.11 /uv /usr/local/bin/uv

# pmtiles (BSD-3-Clause), the official image, cuts map areas out of the public world files.
COPY --from=protomaps/go-pmtiles:v1.31.2 /go-pmtiles /usr/local/bin/pmtiles

ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 UV_PROJECT_ENVIRONMENT=/app/.venv UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy PATH=/app/.venv/bin:$PATH HOME=/tmp MIRADOR_ROOT=/srv/mirador
WORKDIR /app

# The packages first, so that a change to the code doesn't fetch them again.
COPY pyproject.toml uv.lock /app/
RUN uv sync --frozen --no-dev --no-install-project
COPY src/ /app/src/
RUN uv sync --frozen --no-dev --no-editable
# The app, built by `mirador deploy` before it ships.
COPY web/dist/ /app/web/dist/

# The user the container runs as: the owner of the data directories on the host.
ARG APP_UID=1000
ARG APP_GID=1000
USER ${APP_UID}:${APP_GID}
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=4)"]
CMD ["python", "-m", "mirador.api", "--host", "0.0.0.0", "--port", "8000"]
