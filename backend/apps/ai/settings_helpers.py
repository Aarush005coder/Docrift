"""Validation, normalization, and live provider diagnostics helpers for Settings APIs."""

from __future__ import annotations

import re
from typing import Any

import httpx
from django.conf import settings

from apps.accounts.models import (
    default_appearance_settings,
    default_document_defaults,
    default_general_settings,
    default_notification_settings,
)
from providers.ollama import OllamaProvider
from providers.openrouter import MODEL_CAPABILITIES, run_openrouter_diagnostics

_SAFE_HEX_RE = re.compile(r"^#[0-9A-Fa-f]{6}$")
_SAFE_FONT_RE = re.compile(r"^[A-Za-z0-9 _-]{1,64}$")


def _clean_hex(val: Any, fallback: str) -> str:
    s = str(val or "").strip()
    return s.upper() if _SAFE_HEX_RE.match(s) else fallback


def _clean_float(val: Any, lo: float, hi: float, fallback: float) -> float:
    try:
        num = float(val)
        return max(lo, min(hi, round(num, 2)))
    except (TypeError, ValueError):
        return fallback


def _clean_int(val: Any, lo: int, hi: int, fallback: int) -> int:
    try:
        num = int(val)
        return max(lo, min(hi, num))
    except (TypeError, ValueError):
        return fallback


def normalize_general_settings(raw: Any, current: Any = None) -> dict[str, Any]:
    base = default_general_settings()
    if isinstance(current, dict):
        base.update({k: v for k, v in current.items() if k in base})
    if not isinstance(raw, dict):
        return base

    if raw.get("default_language") in ("en", "hi", "es", "fr", "de"):
        base["default_language"] = raw["default_language"]
    if raw.get("default_landing_page") in ("/", "/dashboard", "/templates", "/settings"):
        base["default_landing_page"] = raw["default_landing_page"]
    if raw.get("default_processing_mode") in ("auto", "manual"):
        base["default_processing_mode"] = raw["default_processing_mode"]
    if isinstance(raw.get("autosave_enabled"), bool):
        base["autosave_enabled"] = raw["autosave_enabled"]
    if isinstance(raw.get("confirm_before_delete"), bool):
        base["confirm_before_delete"] = raw["confirm_before_delete"]
    return base


def normalize_document_defaults(raw: Any, current: Any = None) -> dict[str, Any]:
    base = default_document_defaults()
    if isinstance(current, dict):
        base.update({k: v for k, v in current.items() if k in base})
    if not isinstance(raw, dict):
        return base

    if raw.get("page_size") in ("A4", "Letter", "Custom"):
        base["page_size"] = raw["page_size"]
    if raw.get("custom_page_width_mm") is not None:
        base["custom_page_width_mm"] = _clean_int(
            raw.get("custom_page_width_mm"), 100, 450, int(base["custom_page_width_mm"])
        )
    if raw.get("custom_page_height_mm") is not None:
        base["custom_page_height_mm"] = _clean_int(
            raw.get("custom_page_height_mm"), 120, 600, int(base["custom_page_height_mm"])
        )
    if raw.get("page_margins") in ("normal", "standard", "narrow", "moderate", "wide", "custom"):
        base["page_margins"] = raw["page_margins"]
    if isinstance(raw.get("custom_margins_mm"), dict):
        cm = raw["custom_margins_mm"]
        cur_cm = base["custom_margins_mm"]
        base["custom_margins_mm"] = {
            side: _clean_int(cm.get(side), 5, 60, int(cur_cm.get(side, 20)))
            for side in ("top", "bottom", "left", "right")
        }

    for font_key in ("default_font_family", "heading_font_family"):
        if font_key in raw:
            f_str = str(raw[font_key] or "").strip()
            if f_str and _SAFE_FONT_RE.match(f_str):
                base[font_key] = f_str

    if "body_font_size_pt" in raw:
        base["body_font_size_pt"] = _clean_float(raw["body_font_size_pt"], 8.0, 24.0, float(base["body_font_size_pt"]))
    if "line_spacing" in raw:
        base["line_spacing"] = _clean_float(raw["line_spacing"], 1.0, 2.5, float(base["line_spacing"]))
    if "paragraph_spacing_pt" in raw:
        base["paragraph_spacing_pt"] = _clean_float(
            raw["paragraph_spacing_pt"], 0.0, 36.0, float(base["paragraph_spacing_pt"])
        )
    if "heading_spacing_pt" in raw:
        base["heading_spacing_pt"] = _clean_float(
            raw["heading_spacing_pt"], 2.0, 48.0, float(base["heading_spacing_pt"])
        )

    if "heading_color" in raw:
        base["heading_color"] = _clean_hex(raw["heading_color"], str(base["heading_color"]))
    if "default_text_color" in raw:
        base["default_text_color"] = _clean_hex(raw["default_text_color"], str(base["default_text_color"]))

    if raw.get("visual_density") in ("light", "balanced", "rich"):
        base["visual_density"] = raw["visual_density"]

    for bool_key in (
        "auto_add_visuals",
        "auto_insert_illustrations",
        "generate_flowcharts",
        "suggest_comparison_tables",
        "allow_timelines",
        "use_uploaded_images_first",
        "preserve_original_wording",
        "allow_grammar_improvements",
        "allow_text_simplification",
    ):
        if isinstance(raw.get(bool_key), bool):
            base[bool_key] = raw[bool_key]

    # Mandatory factual safeguard: never allow fabricated numerical charts
    base["generate_charts_numeric_only"] = True
    return base


