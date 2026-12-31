"""Core Django settings for DocuPolish."""

from __future__ import annotations

import os
import sys
from pathlib import Path
from typing import Any

import dj_database_url
import environ
from django.core.exceptions import ImproperlyConfigured
from huey import RedisHuey, SqliteHuey

BASE_DIR = Path(__file__).resolve().parent.parent
REPO_ROOT = BASE_DIR.parent

env = environ.Env(
    DJANGO_DEBUG=(bool, False),
    DJANGO_ALLOWED_HOSTS=(list, ["127.0.0.1", "localhost"]),
    DJANGO_TIME_ZONE=(str, "UTC"),
    MAX_UPLOAD_MB=(int, 10),
    MAX_IMAGES_PER_DOC=(int, 20),
    OCR_PAGE_TIMEOUT_SECONDS=(int, 30),
    OPENROUTER_ENABLED=(bool, False),
    OPENROUTER_BASE_URL=(str, "https://openrouter.ai/api/v1"),
    OPENROUTER_MODEL=(str, ""),
    OPENROUTER_FALLBACK_MODELS=(
        list,
        [
            "google/gemma-4-31b-it:free",
            "z-ai/glm-5.3:free",
            "prime-intellect/intellect-4:free",
            "recursive/flint-v1.1:free",
        ],
    ),
    OPENROUTER_MAX_RETRY_WAIT_SECONDS=(float, 4.0),
    OPENROUTER_NVIDIA_ALTERNATIVES_ENABLED=(bool, False),
    OPENROUTER_DAILY_GLOBAL_LIMIT=(int, 50),
    OPENROUTER_DAILY_USER_LIMIT=(int, 15),
    OLLAMA_ENABLED=(bool, False),
    OLLAMA_BASE_URL=(str, "http://localhost:11434"),
    OLLAMA_MODEL=(str, ""),
    BREVO_SMTP_HOST=(str, "smtp-relay.brevo.com"),
    BREVO_SMTP_PORT=(int, 587),
    BREVO_SMTP_LOGIN=(str, ""),
    BREVO_SMTP_KEY=(str, ""),
    BREVO_API_KEY=(str, ""),
    BREVO_API_BASE_URL=(str, "https://api.brevo.com/v3"),
    BREVO_SENDER_EMAIL=(str, ""),
    BREVO_FROM_EMAIL=(str, ""),
    BREVO_SENDER_NAME=(str, ""),
    EMAIL_HOST_USER=(str, ""),
    EMAIL_HOST_PASSWORD=(str, ""),
    EMAIL_TRANSPORT=(str, "auto"),
    DEFAULT_FROM_EMAIL=(str, ""),
    DEFAULT_FROM_NAME=(str, ""),
    ASYNC_EXECUTION_MODE=(str, ""),
    ASYNC_STALE_JOB_SECONDS=(int, 300),
)

for candidate_env in (BASE_DIR / ".env", REPO_ROOT / ".env"):
    if candidate_env.exists():
        environ.Env.read_env(str(candidate_env))

def _clean_csv_items(values: list[str], *, strip_trailing_slash: bool = False) -> list[str]:
    cleaned: list[str] = []
    for raw in values:
        item = str(raw or "").strip()
        if strip_trailing_slash:
            item = item.rstrip("/")
        if item and item not in cleaned:
            cleaned.append(item)
    return cleaned


SECRET_KEY = env("DJANGO_SECRET_KEY", default="dev-insecure-only-override-in-env")
DEBUG = env("DJANGO_DEBUG")
ALLOWED_HOSTS: list[str] = _clean_csv_items(list(env("DJANGO_ALLOWED_HOSTS")))
RENDER_EXTERNAL_HOSTNAME = env("RENDER_EXTERNAL_HOSTNAME", default="").strip()
for _host in (RENDER_EXTERNAL_HOSTNAME, ".onrender.com", ".vercel.app"):
    if _host and _host not in ALLOWED_HOSTS:
        ALLOWED_HOSTS.append(_host)

TESTING = "pytest" in sys.modules or "test" in sys.argv

if not DEBUG and not TESTING:
    if SECRET_KEY == "dev-insecure-only-override-in-env" or len(SECRET_KEY) < 32:
        raise ImproperlyConfigured(
            "DJANGO_SECRET_KEY must be set to a cryptographically strong secret (32+ chars) when DJANGO_DEBUG=False."
        )
    if not ALLOWED_HOSTS:
        raise ImproperlyConfigured("DJANGO_ALLOWED_HOSTS must contain at least one host in production.")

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
    "corsheaders.middleware.CorsMiddleware",
    "config.middleware.RequestIdMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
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

