<<<<<<< HEAD
<div align="center">
  <img src="assets/docrift-logo.webp" alt="Docrift logo" width="150" />
  <h1>Docrift</h1>
  <p><strong>Turn documents into polished, structured, ready-to-share work.</strong></p>
  <p>An AI-assisted document workspace for uploading, improving, editing, and exporting documents.</p>

  <p>
    <a href="https://docrift-frontend-git-main-aarush01.vercel.app/"><strong>Open Docrift</strong></a>
    &nbsp;·&nbsp;
    <a href="https://docrift-api-jy6v.onrender.com/api/health/">API Health</a>
  </p>

  <p>
    <a href="https://docrift-frontend-git-main-aarush01.vercel.app/">
      <img src="https://img.shields.io/badge/Frontend-Vercel-000000?style=for-the-badge&logo=vercel&logoColor=white" alt="Frontend hosted on Vercel" />
    </a>
    <a href="https://docrift-api-jy6v.onrender.com/">
      <img src="https://img.shields.io/badge/Backend-Render-46E3B7?style=for-the-badge&logo=render&logoColor=111111" alt="Backend hosted on Render" />
    </a>
    <a href="https://supabase.com/">
      <img src="https://img.shields.io/badge/Database%20%26%20Storage-Supabase-3ECF8E?style=for-the-badge&logo=supabase&logoColor=white" alt="Supabase" />
    </a>
  </p>
=======
<a id="top"></a>

<div align="center">

<img src="assets/docrift-logo.webp" alt="Docrift logo" width="180" />

# Docrift

### Turn documents into polished, structured, ready-to-share work.

An AI-assisted document workspace for uploading, improving, editing, and exporting documents.

<p>
  <a href="https://docrift-frontend-git-main-aarush01.vercel.app/"><img src="https://img.shields.io/badge/Open_Docrift-Live_App-2563EB?style=for-the-badge" alt="Open Docrift" /></a>
  <a href="https://docrift-api-jy6v.onrender.com/api/health/"><img src="https://img.shields.io/badge/API-Health_Check-F97316?style=for-the-badge" alt="API health check" /></a>
</p>

<p>
  <img src="https://img.shields.io/badge/React-20232A?style=flat-square&logo=react&logoColor=61DAFB" alt="React" />
  <img src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Django-092E20?style=flat-square&logo=django&logoColor=white" alt="Django" />
  <img src="https://img.shields.io/badge/PostgreSQL-4169E1?style=flat-square&logo=postgresql&logoColor=white" alt="PostgreSQL" />
  <img src="https://img.shields.io/badge/Supabase-3ECF8E?style=flat-square&logo=supabase&logoColor=white" alt="Supabase" />
  <img src="https://img.shields.io/badge/Vercel-000000?style=flat-square&logo=vercel&logoColor=white" alt="Vercel" />
  <img src="https://img.shields.io/badge/Render-46E3B7?style=flat-square&logo=render&logoColor=111111" alt="Render" />
</p>