def normalize_appearance_settings(raw: Any, current: Any = None) -> dict[str, Any]:
    base = default_appearance_settings()
    if isinstance(current, dict):
        base.update({k: v for k, v in current.items() if k in base})
    if not isinstance(raw, dict):
        return base

    if raw.get("theme_mode") in ("light", "dark", "system"):
        base["theme_mode"] = raw["theme_mode"]
    if raw.get("layout_density") in ("comfortable", "compact"):
        base["layout_density"] = raw["layout_density"]
    if isinstance(raw.get("sidebar_collapsed_default"), bool):
        base["sidebar_collapsed_default"] = raw["sidebar_collapsed_default"]
    if raw.get("interface_scale") in (90, 100, 110):
        base["interface_scale"] = raw["interface_scale"]
    if isinstance(raw.get("reduced_motion"), bool):
        base["reduced_motion"] = raw["reduced_motion"]
    return base


def normalize_notification_settings(raw: Any, current: Any = None) -> dict[str, Any]:
    base = default_notification_settings()
    if isinstance(current, dict):
        base.update({k: v for k, v in current.items() if k in base})
    if not isinstance(raw, dict):
        return base

    for key in (
        "processing_completed",
        "processing_failed",
        "export_completed",
        "export_failed",
        "autosave_failure",
        "ai_limit_reached",
        "security_alerts",
        "email_notifications_enabled",
    ):
        if isinstance(raw.get(key), bool):
            base[key] = raw[key]

    if not is_real_email_delivery_available():
        base["email_notifications_enabled"] = False
    return base


def is_real_email_delivery_available() -> bool:
    backend = str(getattr(settings, "EMAIL_BACKEND", "") or "")
    return not backend.endswith(("console.EmailBackend", "locmem.EmailBackend", "dummy.EmailBackend"))


def test_ollama_connection(selected_model: str = "") -> dict[str, Any]:
    endpoint = str(getattr(settings, "OLLAMA_BASE_URL", "http://localhost:11434") or "").rstrip("/")
    configured_model = selected_model.strip() or str(getattr(settings, "OLLAMA_MODEL", "") or "").strip()
    if not getattr(settings, "OLLAMA_ENABLED", False):
        return {
            "provider": "ollama",
            "status": "not_configured",
            "reason": "Local Ollama provider is disabled in server configuration (OLLAMA_ENABLED=false).",
            "endpoint": endpoint,
            "installed_models": [],
            "selected_model": configured_model,
        }
    try:
        resp = httpx.get(f"{endpoint}/api/tags", timeout=3.0)
        resp.raise_for_status()
        installed = OllamaProvider().list_installed_models()
        return {
            "provider": "ollama",
            "status": "connected" if installed else "model_unavailable",
            "reason": (
                f"Connected to local Ollama ({len(installed)} installed model(s) ready)."
                if installed
                else "Ollama is reachable, but no local models are installed yet."
            ),
            "endpoint": endpoint,
            "installed_models": installed,
            "selected_model": (
                configured_model if configured_model in installed else (installed[0] if installed else "")
            ),
        }
    except Exception:
        return {
            "provider": "ollama",
            "status": "unavailable",
            "reason": (
                f"Could not reach Ollama at {endpoint}. Start the Ollama desktop service or run `ollama serve`."
            ),
            "endpoint": endpoint,
            "installed_models": [],
            "selected_model": configured_model,
        }


def run_mapped_openrouter_test() -> dict[str, Any]:
    diag = run_openrouter_diagnostics(send_completion=True)
    raw_status = str(diag.get("status") or "")
    reason = str(diag.get("reason") or "")
    error_category = str(diag.get("error_category") or "")
    lower_reason = reason.lower()

    if raw_status == "success":
        mapped = "connected"
    elif "disabled" in lower_reason or ("api key" in lower_reason and "not configured" in lower_reason):
        mapped = "not_configured"
    elif error_category == "INVALID_API_KEY" or "401" in lower_reason:
        mapped = "authentication_failed"
    elif error_category == "PROVIDER_RATE_LIMITED":
        mapped = "provider_rate_limited"
    elif error_category == "OPENROUTER_DAILY_LIMIT_REACHED":
        mapped = "free_limit_reached"
    elif error_category == "OPENROUTER_REQUEST_RATE_LIMITED":
        mapped = "rate_limited"
    elif error_category == "INSUFFICIENT_CREDITS":
        mapped = "insufficient_credits"
    elif error_category == "NETWORK_TIMEOUT":
        mapped = "provider_unavailable"
    elif "pricing" in lower_reason or "paid" in lower_reason or "allowlist" in lower_reason:
        mapped = "pricing_verification_failed"
    elif "429" in lower_reason:
        mapped = "provider_rate_limited"
    else:
        mapped = "model_unavailable"

    return {
        "provider": "openrouter",
        **diag,
        "connection_state": mapped,
    }


def list_allowlisted_openrouter_models(
    nvidia_flag_enabled: bool,
    last_verified_at: Any,
    pricing_verified: bool,
) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    for model_id, caps in MODEL_CAPABILITIES.items():
        requires_nv = bool(caps.get("requires_nvidia_consent"))
        items.append(
            {
                "id": model_id,
                "is_free_verified": model_id.endswith(":free"),
                "requires_nvidia_consent": requires_nv,
                "server_enabled": (not requires_nv) or nvidia_flag_enabled,
                "response_mode": caps.get("response_mode", "json_object"),
                "notes": caps.get("notes", ""),
                "pricing_verified_free": pricing_verified,
                "last_verified_at": last_verified_at.isoformat() if last_verified_at else None,
            }
        )
    return items
