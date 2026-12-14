from django.urls import path

from apps.editor.views import (
    DocumentBlockCreateView,
    DocumentBlockDetailView,
    DocumentContentView,
    DocumentVersionRestoreView,
    DocumentVersionsListView,
)

urlpatterns = [
    path(
        "documents/<uuid:doc_id>/content/",
        DocumentContentView.as_view(),
        name="document-content",
    ),
    path(
        "documents/<uuid:doc_id>/blocks/",
        DocumentBlockCreateView.as_view(),
        name="document-blocks",
    ),
    path(
        "documents/<uuid:doc_id>/blocks/<str:block_id>/",
        DocumentBlockDetailView.as_view(),
        name="document-block-detail",
    ),
    path(
        "documents/<uuid:doc_id>/versions/",
        DocumentVersionsListView.as_view(),
        name="document-versions",
    ),
    path(
        "documents/<uuid:doc_id>/versions/<uuid:version_id>/restore/",
        DocumentVersionRestoreView.as_view(),
        name="document-version-restore",
    ),
]
