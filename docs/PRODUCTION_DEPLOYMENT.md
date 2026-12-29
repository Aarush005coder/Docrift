# Docrift Production Deployment Runbook

Architecture:
- **Frontend**: Vercel (`frontend/`, React + TypeScript + Vite)
- **Backend API**: Render Docker Web Service (`backend/Dockerfile`, Gunicorn WSGI)
- **Background Worker**: Render Docker Background Worker (`python manage.py run_huey --workers 2 --worker-type thread`)
- **Database**: Render PostgreSQL (`DATABASE_URL`)
- **Queue**: Render Key Value / Valkey (`REDIS_URL`, `noeviction` eviction policy)
- **Private File Storage**: Cloudflare R2 (`STORAGE_BACKEND=r2`)
- **Email OTP**: Brevo SMTP (`smtp-relay.brevo.com:587` STARTTLS)
- **AI**: OpenRouter verified free-only models (`google/gemma-4-26b-a4b-it:free`) + rule-based `Basic checks (no AI)` fallback

---

## Step-by-Step Deployment Checklist

### 1. Git Repository Preparation
1. Verify `.env`, `backend/.env`, `backend/db.sqlite3`, and `storage/` contents are excluded via `.gitignore` and `backend/.dockerignore`.
2. Remove temporary local screenshot PNGs from `frontend/` (`dashboard_1366_light.png`, `editor_*.png`) if not needed.
3. Run pre-commit verification locally:
   ```powershell
   cd C:\Docrift\backend; .\.venv\Scripts\python.exe manage.py check; .\.venv\Scripts\python.exe -m pytest -q
   cd C:\Docrift\frontend; npm run lint; npm run typecheck; npm run build; npx vitest run --fileParallelism=false --testTimeout=15000
   ```
4. Commit and push to GitHub (`main`).

### 2. Private Cloudflare R2 Bucket Creation
1. Open **Cloudflare Dashboard → R2 Object Storage → Create bucket**:
   - Bucket name: `docrift-private`
   - Leave **Public Access disabled** (private bucket only).
2. Create an **R2 API Token** (`Object Read & Write` scoped only to `docrift-private`):
   - Note `Access Key ID`, `Secret Access Key`, and S3 Endpoint `https://<account-id>.r2.cloudflarestorage.com`.
3. (Optional, if using `?redirect=1` signed export downloads) Set R2 **CORS Policy** on `docrift-private` allowing `GET` from your Vercel origin (`https://your-app.vercel.app`) with `AllowedHeaders: ["*"]` and `ExposeHeaders: ["Content-Disposition"]`.
4. Never put `R2_ACCESS_KEY_ID` or `R2_SECRET_ACCESS_KEY` into Vercel `VITE_*` variables.

### 3. Render Infrastructure (Blueprint `render.yaml` or Manual)
1. Push `render.yaml` to GitHub.
2. In **Render Dashboard → Blueprints → New Blueprint Instance**, connect the GitHub repo:
   - **Render PostgreSQL (`docrift-db`)**: Persistent managed Postgres (`DATABASE_URL` injected automatically).
   - **Render Key Value (`docrift-queue`)**: Valkey/Redis instance with `maxmemory-policy: noeviction` so Huey jobs are never evicted under memory pressure (`REDIS_URL` injected automatically).
   - **Render Docker Web Service (`docrift-api`)**: Uses `backend/Dockerfile`, `healthCheckPath: /api/health/?strict=1`, and `preDeployCommand: python manage.py migrate --noinput && python manage.py seed_docupolish && python manage.py seed_templates`.
   - **Render Docker Worker (`docrift-worker`)**: Uses `backend/Dockerfile` with `python manage.py run_huey --workers 2 --worker-type thread` connected to the same `DATABASE_URL`, `REDIS_URL`, and Cloudflare R2 bucket.
