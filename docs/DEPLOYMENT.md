# DocuPolish — Production Deployment Guide

## 1. Environment Configuration
Set the following required variables in production (never commit `.env`):
- `DJANGO_SECRET_KEY`: 64+ char cryptographically random string
- `DJANGO_DEBUG=false`
- `DJANGO_ALLOWED_HOSTS=your-domain.com`
- `DATABASE_URL=postgresql://user:password@host:5432/docupolish`
- `STORAGE_ROOT=/var/lib/docupolish/storage` (private volume outside web root)
- `CORS_ALLOWED_ORIGINS=https://your-domain.com`
- `CSRF_TRUSTED_ORIGINS=https://your-domain.com`
- `LIBREOFFICE_PATH=/usr/bin/soffice`
- `OPENROUTER_ENABLED=false` (unless explicitly enabled with an approved `:free` model and user consent)

## 2. Database & Migrations
```bash
python manage.py migrate
python manage.py seed_docupolish
python manage.py collectstatic --noinput
```

## 3. Processes
1. **Web API (`gunicorn`):**
   ```bash
   gunicorn config.wsgi:application --bind 0.0.0.0:8000 --workers 4 --timeout 120
   ```
2. **Background Worker (`Huey`):**
   ```bash
   python manage.py run_huey --workers 2
   ```
3. **Frontend Static Bundle (`frontend/dist/`):**
   Serve `frontend/dist/` via Nginx/Caddy, proxying `/api/` and `/admin/` to Gunicorn.

## 4. Security Checklist
- Enforce HTTPS at reverse proxy (`X-Forwarded-Proto: https`) so `SESSION_COOKIE_SECURE` and `CSRF_COOKIE_SECURE` remain enabled.
- Configure CSP headers (`default-src 'self'; object-src 'none'; frame-ancestors 'none';`).
- Schedule daily backups via `database/scripts/backup_db.ps1` (or `pg_dump` cron).
