"""Template Library CRUD, search/filter/sort, recommendations, Brand Kit, custom import/export & apply/revert API."""

from __future__ import annotations

import copy
import re
from typing import Any

from django.db.models import Count, Q
from django.shortcuts import get_object_or_404
from pydantic import ValidationError
from rest_framework import serializers, status
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User, UserPreference
from apps.documents.models import (
    Document,
    Template,
    TemplateFavourite,
    TemplateUsage,
    TemplateVersion,
)
from apps.documents.services import ensure_default_theme
from config.exceptions import DocuPolishError
from config.permissions import IsObjectOwner
from schemas.document import DocumentContentSchema
from schemas.template import HEX_RE, UNSAFE_STR_RE
from services.analysis.health_report import build_document_health_report
from services.templates.applicator import (
    apply_template_to_document,
    build_template_preview_payload,
    create_document_with_template,
    inspect_apply_conflicts,
    revert_template_on_document,
)
from services.templates.catalog import (
    LEGACY_CATEGORY_ALIAS_MAP,
    TEMPLATE_CATEGORIES,
    ensure_builtin_templates_seeded,
    evaluate_template_recommendation,
    normalize_template_config,
)

_DEVANAGARI_RE = re.compile(r"[\u0900-\u097F]")
_FINANCE_RE = re.compile(r"\b(invoice|gst|cgst|sgst|subtotal|quotation|salary|receipt)\b", re.IGNORECASE)


def _get_user_template_prefs(user: User) -> tuple[set[str], dict[str, str], dict[str, Any]]:
    prefs, _ = UserPreference.objects.get_or_create(user=user)
    gen = prefs.general_settings_json if isinstance(prefs.general_settings_json, dict) else {}
    legacy_favs = {str(x) for x in (gen.get("favorite_template_ids") or []) if x}
    db_favs = {str(tid) for tid in TemplateFavourite.objects.filter(user=user).values_list("template_id", flat=True)}
    fav_ids = db_favs | legacy_favs

    recent_map: dict[str, str] = {}
    for item in gen.get("recent_template_uses") or []:
        if isinstance(item, dict) and item.get("template_id"):
            recent_map[str(item["template_id"])] = str(item.get("used_at") or "")
    aud_profile = prefs.audience_profile_json if isinstance(prefs.audience_profile_json, dict) else {}
    return fav_ids, recent_map, aud_profile


def _accessible_template_or_403(request: Request, template_id: str) -> Template:
    ensure_builtin_templates_seeded()
    tpl = get_object_or_404(Template.objects.select_related("theme"), pk=template_id)
    if tpl.owner is not None and tpl.owner != request.user:
        raise DocuPolishError(
            "You do not have permission to access this private template.",
            code="template_forbidden",
            status_code=status.HTTP_403_FORBIDDEN,
        )
    return tpl


def _extract_doc_stats(doc: Document | None) -> dict[str, Any] | None:
    if doc is None:
        return None
    latest = doc.versions.order_by("-version_number").first()
    if not latest or not isinstance(latest.content_json, dict):
        return {
            "word_count": doc.word_count,
            "heading_count": 0,
            "table_count": 0,
            "has_devanagari": False,
            "has_finance_terms": False,
        }
    blocks = latest.content_json.get("blocks") or []
    full_text = " ".join(str(b.get("text") or "") for b in blocks if isinstance(b, dict))
    return {
        "word_count": max(doc.word_count, len(full_text.split())),
        "heading_count": sum(1 for b in blocks if isinstance(b, dict) and b.get("type") == "heading"),
        "table_count": sum(1 for b in blocks if isinstance(b, dict) and b.get("type") == "table"),
        "has_devanagari": bool(_DEVANAGARI_RE.search(full_text)),
        "has_finance_terms": bool(_FINANCE_RE.search(full_text)),
    }


def _serialize_template(
    tpl: Template,
    *,
    user: User,
    fav_ids: set[str],
    aud_profile: dict[str, Any] | None,
    usage_counts: dict[str, int] | None = None,
    doc_stats: dict[str, Any] | None = None,
) -> dict[str, Any]:
    is_rec, score, reason = evaluate_template_recommendation(tpl, aud_profile, doc_stats=doc_stats)
    cfg = tpl.config_json if isinstance(tpl.config_json, dict) else {}
    real_uses = (usage_counts or {}).get(str(tpl.id), getattr(tpl, "real_usage_count", 0) or 0)
    return {
        "id": str(tpl.id),
        "slug": tpl.slug or "",
        "version": tpl.version,
        "schema_version": cfg.get("schemaVersion", 1),
        "name": tpl.name,
        "description": tpl.description,
        "category": tpl.category,
        "document_type": tpl.document_type,
        "audience_type": tpl.audience_type,
        "orientation": tpl.orientation,
        "columns": tpl.columns,
        "ats_friendly": tpl.ats_friendly,
        "is_builtin": tpl.is_builtin,
        "is_owner": tpl.owner_id == user.id,
        "is_favorite": str(tpl.id) in fav_ids,
        "usage_count": int(real_uses),
        "recommendation": {
            "is_recommended": is_rec,
            "score": score,
            "reason": reason,
        },
        "theme_slug": tpl.theme.slug if tpl.theme else "professional",
        "brand_kit_json": tpl.brand_kit_json,
        "config_json": cfg,
        "created_at": tpl.created_at.isoformat(),
        "updated_at": tpl.updated_at.isoformat(),
    }


