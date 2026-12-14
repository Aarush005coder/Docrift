"""Core Django settings for DocuPolish."""

from __future__ import annotations

import os
import sys
from pathlib import Path
from typing import Any

import dj_database_url
import environ
from huey import SqliteHuey

BASE_DIR = Path(__file__).resolve().parent.parent
REPO_ROOT = BASE_DIR.parent

env = environ.Env(
    DJANGO_DEBUG=(bool, False),
    DJANGO_ALLOWED_HOSTS=(list, ["127.0.0.1", "localhost"]),
    DJANGO_TIME_ZONE=(str, "UTC"),
    MAX_UPLOAD_MB=(int, 10),
    MAX_IMAGES_PER_DOC=(int, 20),
    OPENROUTER_ENABLED=(bool, False),
    OPENROUTER_BASE_URL=(str, "https://openrouter.ai/api/v1"),
    OPENROUTER_MODEL=(str, ""),
    OPENROUTER_DAILY_GLOBAL_LIMIT=(int, 50),
    OPENROUTER_DAILY_USER_LIMIT=(int, 15),
    OLLAMA_ENABLED=(bool, False),
    OLLAMA_BASE_URL=(str, "http://localhost:11434"),
    OLLAMA_MODEL=(str, ""),
)

env_file = REPO_ROOT / ".env"
if env_file.exists():
    environ.Env.read_env(str(env_file))

SECRET_KEY = env("DJANGO_SECRET_KEY", default="dev-insecure-only-override-in-env")
DEBUG = env("DJANGO_DEBUG")
ALLOWED_HOSTS: list[str] = env("DJANGO_ALLOWED_HOSTS")

TESTING = "pytest" in sys.modules or "test" in sys.argv

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    # Third-party
    "corsheaders",
    "rest_framework",
    "drf_spectacular",
    "huey.contrib.djhuey",
    # DocuPolish apps
    "apps.accounts",
    "apps.documents",
    "apps.processing",
    "apps.ai",
    "apps.visuals",
    "apps.editor",
    "apps.exports",
]

MIDDLEWARE = [
    "config.middleware.RequestIdMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"

# Database: SQLite for dev, PostgreSQL via DATABASE_URL for production
DATABASE_URL = env("DATABASE_URL", default="")
if DATABASE_URL:
    DATABASES: dict[str, Any] = {"default": dj_database_url.parse(DATABASE_URL, conn_max_age=600)}
else:
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.sqlite3",
            "NAME": str(BASE_DIR / "db.sqlite3"),
            "OPTIONS": {
                "timeout": 20,
            },
        }
    }

AUTH_USER_MODEL = "accounts.User"

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {
        "NAME": "django.contrib.auth.password_validation.MinimumLengthValidator",
        "OPTIONS": {"min_length": 10},
    },
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

LANGUAGE_CODE = "en-us"
TIME_ZONE = env("DJANGO_TIME_ZONE")
USE_I18N = True
USE_TZ = True

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# Storage (private outside static/web root)
STORAGE_ROOT = Path(env("STORAGE_ROOT", default=str(REPO_ROOT / "storage")))
MAX_UPLOAD_BYTES = env("MAX_UPLOAD_MB") * 1024 * 1024
MAX_IMAGES_PER_DOC = env("MAX_IMAGES_PER_DOC")
MAX_IMAGE_BYTES = 5 * 1024 * 1024
MAX_DOCX_UNCOMPRESSED_BYTES = 50 * 1024 * 1024

# External tools
LIBREOFFICE_PATH = env("LIBREOFFICE_PATH", default="")
MERMAID_CLI_PATH = env("MERMAID_CLI_PATH", default="")

