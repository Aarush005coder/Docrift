from django.urls import path

from apps.visuals.suggestions_views import (
    BulkSuggestionsActionView,
    DocumentSuggestionListView,
    SuggestionAcceptView,
    SuggestionFeedbackView,
    SuggestionRegenerateView,
    SuggestionRejectView,
)
from apps.visuals.v1_views import AssetTransformView, BlockConvertVisualView
from apps.visuals.views import (
    AssetDetailView,
    AssetFileStreamView,
    DocumentAssetListUploadView,
    GeneratedVisualSvgView,
)

urlpatterns = [
    path(
        "documents/<uuid:doc_id>/assets/",
        DocumentAssetListUploadView.as_view(),
        name="document-assets",
    ),
    path("assets/<uuid:asset_id>/", AssetDetailView.as_view(), name="asset-detail"),
    path("assets/<uuid:asset_id>/file/", AssetFileStreamView.as_view(), name="asset-file"),
    path("assets/<uuid:asset_id>/transform/", AssetTransformView.as_view(), name="asset-transform"),
    path(
        "documents/<uuid:doc_id>/blocks/<str:block_id>/convert/",
        BlockConvertVisualView.as_view(),
        name="block-convert",
    ),
    path(
        "visuals/<uuid:visual_id>/preview/",
        GeneratedVisualSvgView.as_view(),
        name="generated-visual-preview",
    ),
    path(
        "documents/<uuid:doc_id>/suggestions/",
        DocumentSuggestionListView.as_view(),
        name="document-suggestions",
    ),
    path(
        "documents/<uuid:doc_id>/suggestions/bulk/",
        BulkSuggestionsActionView.as_view(),
        name="document-suggestions-bulk",
    ),
    path(
        "suggestions/<uuid:suggestion_id>/accept/",
        SuggestionAcceptView.as_view(),
        name="suggestion-accept",
    ),
    path(
        "suggestions/<uuid:suggestion_id>/reject/",
        SuggestionRejectView.as_view(),
        name="suggestion-reject",
    ),
    path(
        "suggestions/<uuid:suggestion_id>/regenerate/",
        SuggestionRegenerateView.as_view(),
        name="suggestion-regenerate",
    ),
    path(
        "suggestions/<uuid:suggestion_id>/feedback/",
        SuggestionFeedbackView.as_view(),
        name="suggestion-feedback",
    ),
]