def _matches_audience_filter(tpl: Template, aud_filter: str) -> bool:
    if not aud_filter:
        return True
    if aud_filter in ("class_1_5", "class_6_8", "class_9_10", "class_11_12"):
        return tpl.category in ("education_teaching", "minimal") or tpl.audience_type == "school"
    if aud_filter in ("college", "college_university"):
        return tpl.category in ("academic", "technical_developer") or tpl.audience_type == "college"
    if aud_filter == "professional":
        return tpl.audience_type == "professional"
    return tpl.audience_type == aud_filter


def _bump_semver(ver: str) -> str:
    parts = [p for p in str(ver or "1.0.0").split(".") if p.isdigit()]
    while len(parts) < 3:
        parts.append("0")
    major, minor, patch = int(parts[0]), int(parts[1]), int(parts[2]) + 1
    return f"{major}.{minor}.{patch}"


class TemplateSerializer(serializers.ModelSerializer[Template]):
    theme_slug = serializers.CharField(source="theme.slug", read_only=True)

    class Meta:
        model = Template
        fields = [
            "id",
            "slug",
            "version",
            "name",
            "description",
            "category",
            "document_type",
            "audience_type",
            "orientation",
            "columns",
            "ats_friendly",
            "is_builtin",
            "theme_slug",
            "brand_kit_json",
            "config_json",
            "created_at",
            "updated_at",
        ]


def _create_custom_template_for_user(user: User, req_data: dict[str, Any]) -> Template:
    name = str(req_data.get("name") or "Custom Template").strip()[:120] or "Custom Template"
    description = str(req_data.get("description") or "")[:255]
    category = str(req_data.get("category") or "professional")[:48]
    document_type = str(req_data.get("document_type") or "general")[:32]
    audience_type = str(req_data.get("audience_type") or "professional")[:32]
    cfg_in = req_data.get("config_json")
    cfg_style = cfg_in.get("document_style") if isinstance(cfg_in, dict) else ""
    style_key = str(req_data.get("style_key") or cfg_style or "professional")
    theme = ensure_default_theme(style_key)

    raw_cfg = dict(cfg_in) if isinstance(cfg_in, dict) else {}
    brand_kit = dict(req_data.get("brand_kit_json") or {})
    if brand_kit.get("accent") and not isinstance(raw_cfg.get("colors"), dict):
        raw_cfg["colors"] = {"accent": brand_kit["accent"], "primary": brand_kit["accent"]}
    if brand_kit.get("header") and not isinstance(raw_cfg.get("header_footer_settings"), dict):
        raw_cfg["header_footer_settings"] = {"header_text": brand_kit["header"], "show_header": True}

    try:
        norm_cfg = normalize_template_config(
            raw_cfg,
            name=name,
            description=description,
            category=category,
            document_type=document_type,
            audience_type=audience_type,
            style_key=theme.style_key,
        )
    except (ValidationError, ValueError) as exc:
        raise DocuPolishError(
            f"Invalid template configuration: {exc}",
            code="invalid_template_config",
            status_code=status.HTTP_400_BAD_REQUEST,
        ) from exc

    layout = norm_cfg.get("layout") or {}
    page = norm_cfg.get("page") or {}
    tpl = Template.objects.create(
        slug=None,
        version="1.0.0",
        owner=user,
        name=name,
        description=description,
        category=str(norm_cfg["category"]),
        document_type=str(norm_cfg.get("documentType") or document_type),
        audience_type=str(norm_cfg.get("audienceType") or audience_type),
        orientation=str(page.get("orientation") or "portrait"),
        columns=int(layout.get("columns") or 1),
        ats_friendly=bool(norm_cfg.get("atsFriendly", False)),
        is_builtin=False,
        theme=theme,
        brand_kit_json={
            "accent": norm_cfg["colors"]["accent"],
            "header": norm_cfg["header"]["content"],
            "footer": norm_cfg["footer"]["content"],
        },
        config_json=norm_cfg,
    )
    TemplateVersion.objects.create(
        template=tpl,
        version=tpl.version,
        schema_version=1,
        config_json=copy.deepcopy(norm_cfg),
        changelog="Initial custom template version",
        created_by=user,
    )
    return tpl


