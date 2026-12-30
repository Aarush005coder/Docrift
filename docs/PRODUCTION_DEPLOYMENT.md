# Docrift Production & Zero-Cost ($0/month) Deployment Runbook

## Architecture Profiles

### 1. Default Zero-Cost Profile (`render.yaml`, **$0/month**)
- **Frontend**: Vercel Hobby (`frontend/`, React + TypeScript + Vite; 100 GB bandwidth/mo, personal/non-commercial tier)
- **Backend API**: Render Free Docker Web Service (`docrift-api`, 512 MB RAM, sleeps after 15 min idle)
- **Application Database**: Existing Supabase Free PostgreSQL via **Supavisor Session Pooler** (`aws-0-<region>.pooler.supabase.com:5432`, `sslmode=require`, `DB_CONN_MAX_AGE=60`) — **IPv4-compatible** (500 MB DB quota)
- **Private File Storage**: Existing Supabase Storage S3-compatible private bucket (`docrift-private`, `eu-west-1`, 1 GB free tier quota)
- **Async Task Execution**: `ASYNC_EXECUTION_MODE=in_process` — bounded single-worker daemon pool (`max_workers=1`) + shared `Semaphore(1)` lock around LibreOffice & Tesseract OCR, PostgreSQL-backed `ProcessingJob`/`ExportJob`/`AIReview` state, and automatic recovery of jobs interrupted by Render restarts or idle sleep
- **Email OTP**: Brevo Free Transactional **HTTPS API** (`https://api.brevo.com/v3/smtp/email`, port `443`, `EMAIL_TRANSPORT=brevo_api`, 300 emails/day free — required because Render Free blocks outbound SMTP ports 25/465/587)
- **AI**: OpenRouter verified free-only models (`google/gemma-4-26b-a4b-it:free`) + rule-based `Basic checks (no AI)` fallback

### 2. Inactive Paid Multi-Container Reference (`render.paid.yaml`, **~$48+/month**)
Kept separately for future scale-up (dedicated Render Standard Web Service + Starter Huey Worker + Key Value + Render PostgreSQL + SMTP). Do **not** deploy `render.paid.yaml` unless explicitly approving paid billing.

---

## Step-by-Step Zero-Cost ($0/month) Deployment Checklist

### 1. Git Repository Preparation
1. Confirm `.env`, `.env.*`, `backend/db.sqlite3`, and `storage/` contents are excluded via `.gitignore` and `backend/.dockerignore`.
2. Verify pre-push tests locally:
   ```powershell
   cd C:\Docrift\backend; .\.venv\Scripts\python.exe manage.py check; .\.venv\Scripts\python.exe -m pytest -q
   cd C:\Docrift\frontend; npm run lint; npm run typecheck; npm run build
   ```
3. Push `main` to GitHub after approval.

### 2. Existing Supabase Project Setup (PostgreSQL + Private Storage)
Reuse your **existing** Supabase project (do **not** reset databases or drop schemas; do **not** create duplicate projects):
1. **Supavisor Session Pooler (`DATABASE_URL`):**
   - Open **Supabase Dashboard -> Connect -> Connection String -> Method: Session Pooler** (`port 5432`).
   - Copy the URI format: `postgresql://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres?sslmode=require`.
   - Do **not** use the direct `db.<project-ref>.supabase.co` URI (IPv6-only on Supabase Free and unreachable from Render IPv4).
   - Inspect existing `public` tables cleanly before running migrations, and take a manual backup (`pg_dump "$DATABASE_URL" --format=custom --schema=public -f docrift_public_backup.dump`).
2. **Private Object Storage (`docrift-private`):**
   - Keep **Public bucket UNCHECKED / OFF** (`STORAGE_BACKEND=supabase_s3`, `SUPABASE_STORAGE_BUCKET=docrift-private`, `eu-west-1`).
   - Never expose S3 keys, `BREVO_API_KEY`, `DATABASE_URL`, or `DJANGO_SECRET_KEY` to Vercel/frontend.