3. Populate `sync: false` secrets in the Render Environment Group **`docrift-shared-env`**:
   - `DJANGO_ALLOWED_HOSTS`: `docrift-api.onrender.com` (plus any custom API domain)
   - `CORS_ALLOWED_ORIGINS`: `https://your-app.vercel.app` (exact origin, no trailing slash)
   - `CSRF_TRUSTED_ORIGINS`: `https://your-app.vercel.app,https://docrift-api.onrender.com`
   - `R2_BUCKET_NAME`, `R2_ENDPOINT_URL`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`
   - `BREVO_SMTP_LOGIN`, `BREVO_SMTP_KEY`, `DEFAULT_FROM_EMAIL`
   - `OPENROUTER_API_KEY` (leave empty or `OPENROUTER_ENABLED=false` to force rule-based mode only)

> **Important Note on Separate Migrations:** Migrations and `seed_docupolish` / `seed_templates` run **only** in `docrift-api`'s `preDeployCommand`, never independently inside `docrift-worker`, avoiding concurrent migration lock races.

### 4. Vercel Frontend Setup
1. Open **Vercel Dashboard → Add New Project**, import GitHub repository:
   - **Root Directory**: `frontend`
   - **Framework Preset**: `Vite`
   - **Build Command**: `npm run build`
   - **Output Directory**: `dist`
2. Configure **Environment Variables** in Vercel:
   - `VITE_API_BASE_URL` = `https://docrift-api.onrender.com` (or your custom API domain, no trailing slash)
   - Do **not** add any API keys, DB credentials, SMTP keys, or R2 keys to Vercel.
3. Deploy. [frontend/vercel.json](file:///C:/Docrift/frontend/vercel.json) handles SPA client-side route rewrites (`/(.*) -> /index.html`) so refreshing `/dashboard`, `/templates`, or `/documents/<id>/editor` works cleanly.

### 5. Brevo Production Outbound IP Authorization
1. In **Render Dashboard → `docrift-api` → Networking / Connect → Outbound IP Addresses** (and `docrift-worker` if worker sends email), copy the listed **static outbound IPv4 addresses**.
2. In **Brevo Dashboard → Security → Authorized IPs**, add **only** those production Render outbound IPv4 addresses (do not rely on local Windows IPs for production).
3. Test real OTP email delivery from the Render Shell (`docrift-api`):
   ```bash
   python manage.py test_brevo_smtp you@example.com
   ```

### 6. Custom Domain & Cookie Hardening (Recommended)
- Cross-site (`*.vercel.app` -> `*.onrender.com`) works using `CROSS_SITE_COOKIES=true` (`SameSite=None; Secure`) and `GET /api/auth/csrf/`.
- However, browsers with strict third-party cookie blocking (e.g., Safari ITP) work best when using a shared custom apex domain:
  - Frontend: `app.yourdomain.com` (Vercel)
  - Backend: `api.yourdomain.com` (Render)
  - Set `SESSION_COOKIE_DOMAIN=.yourdomain.com`, `CSRF_COOKIE_DOMAIN=.yourdomain.com`, `CROSS_SITE_COOKIES=false`, and update `CORS_ALLOWED_ORIGINS` / `CSRF_TRUSTED_ORIGINS`.

---

## Post-Deployment Verification Commands (Render Shell)

```bash
python manage.py check --deploy
python manage.py check_production_readiness --strict
python manage.py test_ocr
python manage.py test_openrouter
```
And verify HTTP health publicly:
`GET https://<your-api-domain>/api/health/?strict=1` -> expects `HTTP 200` with `database: "ok"`, `queue_backend: "redis"`, `queue_ok: true`, `storage_backend: "r2_s3"`, `storage_ok: true`, `libreoffice_available: true`, `tesseract_available: true`, `ocr_languages: ["eng", "hin"]`.

---

## Monitoring, Logs, Backups & Recovery

1. **Application Health Checks:** Render polls `/api/health/?strict=1` every 30s (`Dockerfile` also embeds `HEALTHCHECK`).
2. **Structured Logging & Request Correlation:** All logs emit timestamps, log level, and `[request_id]` (`X-Request-ID` response header) with **zero PII, passwords, API keys, SMTP keys, OTPs, or document text**.
3. **PostgreSQL Backups & Point-in-Time Recovery:**
   - Enable automated daily backups / Point-in-Time Recovery in **Render Dashboard → `docrift-db` → Backups**.
   - Manual logical backup & restore:
     ```bash
     pg_dump "$DATABASE_URL" --format=custom --no-owner --no-privileges -f docrift_backup.dump
     pg_restore --clean --if-exists --no-owner --no-privileges -d "$DATABASE_URL" docrift_backup.dump
     ```
4. **R2 Object Storage Versioning:** Enable **Object Versioning** on `docrift-private` in Cloudflare R2 so accidental deletes or overwrites can be recovered.
5. **Huey Queue & Worker Health:** Monitor `docrift-worker` logs in Render for `run_export_job_task`, `run_document_analysis_task`, and `run_ai_review_task` retry/failure events, and ensure `docrift-queue` (`noeviction`) stays well below max memory.