def _patch_custom_template(user: User, tpl: Template, req_data: dict[str, Any]) -> Template:
    if tpl.owner_id != user.id:
        raise DocuPolishError(
            "Only your personal custom templates can be modified directly. Duplicate a built-in template to customize it.",
            code="template_edit_forbidden",
            status_code=status.HTTP_403_FORBIDDEN,
        )

    name = str(req_data.get("name") or tpl.name).strip()[:120] or tpl.name
    description = str(req_data.get("description") if "description" in req_data else tpl.description)[:255]
    category = str(req_data.get("category") or tpl.category)[:48]
    document_type = str(req_data.get("document_type") or tpl.document_type)[:32]
    audience_type = str(req_data.get("audience_type") or tpl.audience_type)[:32]

    merged_cfg = copy.deepcopy(tpl.config_json if isinstance(tpl.config_json, dict) else {})
    if isinstance(req_data.get("config_json"), dict):
        merged_cfg.update(req_data["config_json"])
    style_key = str(req_data.get("style_key") or merged_cfg.get("document_style") or tpl.theme.style_key)
    theme = ensure_default_theme(style_key)
    next_version = _bump_semver(tpl.version)

    try:
        norm_cfg = normalize_template_config(
            merged_cfg,
            name=name,
            description=description,
            category=category,
            document_type=document_type,
            audience_type=audience_type,
            style_key=theme.style_key,
            slug=merged_cfg.get("id") or f"custom-{str(tpl.id)[:8]}",
            version=next_version,
        )
    except (ValidationError, ValueError) as exc:
        raise DocuPolishError(
            f"Invalid template update: {exc}",
            code="invalid_template_config",
            status_code=status.HTTP_400_BAD_REQUEST,
        ) from exc

    layout = norm_cfg.get("layout") or {}
    page = norm_cfg.get("page") or {}
    tpl.version = next_version
    tpl.name = name
    tpl.description = description
    tpl.category = str(norm_cfg["category"])
    tpl.document_type = str(norm_cfg.get("documentType") or document_type)
    tpl.audience_type = str(norm_cfg.get("audienceType") or audience_type)
    tpl.orientation = str(page.get("orientation") or "portrait")
    tpl.columns = int(layout.get("columns") or 1)
    tpl.ats_friendly = bool(norm_cfg.get("atsFriendly", False))
    tpl.theme = theme
    tpl.config_json = norm_cfg
    tpl.brand_kit_json = {
        "accent": norm_cfg["colors"]["accent"],
        "header": norm_cfg["header"]["content"],
        "footer": norm_cfg["footer"]["content"],
    }
    tpl.save()

    TemplateVersion.objects.create(
        template=tpl,
        version=next_version,
        schema_version=1,
        config_json=copy.deepcopy(norm_cfg),
        changelog="Updated custom template configuration",
        created_by=user,
    )
    return tpl


class TemplateListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        ensure_builtin_templates_seeded()
        fav_ids, recent_map, user_aud = _get_user_template_prefs(request.user)

        q = str(request.query_params.get("q") or "").strip().lower()
        category = str(request.query_params.get("category") or "").strip().lower()
        if category and category != "all":
            category = LEGACY_CATEGORY_ALIAS_MAP.get(category, category)
        purpose = str(request.query_params.get("purpose") or "").strip().lower()
        doc_type = str(request.query_params.get("document_type") or "").strip().lower()
        aud_filter = str(request.query_params.get("audience") or "").strip().lower()
        density = str(request.query_params.get("density") or "").strip().lower()
        orientation = str(request.query_params.get("orientation") or "").strip().lower()
        columns_param = str(request.query_params.get("columns") or "").strip()
        ats_param = str(request.query_params.get("ats_friendly") or "").strip().lower()
        style = str(request.query_params.get("style") or "").strip().lower()
        scope = str(request.query_params.get("scope") or "all").strip().lower()
        sort_by = str(request.query_params.get("sort") or "recommended").strip().lower()
        doc_id_param = str(request.query_params.get("document_id") or "").strip()

        doc_stats: dict[str, Any] | None = None
        if doc_id_param:
            doc_obj = Document.objects.filter(pk=doc_id_param, owner=request.user, deleted_at__isnull=True).first()
            doc_stats = _extract_doc_stats(doc_obj)

        qs = (
            Template.objects.filter(Q(owner=request.user) | Q(owner__isnull=True))
            .select_related("theme")
            .annotate(real_usage_count=Count("usages"))
        )
        if scope == "my":
            qs = qs.filter(owner=request.user)

        eval_aud = dict(user_aud)
        if request.query_params.get("rec_audience_type"):
            eval_aud["audience_type"] = str(request.query_params["rec_audience_type"])

        usage_counts: dict[str, int] = {
            str(item["template_id"]): int(item["c"])
            for item in TemplateUsage.objects.values("template_id").annotate(c=Count("id"))
        }

        matched: list[tuple[Template, dict[str, Any]]] = []
        for tpl in qs:
            if scope == "favorites" and str(tpl.id) not in fav_ids:
                continue
            cfg = tpl.config_json if isinstance(tpl.config_json, dict) else {}
            if category and category != "all" and tpl.category != category:
                continue
            if doc_type and tpl.document_type != doc_type:
                continue
            if purpose:
                p_vals = (
                    [str(x).lower() for x in (cfg.get("purpose") or [])]
                    if isinstance(cfg.get("purpose"), list)
                    else [str(cfg.get("purpose") or "").lower()]
                )
                if not any(purpose in pv for pv in p_vals):
                    continue
            if aud_filter and not _matches_audience_filter(tpl, aud_filter):
                continue
            tpl_density = str(cfg.get("visualDensity") or cfg.get("visual_density") or "balanced").lower()
            if density and tpl_density != density:
                continue
            if orientation and tpl.orientation != orientation:
                continue
            if columns_param in ("1", "2") and tpl.columns != int(columns_param):
                continue
            if ats_param in ("true", "1") and not tpl.ats_friendly:
                continue
            tpl_style = str(cfg.get("document_style") or (tpl.theme.style_key if tpl.theme else "")).lower()
            if style and tpl_style != style:
                continue
            if q:
                haystack = " ".join(
                    [
                        tpl.name,
                        tpl.description,
                        tpl.category.replace("_", " "),
                        str(cfg.get("purpose") or ""),
                        str((cfg.get("layout") or {}).get("archetype") or ""),
                        str(cfg.get("recommendedAudienceLabel") or ""),
                    ]
                ).lower()
                if q not in haystack:
                    continue
            matched.append(
                (
                    tpl,
                    _serialize_template(
                        tpl,
                        user=request.user,
                        fav_ids=fav_ids,
                        aud_profile=eval_aud,
                        usage_counts=usage_counts,
                        doc_stats=doc_stats,
                    ),
                )
            )

        if sort_by in ("alphabetical", "a_z"):
            matched.sort(key=lambda item: item[0].name.lower())
        elif sort_by == "z_a":
            matched.sort(key=lambda item: item[0].name.lower(), reverse=True)
        elif sort_by == "recent_added":
            matched.sort(key=lambda item: item[0].created_at, reverse=True)
        elif sort_by == "most_used":
            matched.sort(key=lambda item: (item[1]["usage_count"], item[1]["recommendation"]["score"]), reverse=True)
        elif sort_by == "recent_used":
            matched.sort(key=lambda item: recent_map.get(str(item[0].id), ""), reverse=True)
        elif sort_by == "favorites":
            matched.sort(
                key=lambda item: (1 if item[1]["is_favorite"] else 0, item[1]["recommendation"]["score"]),
                reverse=True,
            )
        else:
            matched.sort(
                key=lambda item: (
                    1 if item[1]["recommendation"]["is_recommended"] else 0,
                    item[1]["recommendation"]["score"],
                    1 if item[0].owner_id == request.user.id else 0,
                ),
                reverse=True,
            )

        total_count = len(matched)
        page_param = request.query_params.get("page")
        page_size_param = request.query_params.get("page_size")
        if page_param or page_size_param:
            page_num = max(1, int(page_param or 1))
            page_size = max(1, min(200, int(page_size_param or 36)))
            start = (page_num - 1) * page_size
            sliced = matched[start : start + page_size]
            results = [payload for _, payload in sliced]
            return Response(
                {
                    "count": total_count,
                    "page": page_num,
                    "page_size": page_size,
                    "has_more": (start + page_size) < total_count,
                    "results": results,
                }
            )

        results = [payload for _, payload in matched]
        return Response({"count": total_count, "results": results})

    def post(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        req_data = request.data if isinstance(request.data, dict) else {}
        tpl = _create_custom_template_for_user(request.user, req_data)
        fav_ids, _, user_aud = _get_user_template_prefs(request.user)
        return Response(
            {"template": _serialize_template(tpl, user=request.user, fav_ids=fav_ids, aud_profile=user_aud)},
            status=status.HTTP_201_CREATED,
        )


class TemplateDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request, template_id: str) -> Response:
        assert isinstance(request.user, User)
        tpl = _accessible_template_or_403(request, template_id)
        fav_ids, _, user_aud = _get_user_template_prefs(request.user)
        versions = [
            {
                "id": str(v.id),
                "version": v.version,
                "schema_version": v.schema_version,
                "created_at": v.created_at.isoformat(),
            }
            for v in tpl.versions.all()[:10]
        ]
        payload = _serialize_template(tpl, user=request.user, fav_ids=fav_ids, aud_profile=user_aud)
        payload["versions"] = versions
        return Response({"template": payload})

    def patch(self, request: Request, template_id: str) -> Response:
        assert isinstance(request.user, User)
        tpl = _accessible_template_or_403(request, template_id)
        req_data = request.data if isinstance(request.data, dict) else {}
        tpl = _patch_custom_template(request.user, tpl, req_data)
        fav_ids, _, user_aud = _get_user_template_prefs(request.user)
        return Response(
            {"template": _serialize_template(tpl, user=request.user, fav_ids=fav_ids, aud_profile=user_aud)}
        )

    def delete(self, request: Request, template_id: str) -> Response:
        assert isinstance(request.user, User)
        tpl = _accessible_template_or_403(request, template_id)
        if tpl.owner_id != request.user.id:
            raise DocuPolishError(
                "Only custom templates you own can be deleted.",
                code="template_delete_forbidden",
                status_code=status.HTTP_403_FORBIDDEN,
            )
        tpl.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class TemplateCustomListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        fav_ids, _, user_aud = _get_user_template_prefs(request.user)
        qs = Template.objects.filter(owner=request.user).select_related("theme")
        results = [_serialize_template(t, user=request.user, fav_ids=fav_ids, aud_profile=user_aud) for t in qs]
        return Response({"count": len(results), "results": results})

    def post(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        req_data = request.data if isinstance(request.data, dict) else {}
        tpl = _create_custom_template_for_user(request.user, req_data)
        fav_ids, _, user_aud = _get_user_template_prefs(request.user)
        return Response(
            {"template": _serialize_template(tpl, user=request.user, fav_ids=fav_ids, aud_profile=user_aud)},
            status=status.HTTP_201_CREATED,
        )


class TemplateCustomDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def patch(self, request: Request, template_id: str) -> Response:
        assert isinstance(request.user, User)
        tpl = _accessible_template_or_403(request, template_id)
        req_data = request.data if isinstance(request.data, dict) else {}
        tpl = _patch_custom_template(request.user, tpl, req_data)
        fav_ids, _, user_aud = _get_user_template_prefs(request.user)
        return Response(
            {"template": _serialize_template(tpl, user=request.user, fav_ids=fav_ids, aud_profile=user_aud)}
        )

    def delete(self, request: Request, template_id: str) -> Response:
        assert isinstance(request.user, User)
        tpl = _accessible_template_or_403(request, template_id)
        if tpl.owner_id != request.user.id:
            raise DocuPolishError(
                "Only custom templates you own can be deleted.",
                code="template_delete_forbidden",
                status_code=status.HTTP_403_FORBIDDEN,
            )
        tpl.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class TemplateDuplicateView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request: Request, template_id: str) -> Response:
        assert isinstance(request.user, User)
        src = _accessible_template_or_403(request, template_id)
        custom_name = (
            str(request.data.get("name") or "").strip()[:120] if isinstance(request.data, dict) else ""
        ) or f"{src.name} (Copy)"[:120]
        cfg = copy.deepcopy(src.config_json if isinstance(src.config_json, dict) else {})
        cfg["name"] = custom_name
        cfg["slug"] = ""
        clone = Template.objects.create(
            slug=None,
            version="1.0.0",
            owner=request.user,
            name=custom_name,
            description=src.description,
            category=src.category,
            document_type=src.document_type,
            audience_type=src.audience_type,
            orientation=src.orientation,
            columns=src.columns,
            ats_friendly=src.ats_friendly,
            is_builtin=False,
            theme=src.theme,
            brand_kit_json=copy.deepcopy(src.brand_kit_json),
            config_json=cfg,
        )
        TemplateVersion.objects.create(
            template=clone,
            version="1.0.0",
            schema_version=1,
            config_json=copy.deepcopy(cfg),
            changelog=f"Duplicated from {src.name}",
            created_by=request.user,
        )
        fav_ids, _, user_aud = _get_user_template_prefs(request.user)
        return Response(
            {"template": _serialize_template(clone, user=request.user, fav_ids=fav_ids, aud_profile=user_aud)},
            status=status.HTTP_201_CREATED,
        )


