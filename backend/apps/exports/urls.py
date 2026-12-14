from django.urls import path

from apps.exports.views import (
    DocumentExportChecklistView,
    DocumentExportCreateListView,
    ExportDownloadView,
    ExportStatusView,
)

urlpatterns = [
    path(
        "documents/<uuid:doc_id>/export/",
        DocumentExportCreateListView.as_view(),
        name="document-export",
    ),
    path(
        "documents/<uuid:doc_id>/export/checklist/",
        DocumentExportChecklistView.as_view(),
        name="document-export-checklist",
    ),
    path(
        "documents/<uuid:doc_id>/exports/",
        DocumentExportCreateListView.as_view(),
        name="document-export-history",
    ),
    path(
        "exports/<uuid:export_id>/status/",
        ExportStatusView.as_view(),
        name="export-status",
    ),
    path(
        "exports/<uuid:export_id>/download/",
        ExportDownloadView.as_view(),
        name="export-download",
    ),
]
