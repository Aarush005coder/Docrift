from django.urls import path

from apps.accounts.account_views import (
    AccountDataExportView,
    AccountDeleteView,
    ConvertGuestAccountView,
    GuestSessionCreateView,
)
from apps.accounts.views import (
    LoginView,
    LogoutView,
    MeView,
    PasswordResetView,
    RegisterView,
)

urlpatterns = [
    path("auth/register/", RegisterView.as_view(), name="auth-register"),
    path("auth/login/", LoginView.as_view(), name="auth-login"),
    path("auth/logout/", LogoutView.as_view(), name="auth-logout"),
    path("auth/password-reset/", PasswordResetView.as_view(), name="auth-password-reset"),
    path("auth/me/", MeView.as_view(), name="auth-me"),
    # [V1] Guest mode & GDPR account data controls
    path("auth/guest/", GuestSessionCreateView.as_view(), name="auth-guest"),
    path("auth/convert-guest/", ConvertGuestAccountView.as_view(), name="auth-convert-guest"),
    path("account/export-data/", AccountDataExportView.as_view(), name="account-export-data"),
    path("account/", AccountDeleteView.as_view(), name="account-delete"),
]