class TemplateFavoriteView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request: Request, template_id: str) -> Response:
        assert isinstance(request.user, User)
        tpl = _accessible_template_or_403(request, template_id)
        prefs, _ = UserPreference.objects.get_or_create(user=request.user)
        gen = dict(prefs.general_settings_json or {})
        fav_list = [str(x) for x in (gen.get("favorite_template_ids") or []) if x]
        tid = str(tpl.id)

        existing = TemplateFavourite.objects.filter(user=request.user, template=tpl).first()
        if existing or tid in fav_list:
            if existing:
                existing.delete()
            fav_list = [x for x in fav_list if x != tid]
            is_fav = False
        else:
            TemplateFavourite.objects.create(user=request.user, template=tpl)
            fav_list.append(tid)
            is_fav = True

        gen["favorite_template_ids"] = fav_list
        prefs.general_settings_json = gen
        prefs.save(update_fields=["general_settings_json", "updated_at"])
        return Response({"template_id": tid, "is_favorite": is_fav})


class TemplateCategoriesView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        ensure_builtin_templates_seeded()
        qs = Template.objects.filter(Q(owner=request.user) | Q(owner__isnull=True))
        counts: dict[str, int] = {}
        for cat in qs.values_list("category", flat=True):
            counts[cat] = counts.get(cat, 0) + 1
        categories = [{"key": "all", "label": "All Templates", "count": qs.count()}] + [
            {**cat, "count": counts.get(cat["key"], 0)} for cat in TEMPLATE_CATEGORIES
        ]
        return Response({"categories": categories})


