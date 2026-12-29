from django.urls import path

from apps.ai.review_views import (
    DocumentAIReviewCancelView,
    DocumentAIReviewDetailView,
    DocumentAIReviewExportView,
    DocumentAIReviewListCreateView,
    DocumentAIReviewPreflightView,
    DocumentAIReviewResultsView,
    DocumentAIReviewRetryView,
    DocumentAISuggestionBulkView,
    DocumentAISuggestionRegenerateView,
    DocumentAISuggestionUpdateView,
)
from apps.ai.views import (
    AIModelsListView,
    AISettingsView,
    AppearanceSettingsView,
    DocumentDefaultsApplyView,
    DocumentDefaultsResetView,
    DocumentDefaultsSettingsView,
    NotificationsSettingsView,
    OpenRouterDiagnosticView,
    PreferencesResetView,
    PreferencesSettingsView,
    PrivacySettingsView,
    RevokeConsentView,
    UnifiedSettingsView,
    UsageSettingsView,
)

urlpatterns = [
    path(
        "documents/<uuid:doc_id>/ai-review/preflight/",
        DocumentAIReviewPreflightView.as_view(),
        name="document-ai-review-preflight",
    ),
    path(
        "documents/<uuid:doc_id>/ai-review/",
        DocumentAIReviewListCreateView.as_view(),
        name="document-ai-review-list-create",
    ),
    path(
        "documents/<uuid:doc_id>/ai-review/<uuid:review_id>/",
        DocumentAIReviewDetailView.as_view(),
        name="document-ai-review-detail",
    ),
    path(
        "documents/<uuid:doc_id>/ai-review/<uuid:review_id>/results/",
        DocumentAIReviewResultsView.as_view(),
        name="document-ai-review-results",
    ),
    path(
        "documents/<uuid:doc_id>/ai-review/<uuid:review_id>/retry/",
        DocumentAIReviewRetryView.as_view(),
        name="document-ai-review-retry",
    ),
    path(
        "documents/<uuid:doc_id>/ai-review/<uuid:review_id>/export/",
        DocumentAIReviewExportView.as_view(),
        name="document-ai-review-export",
    ),
    path(
        "documents/<uuid:doc_id>/ai-review/<uuid:review_id>/cancel/",
        DocumentAIReviewCancelView.as_view(),
        name="document-ai-review-cancel",
    ),
    path(
        "documents/<uuid:doc_id>/ai-review/<uuid:review_id>/suggestions/bulk/",
        DocumentAISuggestionBulkView.as_view(),
        name="document-ai-suggestion-bulk",
    ),
    path(
        "documents/<uuid:doc_id>/ai-review/<uuid:review_id>/suggestions/<uuid:sid>/",
        DocumentAISuggestionUpdateView.as_view(),
        name="document-ai-suggestion-update",
    ),
    path(
        "documents/<uuid:doc_id>/ai-review/<uuid:review_id>/suggestions/<uuid:sid>/regenerate/",
        DocumentAISuggestionRegenerateView.as_view(),
        name="document-ai-suggestion-regenerate",
    ),
    path("settings/", UnifiedSettingsView.as_view(), name="settings-unified"),
    path("settings/ai/", AISettingsView.as_view(), name="settings-ai"),
    path("settings/ai/test/", OpenRouterDiagnosticView.as_view(), name="settings-ai-test"),
    path("settings/ai/test-connection/", OpenRouterDiagnosticView.as_view(), name="settings-ai-test-connection"),
    path("settings/ai/models/", AIModelsListView.as_view(), name="settings-ai-models"),
    path("settings/ai/usage/", UsageSettingsView.as_view(), name="settings-ai-usage"),
    path("settings/preferences/", PreferencesSettingsView.as_view(), name="settings-preferences"),
    path("settings/preferences/reset/", PreferencesResetView.as_view(), name="settings-preferences-reset"),
    path("settings/document-defaults/", DocumentDefaultsSettingsView.as_view(), name="settings-document-defaults"),
    path(
        "settings/document-defaults/reset/",
        DocumentDefaultsResetView.as_view(),
        name="settings-document-defaults-reset",
    ),
    path(
        "settings/document-defaults/apply/",
        DocumentDefaultsApplyView.as_view(),
        name="settings-document-defaults-apply",
    ),
    path("settings/privacy/", PrivacySettingsView.as_view(), name="settings-privacy"),
    path("settings/privacy/revoke-consent/", RevokeConsentView.as_view(), name="settings-privacy-revoke"),
    path("settings/appearance/", AppearanceSettingsView.as_view(), name="settings-appearance"),
    path("settings/notifications/", NotificationsSettingsView.as_view(), name="settings-notifications"),
    path("settings/usage/", UsageSettingsView.as_view(), name="settings-usage"),
]
