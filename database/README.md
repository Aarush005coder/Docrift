# Database Directory

Django (`backend/apps/*/migrations/`) is the **single source of truth** for all models, schemas, and migrations.

This directory contains only:
- `schema/` — exported human-readable SQLite/PostgreSQL DDL snapshots for reference.
- `diagrams/` — ER diagrams (see also `docs/DATABASE_SCHEMA.md`).
- `scripts/` — local backup, restore, and maintenance scripts.
- `seed_data/` — public sample data and theme preset fixtures.

Do **not** maintain a competing schema definition here.
