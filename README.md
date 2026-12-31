<div align="center">
  <img src="assets/docrift-logo.webp" alt="Docrift logo" width="150" />
  
  # Docrift

  ### Better structure. Clearer documents. Smoother workflow.

  An AI-assisted document workspace to upload, extract, enhance, edit, and export documents from one place.

  <p>
    <a href="https://docrift-frontend-git-main-aarush01.vercel.app/"><img src="https://img.shields.io/badge/Launch_Docrift-Live_App-2563EB?style=for-the-badge&logo=vercel&logoColor=white" alt="Launch Docrift" /></a>
    <a href="https://docrift-api-jy6v.onrender.com/api/health/"><img src="https://img.shields.io/badge/API-Health_Check-16A34A?style=for-the-badge&logo=render&logoColor=white" alt="API health check" /></a>
  </p>

  <p>
    <img src="https://img.shields.io/badge/Status-Live-16A34A?style=flat-square" alt="Live" />
    <img src="https://img.shields.io/badge/Frontend-React%20%2B%20TypeScript-3178C6?style=flat-square&logo=react&logoColor=white" alt="React and TypeScript" />
    <img src="https://img.shields.io/badge/Backend-Django-092E20?style=flat-square&logo=django&logoColor=white" alt="Django" />
    <img src="https://img.shields.io/badge/Storage-Supabase-3ECF8E?style=flat-square&logo=supabase&logoColor=white" alt="Supabase" />
  </p>

  <p><a href="#overview">Overview</a> · <a href="#features">Features</a> · <a href="#technology-stack">Tech stack</a> · <a href="#architecture">Architecture</a> · <a href="#getting-started">Getting started</a> · <a href="#configuration">Configuration</a> · <a href="#deployment">Deployment</a> · <a href="#troubleshooting">Troubleshooting</a></p>
</div>

---

## Overview

**Docrift** is an AI-assisted document enhancement platform designed to make document preparation more efficient and consistent. It brings document upload, content extraction, AI-assisted improvement, editing, and export workflows into a single workspace.

The goal is simple: help turn a source document into a clearer, better-structured document without having to move between several separate tools.

### Live deployments