# Database: SQLite for local dev, PostgreSQL via DATABASE_URL for production
DATABASE_URL = env("DATABASE_URL", default="").strip()
DB_SSL_REQUIRE = env.bool(
    "DB_SSL_REQUIRE",
    default=(
        not DEBUG
        and not TESTING
        and bool(DATABASE_URL)
        and "localhost" not in DATABASE_URL
        and "127.0.0.1" not in DATABASE_URL
        and "sslmode=" not in DATABASE_URL.lower()
    ),
)
if DATABASE_URL:
    DATABASES: dict[str, Any] = {
        "default": dj_database_url.parse(
            DATABASE_URL,
            conn_max_age=env.int("DB_CONN_MAX_AGE", default=600),
            conn_health_checks=True,
            ssl_require=DB_SSL_REQUIRE,
        )
    }
else:
    if not DEBUG and not TESTING and not env.bool("ALLOW_SQLITE_IN_PROD", default=False):
        raise ImproperlyConfigured("DATABASE_URL (PostgreSQL) is required when DJANGO_DEBUG=False.")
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
STORAGES = {
    "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
    "staticfiles": {"BACKEND": "whitenoise.storage.CompressedStaticFilesStorage"},
}

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

def _clean_env_str(value: str) -> str:
    """Strip whitespace and matching surrounding single/double quotes from env values."""
    cleaned = str(value or "").strip()
    if len(cleaned) >= 2 and cleaned[0] == cleaned[-1] and cleaned[0] in {'"', "'"}:
        cleaned = cleaned[1:-1].strip()
    return cleaned


# Storage (private local directory in dev; private Supabase Storage S3 bucket in production)
STORAGE_BACKEND = _clean_env_str(env("STORAGE_BACKEND", default="local")).lower()
STORAGE_ROOT = Path(env("STORAGE_ROOT", default=str(REPO_ROOT / "storage")))
SUPABASE_S3_ENDPOINT = _clean_env_str(env("SUPABASE_S3_ENDPOINT", default="")).rstrip("/")
SUPABASE_S3_REGION = _clean_env_str(env("SUPABASE_S3_REGION", default=""))
SUPABASE_S3_ACCESS_KEY_ID = _clean_env_str(env("SUPABASE_S3_ACCESS_KEY_ID", default=""))
SUPABASE_S3_SECRET_ACCESS_KEY = _clean_env_str(env("SUPABASE_S3_SECRET_ACCESS_KEY", default=""))
SUPABASE_STORAGE_BUCKET = (
    _clean_env_str(env("SUPABASE_STORAGE_BUCKET", default="docrift-private")) or "docrift-private"
)
# Shared normalized aliases used internally by storage adapter
STORAGE_BUCKET_NAME = SUPABASE_STORAGE_BUCKET
STORAGE_ENDPOINT_URL = SUPABASE_S3_ENDPOINT
STORAGE_ACCESS_KEY_ID = SUPABASE_S3_ACCESS_KEY_ID
STORAGE_SECRET_ACCESS_KEY = SUPABASE_S3_SECRET_ACCESS_KEY
STORAGE_REGION = SUPABASE_S3_REGION
STORAGE_KEY_PREFIX = _clean_env_str(env("STORAGE_KEY_PREFIX", default="docrift")).strip("/")
STORAGE_SIGNED_URL_TTL = max(30, env.int("STORAGE_SIGNED_URL_TTL", default=120))
MAX_UPLOAD_BYTES = env("MAX_UPLOAD_MB") * 1024 * 1024
MAX_IMAGES_PER_DOC = env("MAX_IMAGES_PER_DOC")
MAX_IMAGE_BYTES = 5 * 1024 * 1024
MAX_DOCX_UNCOMPRESSED_BYTES = 50 * 1024 * 1024

# External tools
LIBREOFFICE_PATH = env("LIBREOFFICE_PATH", default="")
MERMAID_CLI_PATH = env("MERMAID_CLI_PATH", default="")
TESSERACT_CMD = env("TESSERACT_CMD", default=env("TESSERACT_PATH", default=""))
TESSDATA_DIR = env("TESSDATA_DIR", default="")
OCR_PAGE_TIMEOUT_SECONDS = max(5, int(env("OCR_PAGE_TIMEOUT_SECONDS")))

