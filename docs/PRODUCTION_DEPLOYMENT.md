# Docrift Production Deployment Runbook

Architecture:
- **Frontend**: Vercel (`frontend/`, React + TypeScript + Vite)
- **Backend API**: Render Docker Web Service (`backend/Dockerfile`, Gunicorn WSGI)
- **Background Worker**: Render Docker Background Worker (`python manage.py run_huey --workers 2 --worker-type thread`)
- **Database**: Render PostgreSQL (`DATABASE_URL`) — **Render PostgreSQL remains the sole application database**
- **Queue**: Render Key Value / Valkey (`REDIS_URL`, `noeviction` eviction policy)
- **Private File Storage**: Supabase Storage S3-compatible private bucket (`docrift-private`, `STORAGE_BACKEND=supabase_s3`)
- **Email OTP**: Brevo SMTP (`smtp-relay.brevo.com:587` STARTTLS)
- **AI**: OpenRouter verified free-only models (`google/gemma-4-26b-a4b-it:free`) + rule-based `Basic checks (no AI)` fallback

---

## Step-by-Step Deployment Checklist

### 1. Git Repository Preparation
1. Verify `.env`, `backend/.env`, `backend/db.sqlite3`, and `storage/` contents are excluded via `.gitignore` and `backend/.dockerignore`.
2. Remove temporary local screenshot PNGs from `frontend/` if not needed.
3. Run pre-commit verification locally:
   ```powershell
   cd C:\Docrift\backend; .\.venv\Scripts\python.exe manage.py check; .\.venv\Scripts\python.exe -m pytest -q
   cd C:\Docrift\frontend; npm run lint; npm run typecheck; npm run build; npx vitest run --fileParallelism=false --testTimeout=15000
   ```
4. Commit and push to GitHub (`main`).

### 2. Private Supabase Storage Setup (Object Storage Only)
Docrift uses **Supabase exclusively for private S3-compatible object storage**. Do **not** migrate application tables away from Render PostgreSQL.

1. Open **Supabase Dashboard → Storage → Buckets → New Bucket**:
   - Bucket name: `docrift-private`
   - Keep **Public bucket UNCHECKED / OFF** (private bucket only).
2. Open **Supabase Dashboard → Project Settings → Storage → S3 Access Keys**:
   - Copy **Endpoint URL** (`SUPABASE_S3_ENDPOINT`, format: `https://<project-ref>.storage.supabase.co/storage/v1/s3`).
   - Copy **Region** (`SUPABASE_S3_REGION`, e.g. `ap-south-1` or the exact region displayed in your S3 Configuration card).
   - Click **New access key** to generate dedicated S3 credentials:
     - `SUPABASE_S3_ACCESS_KEY_ID`
     - `SUPABASE_S3_SECRET_ACCESS_KEY`
3. Security rules:
   - Never use `anon` / publishable keys or the Supabase `service_role` key as S3 credentials.
   - Never place Supabase S3 credentials in Vercel or frontend code.
   - Django checks document/asset/export ownership before streaming files or generating short-lived (`STORAGE_SIGNED_URL_TTL=120`s) presigned URLs.

### 3. Render Infrastructure (Blueprint `render.yaml` or Manual)
1. Push `render.yaml` to GitHub.
2. In **Render Dashboard → Blueprints → New Blueprint Instance**, connect the GitHub repo:
   - **Render PostgreSQL (`docrift-db`)**: Persistent managed Postgres (`DATABASE_URL` injected automatically).
   - **Render Key Value (`docrift-queue`)**: Valkey/Redis instance with `maxmemory-policy: noeviction` so Huey jobs are never evicted under memory pressure (`REDIS_URL` injected automatically).
   - **Render Docker Web Service (`docrift-api`)**: Uses `backend/Dockerfile`, `healthCheckPath: /api/health/?strict=1`, and `preDeployCommand: python manage.py migrate --noinput && python manage.py seed_docupolish && python manage.py seed_templates`.
   - **Render Docker Worker (`docrift-worker`)**: Uses `backend/Dockerfile` with `python manage.py run_huey --workers 2 --worker-type thread` connected to the same `DATABASE_URL`, `REDIS_URL`, and Supabase S3 bucket (`docrift-private`).
