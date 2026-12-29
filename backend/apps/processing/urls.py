from django.urls import path

from apps.processing.views import (
    DocumentAnalyzeView,
    DocumentCancelProcessingView,
    DocumentProcessingStatusView,
)

urlpatterns = [
    path(
        "documents/<uuid:doc_id>/analyze/",
        DocumentAnalyzeView.as_view(),
        name="document-analyze",
    ),
    path(
        "documents/<uuid:doc_id>/process/",
        DocumentAnalyzeView.as_view(),
        name="document-process",
    ),
    path(
        "documents/<uuid:doc_id>/cancel/",
        DocumentCancelProcessingView.as_view(),
        name="document-cancel",
    ),
    path(
        "documents/<uuid:doc_id>/status/",
        DocumentProcessingStatusView.as_view(),
        name="document-status",
    ),
    path(
        "documents/<uuid:doc_id>/processing-status/",
        DocumentProcessingStatusView.as_view(),
        name="document-processing-status",
    ),
]
