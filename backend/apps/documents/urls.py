from django.urls import path

from apps.documents.template_views import (
    DocumentHealthReportView,
    TemplateDetailView,
    TemplateListCreateView,
)
from apps.documents.views import (
    DocumentDetailView,
    DocumentDuplicateView,
    DocumentListCreateView,
    DocumentRestoreView,
    DocumentUploadView,
    ThemeListView,
)

urlpatterns = [
    path("documents/", DocumentListCreateView.as_view(), name="document-list-create"),
    path("documents/<uuid:doc_id>/", DocumentDetailView.as_view(), name="document-detail"),
    path("documents/<uuid:doc_id>/upload/", DocumentUploadView.as_view(), name="document-upload"),
    path("documents/<uuid:doc_id>/duplicate/", DocumentDuplicateView.as_view(), name="document-duplicate"),
    path("documents/<uuid:doc_id>/restore/", DocumentRestoreView.as_view(), name="document-restore"),
    path("documents/<uuid:doc_id>/health/", DocumentHealthReportView.as_view(), name="document-health"),
    path("themes/", ThemeListView.as_view(), name="theme-list"),
    path("templates/", TemplateListCreateView.as_view(), name="template-list-create"),
    path("templates/<uuid:template_id>/", TemplateDetailView.as_view(), name="template-detail"),
]