# AI Provider configuration (Cloud AI requires explicit user consent & free-only allowlist)
OPENROUTER_ENABLED = env("OPENROUTER_ENABLED")
OPENROUTER_API_KEY = _clean_env_str(env("OPENROUTER_API_KEY", default=""))
OPENROUTER_BASE_URL = _clean_env_str(env("OPENROUTER_BASE_URL")).rstrip("/") or "https://openrouter.ai/api/v1"
OPENROUTER_MODEL = _clean_env_str(env("OPENROUTER_MODEL"))
OPENROUTER_FALLBACK_MODELS = _clean_csv_items(list(env("OPENROUTER_FALLBACK_MODELS")))
OPENROUTER_MAX_RETRY_WAIT_SECONDS = max(0.5, float(env("OPENROUTER_MAX_RETRY_WAIT_SECONDS")))
OPENROUTER_NVIDIA_ALTERNATIVES_ENABLED = env("OPENROUTER_NVIDIA_ALTERNATIVES_ENABLED")
OPENROUTER_DAILY_GLOBAL_LIMIT = env("OPENROUTER_DAILY_GLOBAL_LIMIT")
OPENROUTER_DAILY_USER_LIMIT = env("OPENROUTER_DAILY_USER_LIMIT")

OLLAMA_ENABLED = env("OLLAMA_ENABLED")
OLLAMA_BASE_URL = env("OLLAMA_BASE_URL")
OLLAMA_MODEL = env("OLLAMA_MODEL")

# Email Transport: 'auto' (prefers Brevo HTTPS API if BREVO_API_KEY is set, else SMTP), 'brevo_api', or 'smtp'
from email.utils import parseaddr as _parse_email_addr

EMAIL_TRANSPORT = _clean_env_str(env("EMAIL_TRANSPORT")).lower() or "auto"
BREVO_API_KEY = _clean_env_str(env("BREVO_API_KEY"))
BREVO_API_BASE_URL = _clean_env_str(env("BREVO_API_BASE_URL")).rstrip("/") or "https://api.brevo.com/v3"
BREVO_SMTP_HOST = _clean_env_str(env("BREVO_SMTP_HOST"))
BREVO_SMTP_PORT = env("BREVO_SMTP_PORT")
_raw_email_host_user = _clean_env_str(env("EMAIL_HOST_USER"))
_raw_email_host_password = _clean_env_str(env("EMAIL_HOST_PASSWORD"))
BREVO_SMTP_LOGIN = _clean_env_str(env("BREVO_SMTP_LOGIN")) or _raw_email_host_user
BREVO_SMTP_KEY = _clean_env_str(env("BREVO_SMTP_KEY")) or _raw_email_host_password
_raw_brevo_sender_name = _clean_env_str(env("BREVO_SENDER_NAME"))
_raw_default_from_name = _clean_env_str(env("DEFAULT_FROM_NAME"))
_host_user_sender = (
    _raw_email_host_user
    if ("@" in _raw_email_host_user and not _raw_email_host_user.lower().endswith("@smtp-brevo.com"))
    else ""
)
_raw_from_candidate = (
    _clean_env_str(env("DEFAULT_FROM_EMAIL"))
    or _clean_env_str(env("BREVO_SENDER_EMAIL"))
    or _clean_env_str(env("BREVO_FROM_EMAIL"))
    or _host_user_sender
)
_parsed_from_name, _parsed_from_addr = _parse_email_addr(_raw_from_candidate)
_raw_from_email = (_parsed_from_addr or _raw_from_candidate).strip()
DEFAULT_FROM_NAME = _raw_default_from_name or _raw_brevo_sender_name or _parsed_from_name.strip() or "Docrift"
BREVO_SENDER_NAME = _raw_brevo_sender_name or DEFAULT_FROM_NAME
BREVO_SENDER_EMAIL = _clean_env_str(env("BREVO_SENDER_EMAIL"))
BREVO_FROM_EMAIL = _clean_env_str(env("BREVO_FROM_EMAIL"))
DEFAULT_FROM_EMAIL = (
    f"{DEFAULT_FROM_NAME} <{_raw_from_email}>" if _raw_from_email and "<" not in _raw_from_email else _raw_from_email
)
RAW_FROM_EMAIL = _raw_from_email
EMAIL_BACKEND = env(
    "EMAIL_BACKEND",
    default=(
        "django.core.mail.backends.smtp.EmailBackend"
        if BREVO_SMTP_LOGIN and BREVO_SMTP_KEY
        else "django.core.mail.backends.console.EmailBackend"
    ),
)
EMAIL_HOST = BREVO_SMTP_HOST
EMAIL_PORT = BREVO_SMTP_PORT
EMAIL_HOST_USER = BREVO_SMTP_LOGIN
EMAIL_HOST_PASSWORD = BREVO_SMTP_KEY
EMAIL_USE_TLS = True
EMAIL_USE_SSL = False
EMAIL_TIMEOUT = 15

