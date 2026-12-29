# Docrift — Enhance with AI Audit Report

## 1. End-to-End Flow Trace

`EnhanceWithAIButton` → entry handler (`HomeUploadPage` / `DashboardPage` / `EditorHeader` / `AIReviewPanel`) → `apiRequest` (`src/services/apiClient.ts`) → `DocumentAIReviewListCreateView` (`backend/apps/ai/review_views.py`) → `dispatch_ai_review_job` (`backend/services/ai_review/engine.py`) → Huey `SqliteHuey` (`huey_queue.sqlite3` / daemon fallback thread) → `OpenRouterProvider` / `call_openrouter_review_json` → TanStack Query polling (`DocumentAIReviewDetailView`) → `AIReviewPanel` (`Suggestions` tab).

## 2. Confirmed Root Causes & Fixes

### Frontend Root Causes
1. **Fragmented entry points with no shared hook/store** (`DashboardPage.tsx:266`, `HomeUploadPage.tsx:289`, `DocumentEditorPage.tsx:1615`):
   - Dashboard and Home handlers navigated to `/documents/:id/editor?ai_review=1`, which opened the right sidebar but left the panel idle instead of running the workflow automatically.
   - `selectedReviewId` lived in local component state rather than a shared Zustand store.
   - **Fix:** Introduce `useAIReviewStore` (`src/store/aiReviewStore.ts`) and shared `useEnhanceWithAI` hook (`src/features/aiReview/useEnhanceWithAI.ts`) used across Dashboard, Home, Editor Header, and `AIReviewPanel`.
2. **Silent save-first failure before starting review** (`DocumentEditorPage.tsx:500`, `676`):
   - `persistContent(...)` caught save/conflict errors internally and returned `null` instead of rejecting/halting `startAIReviewRun`, allowing an AI review to launch against a stale server version when local saves failed.
   - **Fix:** Abort review start with a clear error message whenever saving dirty edits fails (`saved === null`), keeping local edits untouched.
3. **Consent prompt evaluated before availability check** (`DocumentEditorPage.tsx:680`):
   - If the document was empty, extracted cleanly failed, or quota reached `0`, consent could be prompted before blocking reasons were surfaced.
   - **Fix:** Always evaluate `preflight.disabled_reasons` first and stop with plain wording before checking/prompting cloud consent.
4. **Fixed-interval polling & unconditional re-run**:
   - Polling ran every `2000ms` regardless of visibility or backoff, and header button state did not track `Review ready` vs `Review again` vs `Try again`.
   - **Fix:** Exponential-style backoff (`1.5s` → `5s`), pause while tab is hidden, stop on terminal states (`completed`, `partial`, `failed`, `cancelled`), and open existing results without a new API request when up-to-date results exist.
5. **Invisible button icon on primary variant** (`EnhanceWithAIButton.tsx:72`):
   - `<Sparkles className="w-4 h-4 text-light-primary shrink-0" />` hardcoded `--light-primary` (`#3525CD`) on top of a `variant="primary"` background (`#3525CD`), giving **1:1** contrast (completely invisible).
   - **Fix:** Remove hardcoded foreground override and use semantic variant contrast tokens (`text-light-on-primary` on primary, `text-light-primary` / `currentColor` on secondary/tertiary) so icon contrast stays ≥ 3:1 in both Light and Dark modes.
6. **Header button width shifting across states**:
   - **Fix:** Reserve fixed button min-width on compact/header instances and render non-shifting state text (`Enhance with AI`, `Saving…`, `Analyzing…`, `Review ready`, `Review again`, `Try again`).

### Backend Root Causes
1. **Stuck `queued` jobs when standalone Huey consumer is absent** (`config/settings.py:258`):
   - `SqliteHuey(..., immediate=TESTING)` requires `python manage.py run_huey` in a separate process; running `manage.py runserver` alone left reviews in `"queued"`.
   - **Fix:** Keep Huey `@task()` for production workers and add `dispatch_ai_review_job` daemon fallback when Huey is non-immediate and leaves a job unclaimed, **plus** server-side stuck-job timeout reconciliation (`QUEUED > 45s` or `RUNNING > 600s` transitions cleanly to `FAILED` with `"The review hasn't started. Try again in a moment."`, releasing `review_running`).
2. **Unhandled task crash leaving `"running"` lock active**:
   - **Fix:** Wrap `execute_ai_review_job` in a top-level safeguard that records `FAILED` status on unexpected exceptions so no job stays locked in `running`.
3. **Simulated 8-stage checklist vs real backend execution steps** (`apps/ai/models.py`, `services/ai_review/engine.py`):
   - Previously emitted 8 named stages (`Checking Grammar`, `Evaluating Clarity`, etc.) even during a single LLM request.
   - **Fix:** Emit only truthful pipeline stages (`Queued`, `Analyzing section(s)`, `Checking consistency & gaps` when Pass 2 runs, `Checking suggestions`, `Preparing results`) with live backend chunk counts.
4. **Live OpenRouter verification & error text alignment** (`manage.py test_openrouter`):
   - Live `/api/v1/models` succeeded (`HTTP 200`, `google/gemma-4-26b-a4b-it:free` verified `$0.00`), while `POST /api/v1/chat/completions` returned `HTTP 429` upstream rate limit.
   - **Fix:** Align all Section 1.6 plain-language error messages exactly (`quota_reached`, `malformed_output`, `rate_limited`, `model_unavailable`, `auth_failed`, `disabled`, `network_timeout`).

## 3. Running Workers in Development
- Django web server: `cd C:\Docrift\backend && .\.venv\Scripts\python.exe manage.py runserver`
- Dedicated Huey consumer (recommended when testing multi-worker queue execution): `cd C:\Docrift\backend && .\.venv\Scripts\python.exe manage.py run_huey`
- If `run_huey` is not running locally (`HUEY.immediate=False`), `dispatch_ai_review_job` detects unclaimed queued jobs after 0.5s and executes them in an isolated background thread. If a job remains stuck beyond server thresholds, `reconcile_stuck_review_jobs` marks it failed so the user can retry.