class TemplateRecommendedView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        ensure_builtin_templates_seeded()
        fav_ids, _, user_aud = _get_user_template_prefs(request.user)
        doc_id = str(request.query_params.get("document_id") or "").strip()
        doc_stats: dict[str, Any] | None = None
        if doc_id:
            doc_obj = Document.objects.filter(pk=doc_id, owner=request.user, deleted_at__isnull=True).first()
            doc_stats = _extract_doc_stats(doc_obj)

        qs = Template.objects.filter(Q(owner=request.user) | Q(owner__isnull=True)).select_related("theme")
        scored = [
            _serialize_template(t, user=request.user, fav_ids=fav_ids, aud_profile=user_aud, doc_stats=doc_stats)
            for t in qs
        ]
        recommended = [x for x in scored if x["recommendation"]["is_recommended"]]
        recommended.sort(key=lambda x: x["recommendation"]["score"], reverse=True)
        return Response({"results": recommended[:12]})


class TemplatePreviewView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request, template_id: str) -> Response:
        assert isinstance(request.user, User)
        tpl = _accessible_template_or_403(request, template_id)
        doc_id = str(request.query_params.get("document_id") or "").strip()
        doc_obj: Document | None = None
        if doc_id:
            doc_obj = Document.objects.filter(pk=doc_id, owner=request.user, deleted_at__isnull=True).first()
        return Response(build_template_preview_payload(tpl, doc=doc_obj))


class TemplateFavoritesListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        ensure_builtin_templates_seeded()
        fav_ids, _, user_aud = _get_user_template_prefs(request.user)
        qs = Template.objects.filter(
            Q(owner=request.user) | Q(owner__isnull=True),
            pk__in=list(fav_ids),
        ).select_related("theme")
        results = [_serialize_template(t, user=request.user, fav_ids=fav_ids, aud_profile=user_aud) for t in qs]
        return Response({"count": len(results), "results": results})


class TemplateMyListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        ensure_builtin_templates_seeded()
        fav_ids, recent_map, user_aud = _get_user_template_prefs(request.user)

        created = [
            _serialize_template(t, user=request.user, fav_ids=fav_ids, aud_profile=user_aud)
            for t in Template.objects.filter(owner=request.user).select_related("theme")
        ]
        favorites = [
            _serialize_template(t, user=request.user, fav_ids=fav_ids, aud_profile=user_aud)
            for t in Template.objects.filter(
                Q(owner=request.user) | Q(owner__isnull=True),
                pk__in=list(fav_ids),
            ).select_related("theme")
        ]
        recent_qs = Template.objects.filter(
            Q(owner=request.user) | Q(owner__isnull=True),
            pk__in=list(recent_map.keys()),
        ).select_related("theme")
        recent_items = [
            _serialize_template(t, user=request.user, fav_ids=fav_ids, aud_profile=user_aud) for t in recent_qs
        ]
        recent_items.sort(key=lambda item: recent_map.get(item["id"], ""), reverse=True)

        return Response(
            {
                "created": created,
                "favorites": favorites,
                "recently_used": recent_items,
            }
        )


class TemplateUseNewDocumentView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request: Request, template_id: str) -> Response:
        assert isinstance(request.user, User)
        tpl = _accessible_template_or_403(request, template_id)
        req_data = request.data if isinstance(request.data, dict) else {}
        doc = create_document_with_template(
            request.user,
            tpl,
            title=str(req_data.get("title") or "")[:255],
            text_content=str(req_data.get("text_content") or ""),
            use_sample=bool(req_data.get("use_sample", False)),
            smart_fields=req_data.get("smart_fields") if isinstance(req_data.get("smart_fields"), dict) else None,
        )
        return Response(
            {"document_id": str(doc.id), "title": doc.title},
            status=status.HTTP_201_CREATED,
        )


class DocumentTemplateView(APIView):
    permission_classes = [IsAuthenticated, IsObjectOwner]

    def get(self, request: Request, doc_id: str) -> Response:
        doc = get_object_or_404(Document, pk=doc_id, deleted_at__isnull=True)
        self.check_object_permissions(request, doc)
        applied = (doc.preferences_json or {}).get("applied_template")
        can_revert = isinstance((doc.preferences_json or {}).get("previous_template_snapshot"), dict)
        return Response({"document_id": str(doc.id), "applied_template": applied, "can_revert": can_revert})