# AI Provider configuration (Cloud AI off by default)
OPENROUTER_ENABLED = env("OPENROUTER_ENABLED")
OPENROUTER_API_KEY = env("OPENROUTER_API_KEY", default="")
OPENROUTER_BASE_URL = env("OPENROUTER_BASE_URL")
OPENROUTER_MODEL = env("OPENROUTER_MODEL")
OPENROUTER_DAILY_GLOBAL_LIMIT = env("OPENROUTER_DAILY_GLOBAL_LIMIT")
OPENROUTER_DAILY_USER_LIMIT = env("OPENROUTER_DAILY_USER_LIMIT")

OLLAMA_ENABLED = env("OLLAMA_ENABLED")
OLLAMA_BASE_URL = env("OLLAMA_BASE_URL")
OLLAMA_MODEL = env("OLLAMA_MODEL")

# Email
EMAIL_BACKEND = env("EMAIL_BACKEND", default="django.core.mail.backends.console.EmailBackend")
DEFAULT_FROM_EMAIL = "DocuPolish <no-reply@docupolish.local>"

# CORS & CSRF
CORS_ALLOWED_ORIGINS = env.list(
    "CORS_ALLOWED_ORIGINS",
    default=["http://localhost:5173", "http://127.0.0.1:5173"],
)
CORS_ALLOW_CREDENTIALS = True
CSRF_TRUSTED_ORIGINS = env.list(
    "CSRF_TRUSTED_ORIGINS",
    default=["http://localhost:5173", "http://127.0.0.1:5173"],
)

# Cookie & Header Security
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = "Lax"
CSRF_COOKIE_SAMESITE = "Lax"
SESSION_COOKIE_SECURE = not DEBUG and not TESTING
CSRF_COOKIE_SECURE = not DEBUG and not TESTING
SECURE_CONTENT_TYPE_NOSNIFF = True
X_FRAME_OPTIONS = "DENY"

# DRF
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "rest_framework.authentication.SessionAuthentication",
    ],
    "DEFAULT_PERMISSION_CLASSES": [
        "rest_framework.permissions.IsAuthenticated",
    ],
    "DEFAULT_PAGINATION_CLASS": "rest_framework.pagination.PageNumberPagination",
    "PAGE_SIZE": 20,
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
    "EXCEPTION_HANDLER": "config.exceptions.docupolish_exception_handler",
    "DEFAULT_THROTTLE_CLASSES": [
        "rest_framework.throttling.ScopedRateThrottle",
    ],
    "DEFAULT_THROTTLE_RATES": {
        "auth_login": "10/min",
        "auth_register": "10/hour",
        "auth_reset": "5/hour",
        "upload": "30/hour",
        "analyze": "20/hour",
        "export": "30/hour",
    },
}

if TESTING:
    REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"] = {
        "auth_login": "1000/min",
        "auth_register": "1000/hour",
        "auth_reset": "1000/hour",
        "upload": "1000/hour",
        "analyze": "1000/hour",
        "export": "1000/hour",
    }

SPECTACULAR_SETTINGS = {
    "TITLE": "DocuPolish API",
    "DESCRIPTION": "AI-powered privacy-first document transformation API.",
    "VERSION": "1.0.0",
    "SERVE_INCLUDE_SCHEMA": False,
}

# Huey SQLite queue (Windows compatible, no Redis required)
HUEY = SqliteHuey(
    name="docupolish",
    filename=str(BASE_DIR / "huey_queue.sqlite3"),
    immediate=TESTING,
)

# Structured logging (never logs document content or secrets)
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "filters": {
        "request_id": {
            "()": "config.middleware.RequestIdLogFilter",
        },
    },
    "formatters": {
        "structured": {
            "format": "%(asctime)s %(levelname)s [%(request_id)s] %(name)s: %(message)s",
        },
    },
    "handlers": {
        "console": {
            "class": "logging.StreamHandler",
            "filters": ["request_id"],
            "formatter": "structured",
        },
    },
    "root": {
        "handlers": ["console"],
        "level": os.environ.get("DJANGO_LOG_LEVEL", "INFO"),
    },
}