### 3. Brevo HTTPS API Key Setup
Because Render Free web services block outbound SMTP (`25`, `465`, `587`), generate a Brevo **v3 REST API Key**:
- Open **Brevo Dashboard -> SMTP & API -> API Keys -> Generate a new API key**.
- Set `EMAIL_TRANSPORT=brevo_api`, `BREVO_API_KEY=<xkeysib-...>`, and `DEFAULT_FROM_EMAIL=<verified-sender>` in Render's `docrift-shared-env`.

### 4. Render Free Blueprint (`render.yaml`)
1. Open **Render Dashboard -> Blueprints -> New Blueprint Instance**, select `Aarush005coder/Docrift` (`main`).
2. Verify **only** `docrift-api` (`plan: free`) is listed ($0/month) — no paid worker, Key Value, or Render PostgreSQL services.
3. Populate `sync: false` secrets in **`docrift-shared-env`**:
   - `DJANGO_ALLOWED_HOSTS` (e.g. `docrift-api.onrender.com`)
   - `CORS_ALLOWED_ORIGINS` (`https://<your-app>.vercel.app`, no trailing slash)
   - `CSRF_TRUSTED_ORIGINS` (`https://<your-app>.vercel.app,https://docrift-api.onrender.com`)
   - `DATABASE_URL` (Supabase Supavisor Session Pooler URI)
   - `SUPABASE_S3_ENDPOINT`, `SUPABASE_S3_REGION=eu-west-1`, `SUPABASE_S3_ACCESS_KEY_ID`, `SUPABASE_S3_SECRET_ACCESS_KEY`
   - `BREVO_API_KEY`, `DEFAULT_FROM_EMAIL`
   - `OPENROUTER_API_KEY`
4. Render Free (`render.yaml`) does not support `preDeployCommand`, so `RUN_MIGRATIONS_ON_START=true` on `docrift-api` runs `python manage.py startup_prepare` (PostgreSQL session advisory lock `742819503` + `migrate --noinput` + `seed_docupolish` + `seed_templates` on a single DB connection) fail-fast before Gunicorn accepts requests.
5. Verify deployment health (`GET https://<render-api-host>/api/health/?strict=1` -> `HTTP 200` with `queue_backend: "in_process"`, `storage_backend: "supabase_s3"`, `database: "ok"`).

### 5. Post-Deployment Render Shell Verification
```bash
python manage.py check --deploy
python manage.py check_production_readiness --profile free --strict --test-storage-roundtrip
python manage.py test_ocr
python manage.py test_openrouter
python manage.py test_brevo_smtp --transport brevo_api --to <verified-email>
```

### 6. Vercel Hobby Frontend Setup (Only After Render Health Passes)
1. In **Vercel Dashboard -> Add New Project**, import `Aarush005coder/Docrift`:
   - **Root Directory**: `frontend`
   - **Framework Preset**: `Vite`
   - **Build Command**: `npm run build`
   - **Output Directory**: `dist`
2. Configure **Environment Variables**: `VITE_API_BASE_URL=https://<render-api-host>`.
3. Add your live Vercel URL to Render `CORS_ALLOWED_ORIGINS` and `CSRF_TRUSTED_ORIGINS`, then run live end-to-end tests.

---

## Known Free-Tier Limitations ($0/month)
- **512 MB RAM Ceiling:** `WEB_CONCURRENCY=1`, `GUNICORN_THREADS=2`, and `heavy_resource_guard` (`Semaphore(1)`) serialize OCR and LibreOffice conversions cleanly, but very large scanned PDFs or image-heavy PDF exports may still hit memory limits (in which case DOCX export remains available).
- **15-Minute Idle Sleep & Cold Starts:** First request after idle wakes the Render Free container in ~30–60 seconds; any in-flight `in_process` job active at sleep/restart is cleanly transitioned to `FAILED` (`job_interrupted` / `export_interrupted`) upon recovery instead of hanging.
- **No Persistent Cron / Worker:** Hourly temp cleanup does not run via Huey beat; Render ephemeral storage resets on container recycle and `tempfile.TemporaryDirectory` contexts clean up inline.
- **Supabase Free Limits:** 500 MB database size quota, 1 GB storage quota, and no automated PITR backups.