class DocumentApplyTemplateView(APIView):
    permission_classes = [IsAuthenticated, IsObjectOwner]

    def post(self, request: Request, doc_id: str) -> Response:
        assert isinstance(request.user, User)
        doc = get_object_or_404(Document, pk=doc_id, deleted_at__isnull=True)
        self.check_object_permissions(request, doc)
        req_data = request.data if isinstance(request.data, dict) else {}

        tpl_id = str(req_data.get("template_id") or "")
        if not tpl_id:
            raise DocuPolishError("template_id is required.", code="missing_template_id")
        tpl = _accessible_template_or_403(request, tpl_id)

        mode = str(req_data.get("mode") or "keep_manual").lower()
        latest = doc.versions.order_by("-version_number").first()
        if mode == "check":
            return Response(inspect_apply_conflicts(doc, latest))

        selected_sections = req_data.get("selected_sections")
        if mode == "selected" and not isinstance(selected_sections, list):
            selected_sections = ["typography", "colors"]

        outcome = apply_template_to_document(
            doc,
            request.user,
            tpl,
            mode=mode if mode in ("keep_manual", "reset", "selected", "all") else "keep_manual",
            selected_sections=[str(s) for s in selected_sections] if selected_sections else None,
            smart_fields=req_data.get("smart_fields") if isinstance(req_data.get("smart_fields"), dict) else None,
        )
        return Response(outcome)


class DocumentRevertTemplateView(APIView):
    permission_classes = [IsAuthenticated, IsObjectOwner]

    def post(self, request: Request, doc_id: str) -> Response:
        assert isinstance(request.user, User)
        doc = get_object_or_404(Document, pk=doc_id, deleted_at__isnull=True)
        self.check_object_permissions(request, doc)
        return Response(revert_template_on_document(doc, request.user))


class SaveDocumentAsTemplateView(APIView):
    """Save a document's styling/formatting & placeholders as a private custom template (never body text or images)."""

    permission_classes = [IsAuthenticated, IsObjectOwner]

    def post(self, request: Request, doc_id: str) -> Response:
        assert isinstance(request.user, User)
        doc = get_object_or_404(Document, pk=doc_id, deleted_at__isnull=True)
        self.check_object_permissions(request, doc)
        req_data = request.data if isinstance(request.data, dict) else {}

        prefs = doc.preferences_json if isinstance(doc.preferences_json, dict) else {}
        fmt = dict(prefs.get("formatting_settings") or {})
        name = str(req_data.get("name") or f"{doc.title} Style").strip()[:120]
        description = str(req_data.get("description") or f"Saved formatting layout derived from {doc.title}")[:255]

        payload = {
            "name": name,
            "description": description,
            "category": str(req_data.get("category") or "professional"),
            "document_type": str(req_data.get("document_type") or "general"),
            "audience_type": str(req_data.get("audience_type") or "professional"),
            "config_json": {
                "document_style": fmt.get("style", "professional"),
                "page_size": "A4",
                "orientation": fmt.get("orientation", "portrait"),
                "layout": {
                    "archetype": fmt.get("layout_archetype", "single-column"),
                    "titleBlock": fmt.get("title_block_style", "left-rule"),
                    "columns": int(fmt.get("columns") or 1),
                },
                "typography": {
                    "default_font": fmt.get("default_font_family", "Noto Sans"),
                    "heading_font": fmt.get("heading_font_family", "Noto Sans"),
                    "body_font_pt": fmt.get("body_font_size_pt", 10.5),
                    "line_spacing": fmt.get("default_line_height", 1.45),
                },
                "heading_styles": fmt.get("heading_styles") or {},
                "colors": {
                    "accent": fmt.get("accent_color", "#3525CD"),
                    "primary": fmt.get("primary_color", "#3525CD"),
                    "heading": fmt.get("heading_color", "#1B1B24"),
                    "table_header": fmt.get("table_header_color", "#F5F2FF"),
                    "callout_bg": fmt.get("callout_color", "#F5F2FF"),
                    "paper_bg": fmt.get("page_background_color", "#FFFFFF"),
                },
                "header": {
                    "enabled": bool(fmt.get("show_header", True)),
                    "content": "{{title}}",
                    "alignment": fmt.get("header_alignment", "right"),
                },
                "footer": {
                    "enabled": bool(fmt.get("show_footer", True)),
                    "content": "{{author}} · {{page}} / {{pages}}",
                    "differentFirstPage": bool(fmt.get("different_first_page", True)),
                    "placement": fmt.get("page_number_placement", "right"),
                },
            },
        }
        tpl = _create_custom_template_for_user(request.user, payload)
        fav_ids, _, user_aud = _get_user_template_prefs(request.user)
        return Response(
            {"template": _serialize_template(tpl, user=request.user, fav_ids=fav_ids, aud_profile=user_aud)},
            status=status.HTTP_201_CREATED,
        )


