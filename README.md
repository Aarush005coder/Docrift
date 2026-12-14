# DocuPolish

DocuPolish is a privacy-first, zero-paid-API SaaS platform that transforms plain `DOCX` and `TXT` documents into structured, visually rich publications with grounded charts, diagrams, tables, callouts, and managed images.

## Quick Start (Local Development)

### Prerequisites
- Python 3.12+ (verified on 3.13.7)
- Node.js 20+ & npm (verified on v24.11.1 / 11.6.2)
- Optional: [LibreOffice](https://www.libreoffice.org/download/download-libreoffice/) for authoritative PDF export (`LIBREOFFICE_PATH`)
- Optional: [Ollama](https://ollama.com/) for local AI inference

### 1. Environment
Copy `.env.example` to `.env` and adjust paths if needed.

### 2. Backend (Django + Huey Worker)
```powershell
cd C:\DocuPolish\backend
.\.venv\Scripts\Activate.ps1
python manage.py migrate
python manage.py seed_docupolish
python manage.py runserver
```
In a second terminal, run the Huey background worker:
```powershell
cd C:\DocuPolish\backend
.\.venv\Scripts\Activate.ps1
python manage.py run_huey
```

### 3. Frontend (React + Vite)
```powershell
cd C:\DocuPolish\frontend
npm run dev
```
Open `http://localhost:5173`.

## Architecture & Docs
See [docs/PROJECT_PLAN.md](docs/PROJECT_PLAN.md), [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/DATABASE_SCHEMA.md](docs/DATABASE_SCHEMA.md), [docs/API_DESIGN.md](docs/API_DESIGN.md), [docs/SECURITY.md](docs/SECURITY.md), and [docs/TEST_PLAN.md](docs/TEST_PLAN.md).
