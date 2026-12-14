from django.urls import path

from apps.ai.views import AISettingsView, PreferencesSettingsView, UsageSettingsView

urlpatterns = [
    path("settings/ai/", AISettingsView.as_view(), name="settings-ai"),
    path("settings/preferences/", PreferencesSettingsView.as_view(), name="settings-preferences"),
    path("settings/usage/", UsageSettingsView.as_view(), name="settings-usage"),
]