**[Overview](#overview)** ·
**[Features](#features)** ·
**[Tech Stack](#tech-stack)** ·
**[Architecture](#architecture)** ·
**[Quick Start](#quick-start)** ·
**[Configuration](#configuration)** ·
**[Deployment](#deployment)** ·
**[Troubleshooting](#troubleshooting)**

>>>>>>> 5eaa7ff (docs: upgrade README and add logo)
</div>

---

<<<<<<< HEAD
## About Docrift

**Docrift** is an AI-assisted document enhancement platform built to make document preparation easier and more consistent. It brings document upload, content extraction, AI-assisted improvement, editing, and export workflows into one workspace.

Instead of moving between several tools to clean up a document, Docrift aims to provide a single workflow for turning a source file into a clearer, better-structured document.
=======
## Overview

**Docrift** is an AI-assisted document enhancement platform that makes document preparation easier and more consistent. Instead of moving between several tools to clean up a file, it brings the whole job into one workspace.

```mermaid
flowchart LR
    A[Upload] --> B[Extract] --> C[Enhance with AI] --> D[Review and Edit] --> E[Export PDF / DOCX]
```
>>>>>>> 5eaa7ff (docs: upgrade README and add logo)

### Live applications

| Service | Link |
|---|---|
<<<<<<< HEAD
| Main frontend deployment | [docrift-frontend-git-main-aarush01.vercel.app](https://docrift-frontend-git-main-aarush01.vercel.app/) |
| Additional frontend deployment | [docrift-frontend-g7l3ldlpi-aarush01.vercel.app](https://docrift-frontend-g7l3ldlpi-aarush01.vercel.app/) |
| Backend service | [docrift-api-jy6v.onrender.com](https://docrift-api-jy6v.onrender.com/) |
| Backend health endpoint | [GET /api/health/](https://docrift-api-jy6v.onrender.com/api/health/) |

> Availability and feature behavior depend on the current deployment, configured services, and external provider availability.

---

## Product capabilities

- **Document upload and extraction** — process supported document formats and extract content for the enhancement workflow.
- **AI-assisted enhancement** — improve clarity, structure, and presentation using the configured OpenRouter model.
- **Document editing** — review and refine document content in the editor before exporting.
- **Formatting workflows** — work with structured content such as headings, paragraphs, lists, tables, and other document elements supported by the editor.
- **PDF and DOCX export** — generate downloadable document outputs.
- **Document processing utilities** — use the configured parsing, OCR, and conversion tools for supported file workflows.
- **Secure document handling** — keep storage credentials and AI/email provider secrets on the backend.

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
  <img src="https://img.shields.io/badge/Vite-646CFF?style=for-the-badge&logo=vite&logoColor=white" alt="Vite" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white" alt="Tailwind CSS" />
  <img src="https://img.shields.io/badge/Tiptap-000000?style=for-the-badge&logo=prosemirror&logoColor=white" alt="Tiptap" />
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
=======
| Main frontend | [docrift-frontend-git-main-aarush01.vercel.app](https://docrift-frontend-git-main-aarush01.vercel.app/) |
| Additional frontend | [docrift-frontend-g7l3ldlpi-aarush01.vercel.app](https://docrift-frontend-g7l3ldlpi-aarush01.vercel.app/) |
| Backend service | [docrift-api-jy6v.onrender.com](https://docrift-api-jy6v.onrender.com/) |
| Health endpoint | [`GET /api/health/`](https://docrift-api-jy6v.onrender.com/api/health/) |

> [!NOTE]
> Availability and feature behavior depend on the current deployment, configured services, and external providers. Free-tier hosting can take a while to wake up on the first request.

---

## Features

| Feature | What it does |
|---|---|
| **Upload and extraction** | Processes supported document formats and extracts their content |
| **AI-assisted enhancement** | Improves clarity, structure, and presentation using an OpenRouter model |
| **Document editor** | Lets you review and refine content before exporting |
| **Structured formatting** | Works with headings, paragraphs, lists, tables, and other supported elements |
| **PDF and DOCX export** | Generates downloadable documents |
| **Processing utilities** | Parsing, OCR, and conversion tools for supported file workflows |
| **Secure handling** | Storage, AI, and email secrets stay on the backend |

---

## Tech Stack

| Layer | Technologies |
|---|---|
| **Languages** | Python, TypeScript, JavaScript, SQL, HTML5, CSS3 |
| **Frontend** | React, Vite, Tailwind CSS, Tiptap, Lucide Icons |
| **Backend** | Django, Django REST Framework |
| **Data and storage** | Supabase PostgreSQL, Supabase S3-compatible Storage |
| **Integrations** | OpenRouter (AI), Brevo (email) |
| **Document processing** | python-docx, LibreOffice, Tesseract OCR, Mermaid |
| **Hosting** | Vercel (frontend), Render (backend) |
>>>>>>> 5eaa7ff (docs: upgrade README and add logo)

---

## Architecture

<<<<<<< HEAD
```mermaid
flowchart TB
    U[User] --> FE[Docrift Frontend\nReact + TypeScript + Vite]
    FE -->|HTTPS / session-authenticated API| API[Django REST API]
    API --> DB[(Supabase PostgreSQL)]
    API --> S3[(Supabase S3-compatible Storage)]
    API --> AI[OpenRouter API]
    API --> MAIL[Brevo HTTPS API]
    API --> DOC[Document Processing\npython-docx · LibreOffice · Tesseract · Mermaid]
    FE --> V[Vercel]
    API --> R[Render]
```

### High-level request flow

1. A user uploads a supported document through the frontend.
2. The backend validates the file and stores document data using the configured storage service.
3. The processing layer extracts content and applies OCR or conversion tools where required and supported.
4. The enhancement workflow can call the configured OpenRouter model.
5. The user reviews and edits the resulting content.
6. The backend generates an export and the authenticated frontend downloads the resulting file.

---

## Local development

The repository contains a separate frontend and backend. The commands below are a typical local workflow; use the dependency and environment templates present in your checkout.

### Prerequisites

- Python 3.11 or the version specified by the backend project
- Node.js and npm
- Git
- PostgreSQL for a PostgreSQL-backed local environment, or the project's supported local SQLite configuration
- LibreOffice and Tesseract when testing document conversion and OCR locally
=======
### System design

```mermaid
flowchart TB
    U([User]) --> FE

    subgraph Client["Client (Vercel)"]
        FE["React + TypeScript + Vite"]
    end

    subgraph Server["Server (Render)"]
        API["Django REST API"]
        DOC["Document processing<br/>python-docx, LibreOffice, Tesseract, Mermaid"]
        API --> DOC
    end

    subgraph Services["External services"]
        DB[("Supabase PostgreSQL")]
        S3[("Supabase Storage")]
        AI["OpenRouter API"]
        MAIL["Brevo API"]
    end

    FE -->|HTTPS, session auth| API
    API --> DB
    API --> S3
    API --> AI
    API --> MAIL
```

### Request flow

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant FE as Frontend
    participant API as Django API
    participant S3 as Storage
    participant AI as OpenRouter

    User->>FE: Upload document
    FE->>API: Send file
    API->>API: Validate file
    API->>S3: Store document
    API->>API: Extract content (OCR if needed)
    API->>AI: Request enhancement
    AI-->>API: Improved content
    API-->>FE: Return result
    User->>FE: Review and edit
    FE->>API: Request export
    API-->>FE: PDF or DOCX file
    FE-->>User: Download
```

---

## Quick Start

### Prerequisites

- Python 3.11, or the version specified by the backend project
- Node.js and npm
- Git
- PostgreSQL, or the project's supported local SQLite configuration
- LibreOffice and Tesseract (to test conversion and OCR locally)
>>>>>>> 5eaa7ff (docs: upgrade README and add logo)

### 1. Clone the repository

```bash
git clone <YOUR_GITHUB_REPOSITORY_URL>
cd Docrift
```

<<<<<<< HEAD
### 2. Start the backend
=======
### 2. Start the backend (Windows PowerShell)
>>>>>>> 5eaa7ff (docs: upgrade README and add logo)

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

<<<<<<< HEAD
Create your local environment file using the repository's example template. Do not commit `.env` files or real credentials.

Run database migrations and start Django:
=======
Create your local `.env` file from the repository's example template, then run:
>>>>>>> 5eaa7ff (docs: upgrade README and add logo)

```powershell
python manage.py migrate
python manage.py check
python manage.py runserver
```

<<<<<<< HEAD
The backend is typically available at `http://127.0.0.1:8000`.

### 3. Start the frontend

Open another terminal:

```powershell
cd frontend
npm install
```

Set the frontend API base URL in the local Vite environment file:
=======
The backend typically runs at `http://127.0.0.1:8000`.

<details>
<summary><b>macOS / Linux commands</b></summary>

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python manage.py migrate
python manage.py runserver
```

</details>

### 3. Start the frontend

In another terminal:

```bash
cd frontend
npm install
```

Add the API address to your local Vite environment file:
>>>>>>> 5eaa7ff (docs: upgrade README and add logo)

```env
VITE_API_BASE_URL=http://127.0.0.1:8000
```

<<<<<<< HEAD
Then start the Vite development server:

```powershell
npm run dev
```

Use the local URL printed by Vite in your terminal.

---

## Environment configuration

Docrift integrates with external services. Configure credentials only in the backend environment or hosting provider's secret manager.

### Backend environment variables

The following names reflect the current deployment configuration. Some are optional depending on the features enabled and the selected local/production profile.

| Variable | Purpose |
|---|---|
| `DJANGO_DEBUG` | Enables or disables Django debug mode. Keep disabled in production. |
| `SECRET_KEY` | Django application secret. |
| `DATABASE_URL` | PostgreSQL connection URL for deployed environments. |
| `DB_SSL_REQUIRE` | Controls database SSL requirement. |
| `DB_CONN_MAX_AGE` | Database connection persistence setting. |
| `STORAGE_BACKEND` | Selects the configured storage backend, e.g. `supabase_s3`. |
| `SUPABASE_S3_ENDPOINT` | Supabase S3-compatible endpoint. |
| `SUPABASE_S3_REGION` | Supabase Storage region. |
| `SUPABASE_S3_ACCESS_KEY_ID` | S3 access key ID. |
| `SUPABASE_S3_SECRET_ACCESS_KEY` | S3 secret access key. |
| `SUPABASE_STORAGE_BUCKET` | Storage bucket name, e.g. `docrift-private`. |
| `EMAIL_TRANSPORT` | Email transport selection, e.g. `brevo_api`. |
| `BREVO_API_KEY` | Brevo REST API key. |
| `DEFAULT_FROM_EMAIL` | Verified sender email address. |
| `DEFAULT_FROM_NAME` | Sender display name. |
| `OPENROUTER_ENABLED` | Enables or disables OpenRouter integration. |
| `OPENROUTER_API_KEY` | OpenRouter API key. |
| `CROSS_SITE_COOKIES` | Enables the deployed cross-site cookie configuration when required. |
| `CORS_ALLOWED_ORIGINS` | Allowed frontend origins. |
| `CSRF_TRUSTED_ORIGINS` | Trusted origins for Django CSRF protection. |

Example values (replace every placeholder with your own values):
=======
Then start the dev server and open the URL Vite prints:

```bash
npm run dev
```

---

## Configuration

> [!CAUTION]
> Never put API keys, S3 secrets, database passwords, or Django `SECRET_KEY` in frontend variables, source code, screenshots, or commits. Anything prefixed with `VITE_` is visible in the browser.

<details>
<summary><b>Backend environment variables</b></summary>

<br />

| Variable | Purpose |
|---|---|
| `DJANGO_DEBUG` | Debug mode. Keep disabled in production |
| `SECRET_KEY` | Django application secret |
| `DATABASE_URL` | PostgreSQL connection URL |
| `DB_SSL_REQUIRE` | Database SSL requirement |
| `DB_CONN_MAX_AGE` | Database connection persistence |
| `STORAGE_BACKEND` | Storage backend, e.g. `supabase_s3` |
| `SUPABASE_S3_ENDPOINT` | S3-compatible endpoint |
| `SUPABASE_S3_REGION` | Storage region |
| `SUPABASE_S3_ACCESS_KEY_ID` | S3 access key ID |
| `SUPABASE_S3_SECRET_ACCESS_KEY` | S3 secret access key |
| `SUPABASE_STORAGE_BUCKET` | Bucket name, e.g. `docrift-private` |
| `EMAIL_TRANSPORT` | Email transport, e.g. `brevo_api` |
| `BREVO_API_KEY` | Brevo REST API key |
| `DEFAULT_FROM_EMAIL` | Verified sender address |
| `DEFAULT_FROM_NAME` | Sender display name |
| `OPENROUTER_ENABLED` | Enables or disables OpenRouter |
| `OPENROUTER_API_KEY` | OpenRouter API key |
| `CROSS_SITE_COOKIES` | Cross-site cookie configuration for deployment |
| `CORS_ALLOWED_ORIGINS` | Allowed frontend origins |
| `CSRF_TRUSTED_ORIGINS` | Trusted origins for CSRF protection |

</details>

<details>
<summary><b>Example backend <code>.env</code></b></summary>
>>>>>>> 5eaa7ff (docs: upgrade README and add logo)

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
BREVO_API_KEY=<brevo-api-key>
DEFAULT_FROM_EMAIL=<verified-sender-email>
DEFAULT_FROM_NAME=Docrift

OPENROUTER_ENABLED=true
OPENROUTER_API_KEY=<openrouter-api-key>
```

<<<<<<< HEAD
**Never** put `BREVO_API_KEY`, `OPENROUTER_API_KEY`, Supabase S3 secrets, database passwords, or Django `SECRET_KEY` in frontend variables, source code, screenshots, or commits. Vite variables prefixed with `VITE_` are exposed to browser code; only public configuration such as the backend base URL belongs there.

### Frontend environment variable
=======
</details>

**Frontend (production):**
>>>>>>> 5eaa7ff (docs: upgrade README and add logo)

```env
VITE_API_BASE_URL=https://docrift-api-jy6v.onrender.com
```

<<<<<<< HEAD
For local development, use the local backend URL instead.

---

## Testing and quality checks

### Backend

```bash
python manage.py check
python -m pytest
```

Run targeted test modules when debugging a specific workflow, for example:
=======
---

## Testing

| Area | Commands |
|---|---|
| Backend | `python manage.py check` and `python -m pytest` |
| Frontend | `npm run typecheck`, `npx vitest run`, `npm run build` |

Run targeted backend tests while debugging:
>>>>>>> 5eaa7ff (docs: upgrade README and add logo)

```bash
python -m pytest tests/test_exports.py tests/test_auth_ownership.py tests/test_health.py -v
```

<<<<<<< HEAD
### Frontend

```bash
npm run typecheck
npx vitest run
npm run build
```

Tests that call external services should mock those services unless a deliberate live integration test is being performed.

---

## Deployment overview

| Layer | Platform / service |
|---|---|
| Frontend | Vercel |
| Backend API | Render Web Service |
| Relational database | Supabase PostgreSQL |
| Document object storage | Supabase S3-compatible Storage |
| AI integration | OpenRouter |
| Transactional email | Brevo HTTPS API |

### Deployment notes

- Configure backend secrets in Render's Environment settings or a linked Environment Group.
- Configure `VITE_API_BASE_URL` in the Vercel project settings.
- Ensure the active Vercel origin is included in the backend CORS and CSRF settings.
- Keep Supabase S3 credentials, database credentials, OpenRouter keys, and Brevo keys on the backend only.
- Confirm the Supabase bucket and S3 credentials are valid before testing uploads and exports.
- Confirm the Brevo sender is verified and the API key is authorized before testing OTP delivery.
- Free-tier AI models and hosting services can have rate limits, cold starts, quotas, or temporary availability interruptions.
=======
Mock external services in tests unless you're deliberately running a live integration test.

---

## Deployment

| Layer | Platform |
|---|---|
| Frontend | Vercel |
| Backend API | Render Web Service |
| Database | Supabase PostgreSQL |
| Object storage | Supabase S3-compatible Storage |
| AI | OpenRouter |
| Email | Brevo HTTPS API |

**Checklist**

- [ ] Backend secrets set in Render's Environment settings or an Environment Group
- [ ] `VITE_API_BASE_URL` set in Vercel project settings
- [ ] Active Vercel origin added to CORS and CSRF settings
- [ ] Supabase bucket and S3 credentials verified
- [ ] Brevo sender verified and API key authorized
- [ ] Free-tier limits and cold starts considered
>>>>>>> 5eaa7ff (docs: upgrade README and add logo)

---

## Troubleshooting

| Symptom | What to check |
|---|---|
<<<<<<< HEAD
| `storage_misconfigured` / `STORAGE_UPLOAD_FAILED` | Check all four `SUPABASE_S3_*` settings, bucket name, region, and generated S3 credentials in the backend environment. |
| Brevo authentication or sender error | Verify the Brevo REST API key, sender verification, and Brevo Authorized IP settings. Do not use an SMTP key for the REST API. |
| OpenRouter HTTP 429 | The selected free model or upstream provider may be rate-limited. Retry later or use only another model verified as free in the application's allowlist. |
| Export download returns `not_authenticated` | Check the authenticated session, cookie settings, CORS credentials, CSRF configuration, and frontend API request flow. |
| Document content update returns HTTP 409 | Inspect the response body and document version/concurrency handling before retrying; do not overwrite newer edits blindly. |
| Health endpoint reports degraded status | Inspect the individual database, queue, storage, and capability checks rather than treating the overall status as a single failure. |

Backend health endpoint: [`/api/health/`](https://docrift-api-jy6v.onrender.com/api/health/).
=======
| `storage_misconfigured` / `STORAGE_UPLOAD_FAILED` | All four `SUPABASE_S3_*` settings, bucket name, region, and S3 credentials |
| Brevo authentication or sender error | REST API key (not an SMTP key), sender verification, Authorized IP settings |
| OpenRouter HTTP 429 | The model may be rate-limited. Retry later or switch to another allowlisted free model |
| Export returns `not_authenticated` | Session, cookie settings, CORS credentials, CSRF configuration |
| Content update returns HTTP 409 | Response body and document version handling. Don't overwrite newer edits blindly |
| Health endpoint reports degraded | Individual database, queue, storage, and capability checks |
>>>>>>> 5eaa7ff (docs: upgrade README and add logo)

---

## Security

<<<<<<< HEAD
- Keep all provider credentials and private storage keys on the server.
- Do not commit `.env` files or real secrets.
- Use verified transactional email senders.
- Keep document and export endpoints authenticated and enforce user ownership.
- Validate uploaded files and handle parsing errors safely.
- Avoid logging document contents, passwords, session cookies, API keys, or other sensitive data.
- Rotate any credential that is accidentally exposed.

## Contributing

Contributions, bug reports, and practical suggestions are welcome.

1. Fork the repository.
2. Create a focused branch: `git checkout -b feat/your-change`.
3. Make the change and add or update tests.
4. Run the relevant backend and frontend checks.
5. Open a pull request describing the change and verification performed.

## License

No license has been specified in this README. Add a `LICENSE` file before describing the project as open source or granting reuse rights.
=======
- Keep provider credentials and storage keys on the server
- Never commit `.env` files or real secrets
- Keep document and export endpoints authenticated, and enforce user ownership
- Validate uploads and handle parsing errors safely
- Don't log document contents, passwords, cookies, or API keys
- Rotate any credential that is accidentally exposed

---

## Contributing

Contributions, bug reports, and suggestions are welcome.

1. Fork the repository
2. Create a branch: `git checkout -b feat/your-change`
3. Make the change and add or update tests
4. Run the backend and frontend checks
5. Open a pull request describing the change and how you verified it

## License

No license has been specified yet. All rights are reserved by the author unless a `LICENSE` file is added.
>>>>>>> 5eaa7ff (docs: upgrade README and add logo)

---

<div align="center">
<<<<<<< HEAD
  <img src="assets/docrift-logo.webp" alt="Docrift" width="72" />
  <p><strong>Docrift</strong> · Better structure. Clearer documents. Smoother workflow.</p>
  <p><a href="https://docrift-frontend-git-main-aarush01.vercel.app/">Open the application</a></p>
=======

<img src="assets/docrift-logo.webp" alt="Docrift" width="72" />

**Docrift** · Better structure. Clearer documents. Smoother workflow.

[Open the application](https://docrift-frontend-git-main-aarush01.vercel.app/) · [Back to top](#top)

>>>>>>> 5eaa7ff (docs: upgrade README and add logo)
</div>