| Service | URL |
|---|---|
| **Main application** | [docrift-frontend-git-main-aarush01.vercel.app](https://docrift-frontend-git-main-aarush01.vercel.app/) |
| **Additional frontend deployment** | [docrift-frontend-g7l3ldlpi-aarush01.vercel.app](https://docrift-frontend-g7l3ldlpi-aarush01.vercel.app/) |
| **Backend API** | [docrift-api-jy6v.onrender.com](https://docrift-api-jy6v.onrender.com/) |
| **API health check** | [GET /api/health/](https://docrift-api-jy6v.onrender.com/api/health/) |

> **Deployment note:** Availability and feature behavior depend on the current deployment, configured services, and external provider availability. Free-tier services may experience cold starts, quotas, or temporary rate limits.

## Features

| Capability | Description |
|---|---|
| **Document upload** | Upload supported documents to start an enhancement workflow. |
| **Content extraction** | Extract document content using the configured parsing and OCR tools. |
| **AI-assisted enhancement** | Improve clarity, structure, and presentation using the configured OpenRouter model. |
| **Document editing** | Review and refine extracted or enhanced content before exporting. |
| **Structured formatting** | Work with supported document elements such as headings, paragraphs, lists, and tables. |
| **PDF and DOCX export** | Generate downloadable document files. |
| **Document processing** | Use tools such as `python-docx`, LibreOffice, Tesseract OCR, and Mermaid where applicable. |
| **Protected document access** | Keep document and export endpoints authenticated and enforce user ownership. |
| **Server-side integrations** | Keep database, storage, email, and AI provider credentials on the backend. |

## Technology stack

### Languages

<p>
  <img src="https://img.shields.io/badge/Python-3776AB?style=for-the-badge&logo=python&logoColor=white" alt="Python" />
  <img src="https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/JavaScript-F7DF1E?style=for-the-badge&logo=javascript&logoColor=111111" alt="JavaScript" />
  <img src="https://img.shields.io/badge/SQL-4479A1?style=for-the-badge&logo=postgresql&logoColor=white" alt="SQL" />
  <img src="https://img.shields.io/badge/HTML5-E34F26?style=for-the-badge&logo=html5&logoColor=white" alt="HTML5" />
  <img src="https://img.shields.io/badge/CSS3-1572B6?style=for-the-badge&logo=css3&logoColor=white" alt="CSS3" />
</p>

### Frontend

<p>
  <img src="https://img.shields.io/badge/React-20232A?style=for-the-badge&logo=react&logoColor=61DAFB" alt="React" />
  <img src="https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Vite-646CFF?style=for-the-badge&logo=vite&logoColor=white" alt="Vite" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white" alt="Tailwind CSS" />
  <img src="https://img.shields.io/badge/Tiptap-222222?style=for-the-badge&logo=prosemirror&logoColor=white" alt="Tiptap" />
  <img src="https://img.shields.io/badge/Lucide_Icons-F56565?style=for-the-badge&logo=lucide&logoColor=white" alt="Lucide" />
</p>

### Backend, data and integrations

<p>
  <img src="https://img.shields.io/badge/Django-092E20?style=for-the-badge&logo=django&logoColor=white" alt="Django" />
  <img src="https://img.shields.io/badge/Django_REST_Framework-A30000?style=for-the-badge&logo=django&logoColor=white" alt="Django REST Framework" />
  <img src="https://img.shields.io/badge/PostgreSQL-4169E1?style=for-the-badge&logo=postgresql&logoColor=white" alt="PostgreSQL" />
  <img src="https://img.shields.io/badge/Supabase-3ECF8E?style=for-the-badge&logo=supabase&logoColor=white" alt="Supabase" />
  <img src="https://img.shields.io/badge/OpenRouter-262626?style=for-the-badge&logo=openrouter&logoColor=white" alt="OpenRouter" />
  <img src="https://img.shields.io/badge/Brevo-0B996E?style=for-the-badge&logo=brevo&logoColor=white" alt="Brevo" />
</p>

### Document processing and infrastructure

<p>
  <img src="https://img.shields.io/badge/python--docx-2B579A?style=for-the-badge&logo=microsoftword&logoColor=white" alt="python-docx" />
  <img src="https://img.shields.io/badge/Tesseract_OCR-5A5A5A?style=for-the-badge&logo=googlelens&logoColor=white" alt="Tesseract OCR" />
  <img src="https://img.shields.io/badge/LibreOffice-18A303?style=for-the-badge&logo=libreoffice&logoColor=white" alt="LibreOffice" />
  <img src="https://img.shields.io/badge/Mermaid-FF3670?style=for-the-badge&logo=mermaid&logoColor=white" alt="Mermaid" />
  <img src="https://img.shields.io/badge/Vercel-000000?style=for-the-badge&logo=vercel&logoColor=white" alt="Vercel" />
  <img src="https://img.shields.io/badge/Render-46E3B7?style=for-the-badge&logo=render&logoColor=111111" alt="Render" />
</p>

## Architecture

### System overview

```mermaid
flowchart TB
    U([User]) --> FE[React + TypeScript + Vite<br/>Vercel]
    FE -->|HTTPS · authenticated session| API[Django REST API<br/>Render]
    API --> DB[(Supabase PostgreSQL)]
    API --> S3[(Supabase S3-compatible Storage)]
    API --> AI[OpenRouter API]
    API --> MAIL[Brevo HTTPS API]
    API --> DOC[Document processing<br/>python-docx · LibreOffice<br/>Tesseract · Mermaid]
```

### Document workflow

```mermaid
flowchart LR
    A[Upload document] --> B[Validate file]
    B --> C[Store document]
    C --> D[Extract content]
    D --> E[AI-assisted enhancement]
    E --> F[Review and edit]
    F --> G[Generate export]
    G --> H[Download PDF or DOCX]
```

### Deployment architecture

| Layer | Platform / service |
|---|---|
| Frontend | Vercel |
| Backend API | Render Web Service |
| Relational database | Supabase PostgreSQL |
| Document object storage | Supabase S3-compatible Storage |
| AI integration | OpenRouter |
| Transactional email | Brevo HTTPS API |

## Getting started

The repository contains separate `frontend` and `backend` applications. The following is a local development outline; use the dependency versions and environment templates committed in the repository.

### Prerequisites

- Git
- Python 3.11 or the version specified by the backend project
- Node.js and npm
- PostgreSQL for a PostgreSQL-backed local environment, or the supported local SQLite configuration
- LibreOffice and Tesseract when testing document conversion and OCR locally

### 1. Clone the repository

```bash
git clone https://github.com/Aarush005coder/Docrift.git
cd Docrift
```

### 2. Set up the backend

**Windows PowerShell**

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

**macOS / Linux**

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

Create the local backend environment file using the appropriate example template in the repository. Configure only the services you intend to use locally. Never commit the resulting `.env` file or real credentials.

Run the database migrations and start Django:

```bash
python manage.py migrate
python manage.py check
python manage.py runserver
```

The backend is typically available at `http://127.0.0.1:8000`.

### 3. Set up the frontend

Open a second terminal from the repository root:

```bash
cd frontend
npm install
```

Create the local Vite environment file and set the backend URL:

```env
VITE_API_BASE_URL=http://127.0.0.1:8000
```

Start the frontend development server:

```bash
npm run dev
```

Open the local URL printed by Vite in the terminal.

## Configuration

Docrift connects to external services. Configure private credentials in the backend environment or hosting provider's secret manager. The variables below document the configuration names used by the deployment; some are optional depending on the feature and environment.

### Backend environment variables

| Variable | Purpose |
|---|---|
| `DJANGO_DEBUG` | Enables or disables Django debug mode. Keep disabled in production. |
| `SECRET_KEY` | Django application secret. |
| `DATABASE_URL` | PostgreSQL connection URL for deployed environments. |
| `DB_SSL_REQUIRE` | Controls the database SSL requirement. |
| `DB_CONN_MAX_AGE` | Database connection persistence setting. |
| `STORAGE_BACKEND` | Selects the storage backend, such as `supabase_s3`. |
| `SUPABASE_S3_ENDPOINT` | Supabase S3-compatible endpoint. |
| `SUPABASE_S3_REGION` | Supabase Storage region. |
| `SUPABASE_S3_ACCESS_KEY_ID` | S3 access key ID. |
| `SUPABASE_S3_SECRET_ACCESS_KEY` | S3 secret access key. |
| `SUPABASE_STORAGE_BUCKET` | Storage bucket name, such as `docrift-private`. |
| `EMAIL_TRANSPORT` | Email transport selection, such as `brevo_api`. |
| `BREVO_API_KEY` | Brevo REST API key. |
| `DEFAULT_FROM_EMAIL` | Verified sender email address. |
| `DEFAULT_FROM_NAME` | Sender display name. |
| `OPENROUTER_ENABLED` | Enables or disables the OpenRouter integration. |
| `OPENROUTER_API_KEY` | OpenRouter API key. |
| `CROSS_SITE_COOKIES` | Enables the deployed cross-site cookie configuration when required. |
| `CORS_ALLOWED_ORIGINS` | Allowed frontend origins. |
| `CSRF_TRUSTED_ORIGINS` | Trusted origins for Django CSRF protection. |
| `SECURE_SSL_REDIRECT` | Controls HTTPS redirection in production. |

### Example backend environment

Use this as a reference only. Replace placeholders with your own values and keep the file private.

```env
DJANGO_DEBUG=false
SECRET_KEY=<generate-a-strong-secret>
DATABASE_URL=<postgresql-connection-url>
DB_SSL_REQUIRE=true

STORAGE_BACKEND=supabase_s3
SUPABASE_S3_ENDPOINT=<supabase-s3-endpoint>
SUPABASE_S3_REGION=<supabase-storage-region>
SUPABASE_S3_ACCESS_KEY_ID=<s3-access-key-id>
SUPABASE_S3_SECRET_ACCESS_KEY=<s3-secret-access-key>
SUPABASE_STORAGE_BUCKET=docrift-private

EMAIL_TRANSPORT=brevo_api
BREVO_API_KEY=<brevo-rest-api-key>
DEFAULT_FROM_EMAIL=<verified-sender-email>
DEFAULT_FROM_NAME=Docrift

OPENROUTER_ENABLED=true
OPENROUTER_API_KEY=<openrouter-api-key>

CROSS_SITE_COOKIES=true
CORS_ALLOWED_ORIGINS=<https://your-frontend-domain>
CSRF_TRUSTED_ORIGINS=<https://your-frontend-domain>
SECURE_SSL_REDIRECT=true
```

### Frontend environment

For local development, point Vite to the local backend. In Vercel, set the production API URL:

```env
VITE_API_BASE_URL=https://docrift-api-jy6v.onrender.com
```

> **Security:** Variables prefixed with `VITE_` are exposed to browser-side code. Never put `BREVO_API_KEY`, `OPENROUTER_API_KEY`, Supabase S3 secrets, database passwords, or Django `SECRET_KEY` in frontend variables.

## Testing and quality checks

Run checks from the relevant project directory.

### Backend

```bash
python manage.py check
python -m pytest
```

For focused export, ownership, and health checks:

```bash
python -m pytest tests/test_exports.py tests/test_auth_ownership.py tests/test_health.py -v
```

### Frontend

```bash
npm run typecheck
npx vitest run
npm run build
```

Tests that use external services should mock those services unless you are deliberately performing a live integration test.

## Deployment

### Render — backend

1. Connect the repository to the Render Web Service.
2. Configure backend environment variables in the Render service or its linked Environment Group.
3. Set `DATABASE_URL` to the Supabase PostgreSQL connection URL.
4. Configure the Supabase S3 endpoint, region, access key, secret key, and bucket.
5. Configure Brevo and OpenRouter credentials on the backend only.
6. Confirm the active Vercel frontend origin is present in the CORS and CSRF trusted-origin settings.
7. Deploy and inspect the service logs and `/api/health/` endpoint.

### Vercel — frontend

1. Import the repository into Vercel.
2. Set the project root directory to `frontend`.
3. Configure `VITE_API_BASE_URL` with the deployed Render API URL.
4. Build using the frontend project's configured build command and output settings.
5. Deploy and test sign-in, document upload, enhancement, editing, and export flows.

### Production verification checklist

- [ ] Backend health endpoint responds as expected.
- [ ] PostgreSQL connection is healthy.
- [ ] Supabase S3 upload and download round-trip succeeds.
- [ ] Brevo API key and verified sender are configured.
- [ ] OpenRouter is configured with the intended model policy.
- [ ] Vercel frontend origin is allowed by CORS and CSRF settings.
- [ ] Authenticated users can upload, edit, export, and download their own documents.
- [ ] Cross-user document and export access is rejected.
- [ ] PDF and DOCX files open correctly after download.

## Troubleshooting

| Symptom | What to check |
|---|---|
| `storage_misconfigured` / `STORAGE_UPLOAD_FAILED` | Verify all four `SUPABASE_S3_*` settings, bucket name, region, and generated S3 credentials in the backend environment. |
| Brevo authentication or sender error | Verify the Brevo REST API key (not an SMTP key), sender verification, and Brevo Authorized IP settings. |
| OpenRouter HTTP 429 | The selected free model or upstream provider may be rate-limited. Retry later or use another model verified as free in the application's allowlist. |
| Export download returns `not_authenticated` | Check the authenticated session, cookie settings, CORS credentials, CSRF configuration, and frontend API request flow. |
| Document content update returns HTTP 409 | Inspect the response body and document version/concurrency handling before retrying. Do not overwrite newer edits blindly. |
| Health endpoint reports `degraded` | Inspect the individual database, queue, storage, and capability checks rather than treating the overall status as one failure. |
| Render service is slow on the first request | A free-tier service may be waking from an idle state. Check Render service status and logs. |

Backend health endpoint: [https://docrift-api-jy6v.onrender.com/api/health/](https://docrift-api-jy6v.onrender.com/api/health/)

## Security

- Keep provider credentials and private storage keys on the server.
- Never commit `.env` files or real secrets.
- Use verified transactional email senders.
- Keep document and export endpoints authenticated and enforce user ownership.
- Validate uploaded files and handle parsing errors safely.
- Do not log document contents, passwords, session cookies, API keys, or other sensitive data.
- Rotate any credential that is accidentally exposed.

## Contributing

Contributions, bug reports, and practical suggestions are welcome.

1. Fork the repository.
2. Create a focused branch: `git checkout -b feat/your-change`.
3. Make the change and add or update tests.
4. Run the relevant backend and frontend checks.
5. Open a pull request describing the change and how you verified it.

## License

No license has been specified in this repository documentation. Add a `LICENSE` file before describing the project as open source or granting reuse rights.

---

<div align="center">
  <img src="assets/docrift-logo.webp" alt="Docrift logo" width="64" />
  <p><strong>Docrift</strong></p>
  <p><em>Better structure. Clearer documents. Smoother workflow.</em></p>
  <p><a href="https://docrift-frontend-git-main-aarush01.vercel.app/">Open Docrift</a> · <a href="https://github.com/Aarush005coder/Docrift">GitHub Repository</a></p>
  <p><a href="#top">Back to top ↑</a></p>
</div>