3. Populate `sync: false` secrets in the Render Environment Group **`docrift-shared-env`**:
   - `DJANGO_ALLOWED_HOSTS`: `docrift-api.onrender.com` (plus any custom API domain)
   - `CORS_ALLOWED_ORIGINS`: `https://your-app.vercel.app` (exact origin, no trailing slash)
   - `CSRF_TRUSTED_ORIGINS`: `https://your-app.vercel.app,https://docrift-api.onrender.com`
   - `STORAGE_BACKEND`: `supabase_s3`
   - `SUPABASE_S3_ENDPOINT`, `SUPABASE_S3_REGION`, `SUPABASE_S3_ACCESS_KEY_ID`, `SUPABASE_S3_SECRET_ACCESS_KEY`, `SUPABASE_STORAGE_BUCKET=docrift-private`
   - `BREVO_SMTP_LOGIN`, `BREVO_SMTP_KEY`, `DEFAULT_FROM_EMAIL`
   - `OPENROUTER_API_KEY` (leave empty or `OPENROUTER_ENABLED=false` to force rule-based mode only)

> **Important Note on Separate Migrations:** Migrations and `seed_docupolish` / `seed_templates` run **only** in `docrift-api`'s `preDeployCommand`, never independently inside `docrift-worker`.

### 4. Migrating Local / Existing Objects (If Any Exist)
If you previously stored files locally in `STORAGE_ROOT` before enabling `supabase_s3`, copy them safely while preserving keys and verifying checksums (source files remain untouched):
```bash
python manage.py migrate_local_storage_to_supabase --dry-run
python manage.py migrate_local_storage_to_supabase
```
*(Note: If deploying fresh with no prior Cloudflare R2 production bucket objects, no R2 object migration is required.)*

### 5. Vercel Frontend Setup
1. Open **Vercel Dashboard → Add New Project**, import GitHub repository:
   - **Root Directory**: `frontend`
   - **Framework Preset**: `Vite`
   - **Build Command**: `npm run build`
   - **Output Directory**: `dist`
2. Configure **Environment Variables** in Vercel:
   - `VITE_API_BASE_URL` = `https://docrift-api.onrender.com` (or your custom API domain, no trailing slash)
   - Do **not** add any backend secrets, DB credentials, SMTP keys, or Supabase S3 credentials to Vercel.
3. Deploy. [frontend/vercel.json](file:///C:/Docrift/frontend/vercel.json) handles SPA client-side route rewrites (`/(.*) -> /index.html`).

### 6. Brevo Production Outbound IP Authorization
1. In **Render Dashboard → `docrift-api` → Networking / Connect → Outbound IP Addresses** (and `docrift-worker` if worker sends email), copy the listed **static outbound IPv4 addresses**.
2. In **Brevo Dashboard → Security → Authorized IPs**, add **only** those production Render outbound IPv4 addresses.
3. Test real OTP email delivery from the Render Shell (`docrift-api`):
   ```bash
   python manage.py test_brevo_smtp you@example.com
   ```

### 7. Custom Domain & Cookie Hardening (Recommended)
- Cross-site (`*.vercel.app` -> `*.onrender.com`) works using `CROSS_SITE_COOKIES=true` (`SameSite=None; Secure`) and `GET /api/auth/csrf/`.
- For shared custom apex domains (`app.yourdomain.com` + `api.yourdomain.com`), set `SESSION_COOKIE_DOMAIN=.yourdomain.com`, `CSRF_COOKIE_DOMAIN=.yourdomain.com`, `CROSS_SITE_COOKIES=false`, and update `CORS_ALLOWED_ORIGINS` / `CSRF_TRUSTED_ORIGINS`.

---

## Post-Deployment Verification Commands (Render Shell)

```bash
python manage.py check --deploy
python manage.py check_production_readiness --strict --test-storage-roundtrip
python manage.py test_ocr
python manage.py test_openrouter
```
And verify HTTP health publicly:
`GET https://<your-api-domain>/api/health/?strict=1` -> expects `HTTP 200` with `database: "ok"`, `queue_backend: "redis"`, `queue_ok: true`, `storage_backend: "supabase_s3"`, `storage_ok: true`, `libreoffice_available: true`, `tesseract_available: true`, `ocr_languages: ["eng", "hin"]`.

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
4. **Supabase Free-Tier & Storage Monitoring:** Quota (`507 storage_quota_exceeded`), file-size (`413 storage_file_too_large`), credential (`502 storage_unauthorized`), missing bucket (`502 storage_bucket_missing`), and timeout (`504 storage_timeout`) errors surface explicitly without deleting user files or auto-upgrading plans.
5. **Huey Queue & Worker Health:** Monitor `docrift-worker` logs in Render for `run_export_job_task`, `run_document_analysis_task`, and `run_ai_review_task` retry/failure events, and ensure `docrift-queue` (`noeviction`) stays below max memory.
