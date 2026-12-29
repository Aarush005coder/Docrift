from django.urls import path

from apps.accounts.account_views import (
    AccountDataExportView,
    AccountDeleteView,
    ConvertGuestAccountView,
    GuestSessionCreateView,
)
from apps.accounts.settings_views import (
    ChangePasswordView,
    ClearTempFilesView,
    DataUsageSettingsView,
    DeleteDocumentsView,
    LogoutAllSessionsView,
    ProfileAvatarView,
    ProfileSettingsView,
)
from apps.accounts.views import (
    CsrfTokenView,
    LoginView,
    LogoutView,
    MeView,
    PasswordResetView,
    RegisterView,
    ResendOTPView,
    ResetPasswordConfirmView,
    SendOTPView,
    VerifyOTPView,
)

urlpatterns = [
    path("auth/register/", RegisterView.as_view(), name="auth-register"),
    path("auth/send-otp/", SendOTPView.as_view(), name="auth-send-otp"),
    path("auth/verify-otp/", VerifyOTPView.as_view(), name="auth-verify-otp"),
    path("auth/resend-otp/", ResendOTPView.as_view(), name="auth-resend-otp"),
    path("auth/login/", LoginView.as_view(), name="auth-login"),
    path("auth/logout/", LogoutView.as_view(), name="auth-logout"),
    path("auth/forgot-password/", PasswordResetView.as_view(), name="auth-forgot-password"),
    path("auth/reset-password/", ResetPasswordConfirmView.as_view(), name="auth-reset-password"),
    path("auth/password-reset/", PasswordResetView.as_view(), name="auth-password-reset"),
    path("auth/me/", MeView.as_view(), name="auth-me"),
    path("auth/csrf/", CsrfTokenView.as_view(), name="auth-csrf"),
    # [V1] Guest mode & GDPR account data controls
    path("auth/guest/", GuestSessionCreateView.as_view(), name="auth-guest"),
    path("auth/convert-guest/", ConvertGuestAccountView.as_view(), name="auth-convert-guest"),
    path("account/export-data/", AccountDataExportView.as_view(), name="account-export-data"),
    path("account/", AccountDeleteView.as_view(), name="account-delete"),
    # Settings control center: profile, security & data management
    path("settings/profile/", ProfileSettingsView.as_view(), name="settings-profile"),
    path("settings/profile/avatar/", ProfileAvatarView.as_view(), name="settings-profile-avatar"),
    path("settings/change-password/", ChangePasswordView.as_view(), name="settings-change-password"),
    path("settings/logout-all/", LogoutAllSessionsView.as_view(), name="settings-logout-all"),
    path("settings/data-usage/", DataUsageSettingsView.as_view(), name="settings-data-usage"),
    path("settings/clear-temp/", ClearTempFilesView.as_view(), name="settings-clear-temp"),
    path("settings/documents/delete/", DeleteDocumentsView.as_view(), name="settings-documents-delete"),
    path("settings/export-data/", AccountDataExportView.as_view(), name="settings-export-data"),
    path("settings/account/", AccountDeleteView.as_view(), name="settings-account-delete"),
]