class TemplateJsonImportView(APIView):
    """Strictly validate and import a standalone JSON template configuration."""

    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        req_data = request.data if isinstance(request.data, dict) else {}
        cfg_payload = req_data.get("template") if isinstance(req_data.get("template"), dict) else req_data
        if not isinstance(cfg_payload, dict) or not cfg_payload:
            raise DocuPolishError("Expected a valid template JSON payload.", code="invalid_import_payload")

        tpl = _create_custom_template_for_user(
            request.user,
            {
                "name": cfg_payload.get("name") or "Imported Template",
                "description": cfg_payload.get("description") or "",
                "category": cfg_payload.get("category") or "professional",
                "document_type": cfg_payload.get("documentType") or "general",
                "audience_type": cfg_payload.get("audienceType") or "professional",
                "config_json": cfg_payload,
            },
        )
        fav_ids, _, user_aud = _get_user_template_prefs(request.user)
        return Response(
            {"template": _serialize_template(tpl, user=request.user, fav_ids=fav_ids, aud_profile=user_aud)},
            status=status.HTTP_201_CREATED,
        )


class TemplateJsonExportView(APIView):
    """Export an accessible template as portable v1 schema JSON."""

    permission_classes = [IsAuthenticated]

    def get(self, request: Request, template_id: str) -> Response:
        tpl = _accessible_template_or_403(request, template_id)
        cfg = tpl.config_json if isinstance(tpl.config_json, dict) else {}
        export_keys = (
            "schemaVersion",
            "id",
            "version",
            "name",
            "description",
            "category",
            "purpose",
            "page",
            "layout",
            "tokens",
            "styles",
            "header",
            "footer",
            "blocks",
            "fields",
            "exportFallbacks",
        )
        portable = {k: cfg[k] for k in export_keys if k in cfg}
        return Response(portable)


class BrandKitView(APIView):
    """Read and persist per-user Brand Kit (logo data URL/SVG-free metadata, colours, fonts, organisation)."""

    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        prefs, _ = UserPreference.objects.get_or_create(user=request.user)
        return Response({"brand_kit": prefs.brand_kit_json or {}})

    def put(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        prefs, _ = UserPreference.objects.get_or_create(user=request.user)
        data = request.data if isinstance(request.data, dict) else {}
        kit_in = data.get("brand_kit") if isinstance(data.get("brand_kit"), dict) else data

        cleaned: dict[str, Any] = {}
        for text_key in ("organisation", "author", "tagline", "heading_font", "body_font"):
            val = str(kit_in.get(text_key) or "").strip()[:120]
            if UNSAFE_STR_RE.search(val):
                raise DocuPolishError(f"Unsafe content rejected in '{text_key}'.", code="invalid_brand_kit")
            cleaned[text_key] = val

        for color_key, default_hex in (("accent", "#3525CD"), ("heading", "#1B1B24"), ("muted", "#59636E")):
            c_val = str(kit_in.get(color_key) or default_hex).strip()
            if not HEX_RE.match(c_val):
                raise DocuPolishError(f"Invalid hex color for '{color_key}'.", code="invalid_brand_kit")
            cleaned[color_key] = c_val.upper()

        logo_url = str(kit_in.get("logo_data_url") or "").strip()
        if logo_url:
            if not logo_url.startswith(
                ("data:image/png;base64,", "data:image/jpeg;base64,", "data:image/webp;base64,")
            ):
                raise DocuPolishError(
                    "Brand logo must be a PNG, JPEG, or WebP data URI (no remote URLs or SVG scripts).",
                    code="invalid_brand_logo",
                )
            if len(logo_url) > 512_000:
                raise DocuPolishError("Brand logo image exceeds 500 KB limit.", code="logo_too_large")
        cleaned["logo_data_url"] = logo_url

        prefs.brand_kit_json = cleaned
        prefs.save(update_fields=["brand_kit_json", "updated_at"])
        return Response({"brand_kit": prefs.brand_kit_json})


class DocumentHealthReportView(APIView):
    """[V1] Rule-based document health & readability check."""

    permission_classes = [IsAuthenticated, IsObjectOwner]

    def get(self, request: Request, doc_id: str) -> Response:
        doc = get_object_or_404(Document, pk=doc_id, deleted_at__isnull=True)
        self.check_object_permissions(request, doc)
        latest = doc.versions.order_by("-version_number").first()
        if not latest:
            return Response({"word_count": 0, "issue_count": 0, "issues": []})
        parsed = DocumentContentSchema.model_validate(latest.content_json)
        return Response(build_document_health_report(parsed.blocks))
