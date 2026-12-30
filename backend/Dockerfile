# syntax=docker/dockerfile:1
FROM python:3.13-slim-bookworm

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    DEBIAN_FRONTEND=noninteractive \
    DJANGO_SETTINGS_MODULE=config.settings \
    TESSERACT_CMD=/usr/bin/tesseract \
    TESSDATA_DIR=/usr/share/tesseract-ocr/5/tessdata \
    TESSDATA_PREFIX=/usr/share/tesseract-ocr/5/tessdata \
    LIBREOFFICE_PATH=/usr/bin/soffice \
    HOME=/tmp

# Install OS packages: Tesseract (eng, hin, osd), LibreOffice Writer/Core, and English+Devanagari fonts
RUN apt-get update && apt-get install -y --no-install-recommends \
        ca-certificates \
        curl \
        tesseract-ocr \
        tesseract-ocr-eng \
        tesseract-ocr-hin \
        tesseract-ocr-osd \
        libreoffice-writer \
        libreoffice-core \
        libreoffice-common \
        fonts-dejavu-core \
        fonts-liberation \
        fonts-noto-core \
        fonts-lohit-deva \
        libjpeg62-turbo \
        libpng16-16 \
        libpq5 \
        zlib1g \
    && rm -rf /var/lib/apt/lists/* \
    && tesseract --version \
    && tesseract --list-langs \
    && soffice --version

WORKDIR /app/backend

COPY requirements.txt /app/backend/requirements.txt
RUN pip install --upgrade pip && pip install -r /app/backend/requirements.txt

COPY . /app/backend/

# Ensure runtime temp and fallback local dirs exist with safe ownership
RUN groupadd --system docrift && useradd --system --gid docrift --home /tmp docrift \
    && mkdir -p /app/storage/originals /app/storage/processed /app/storage/assets /app/storage/exports /app/storage/temp /app/backend/staticfiles \
    && DJANGO_SECRET_KEY=build-only-placeholder-secret-key-at-least-32-chars \
       DJANGO_DEBUG=true \
       ALLOW_SQLITE_IN_PROD=true \
       python manage.py collectstatic --noinput \
    && chown -R docrift:docrift /app

USER docrift

EXPOSE 10000

HEALTHCHECK --interval=30s --timeout=10s --start-period=30s --retries=3 \
    CMD curl -fsS http://127.0.0.1:${PORT:-10000}/api/health/?strict=1 || exit 1

CMD ["sh", "-c", "set -e; if [ \"${RUN_MIGRATIONS_ON_START:-false}\" = \"true\" ]; then python manage.py startup_prepare; fi; exec gunicorn config.wsgi:application --bind 0.0.0.0:${PORT:-10000} --workers ${WEB_CONCURRENCY:-1} --threads ${GUNICORN_THREADS:-2} --timeout 120 --access-logfile - --error-logfile -"]