# CORS & CSRF
CORS_ALLOWED_ORIGINS = _clean_csv_items(
    env.list(
        "CORS_ALLOWED_ORIGINS",
        default=["http://localhost:5173", "http://127.0.0.1:5173"],
    ),
    strip_trailing_slash=True,
)
CORS_ALLOWED_ORIGIN_REGEXES = _clean_csv_items(
    env.list(
        "CORS_ALLOWED_ORIGIN_REGEXES",
        default=[r"^https://docrift-frontend(?:-[a-z0-9-]+)?\.vercel\.app$"],
    )
)
from corsheaders.defaults import default_headers, default_methods

CORS_ALLOW_ALL_ORIGINS = env.bool("CORS_ALLOW_ALL_ORIGINS", default=False)
CORS_ALLOW_CREDENTIALS = True
CORS_ALLOW_METHODS = list(default_methods)
CORS_ALLOW_HEADERS = [*list(default_headers), "x-csrftoken", "x-request-id"]
CORS_EXPOSE_HEADERS = ["X-CSRFToken", "Content-Disposition", "X-Request-Id"]
CSRF_TRUSTED_ORIGINS = _clean_csv_items(
    env.list(
        "CSRF_TRUSTED_ORIGINS",
        default=["http://localhost:5173", "http://127.0.0.1:5173"],
    ),
    strip_trailing_slash=True,
)
if not DEBUG and not TESTING:
    for _trusted_origin in ("https://*.vercel.app", "https://*.onrender.com"):
        if _trusted_origin not in CSRF_TRUSTED_ORIGINS:
            CSRF_TRUSTED_ORIGINS.append(_trusted_origin)

# Cookie & Header Security
CROSS_SITE_COOKIES = env.bool("CROSS_SITE_COOKIES", default=(not DEBUG and not TESTING))
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SECURE = not DEBUG and not TESTING
CSRF_COOKIE_SECURE = not DEBUG and not TESTING
SESSION_COOKIE_SAMESITE = "None" if (CROSS_SITE_COOKIES and SESSION_COOKIE_SECURE) else "Lax"
CSRF_COOKIE_SAMESITE = "None" if (CROSS_SITE_COOKIES and CSRF_COOKIE_SECURE) else "Lax"
SESSION_COOKIE_DOMAIN = env("SESSION_COOKIE_DOMAIN", default="").strip() or None
CSRF_COOKIE_DOMAIN = env("CSRF_COOKIE_DOMAIN", default="").strip() or None
SECURE_CONTENT_TYPE_NOSNIFF = True
X_FRAME_OPTIONS = "DENY"
SECURE_REFERRER_POLICY = "strict-origin-when-cross-origin"
if not DEBUG and not TESTING:
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
    USE_X_FORWARDED_HOST = True
    SECURE_SSL_REDIRECT = env.bool("SECURE_SSL_REDIRECT", default=True)
    SECURE_REDIRECT_EXEMPT = [r"^api/health/$"]
    SECURE_HSTS_SECONDS = env.int("SECURE_HSTS_SECONDS", default=31536000)
    SECURE_HSTS_INCLUDE_SUBDOMAINS = True
    SECURE_HSTS_PRELOAD = True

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
        "auth_otp_send": "20/hour",
        "auth_otp_verify": "30/hour",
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
        "auth_otp_send": "1000/min",
        "auth_otp_verify": "1000/min",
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

# Huey / Async Execution: 'huey' (RedisHuey + worker in paid mode, immediate SqliteHuey in tests) or 'in_process' ($0 free tier)
REDIS_URL = env("REDIS_URL", default="").strip()
_configured_async_mode = env("ASYNC_EXECUTION_MODE").strip().lower()
if _configured_async_mode:
    ASYNC_EXECUTION_MODE = _configured_async_mode
elif REDIS_URL and not TESTING:
    ASYNC_EXECUTION_MODE = "huey"
elif not DEBUG and not TESTING:
    ASYNC_EXECUTION_MODE = "in_process"
else:
    ASYNC_EXECUTION_MODE = "huey"
ASYNC_STALE_JOB_SECONDS = max(30, int(env("ASYNC_STALE_JOB_SECONDS")))

if ASYNC_EXECUTION_MODE == "huey" and REDIS_URL and not TESTING:
    HUEY: Any = RedisHuey(
        "docupolish",
        url=REDIS_URL,
        results=True,
        blocking=True,
    )
else:
    HUEY = SqliteHuey(
        name="docupolish",
        filename=env("HUEY_QUEUE_PATH", default=str(BASE_DIR / "huey_queue.sqlite3")),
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
