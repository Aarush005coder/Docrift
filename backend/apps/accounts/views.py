"""Accounts serializers and API views (register, login, logout, password reset, me)."""

from __future__ import annotations

from django.contrib.auth import authenticate, login, logout
from django.contrib.auth.forms import PasswordResetForm
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.middleware.csrf import get_token
from rest_framework import serializers, status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import ConsentRecord, User, UserPreference
from config.exceptions import DocuPolishError


class UserPreferenceSerializer(serializers.ModelSerializer[UserPreference]):
    class Meta:
        model = UserPreference
        fields = [
            "default_style",
            "default_audience",
            "default_density",
            "default_page_size",
            "allowed_visual_types",
            "ai_mode",
            "ui_theme",
            "onboarding_completed",
        ]


class UserSerializer(serializers.ModelSerializer[User]):
    preferences = serializers.SerializerMethodField()
    cloud_consent_granted = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            "id",
            "email",
            "full_name",
            "is_guest",
            "date_joined",
            "preferences",
            "cloud_consent_granted",
        ]

    def get_preferences(self, obj: User) -> dict[str, object]:
        prefs, _ = UserPreference.objects.get_or_create(user=obj)
        return dict(UserPreferenceSerializer(prefs).data)

    def get_cloud_consent_granted(self, obj: User) -> bool:
        latest = (
            ConsentRecord.objects.filter(user=obj, consent_type="cloud_ai_processing").order_by("-granted_at").first()
        )
        return bool(latest and latest.granted and latest.revoked_at is None)


class RegisterSerializer(serializers.Serializer[dict[str, str]]):
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True, min_length=10)
    full_name = serializers.CharField(max_length=150, required=False, allow_blank=True)

    def validate_email(self, value: str) -> str:
        normalized = value.strip().lower()
        if User.objects.filter(email=normalized).exists():
            raise serializers.ValidationError("An account with this email already exists.")
        return normalized

    def validate_password(self, value: str) -> str:
        try:
            validate_password(value)
        except ValidationError as exc:
            raise serializers.ValidationError(list(exc.messages)) from exc
        return value


class LoginSerializer(serializers.Serializer[dict[str, str]]):
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True)


class PasswordResetRequestSerializer(serializers.Serializer[dict[str, str]]):
    email = serializers.EmailField()


class RegisterView(APIView):
    permission_classes = [AllowAny]
    throttle_scope = "auth_register"

    def post(self, request: Request) -> Response:
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        user = User.objects.create_user(
            email=data["email"],
            password=data["password"],
            full_name=data.get("full_name", "").strip(),
        )
        UserPreference.objects.get_or_create(user=user)
        login(request, user)
        get_token(request)
        return Response({"user": UserSerializer(user).data}, status=status.HTTP_201_CREATED)


class LoginView(APIView):
    permission_classes = [AllowAny]
    throttle_scope = "auth_login"

    def post(self, request: Request) -> Response:
        serializer = LoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = serializer.validated_data["email"].strip().lower()
        password = serializer.validated_data["password"]
        user = authenticate(request._request, username=email, password=password)
        if user is None or not user.is_active:
            raise DocuPolishError(
                "Invalid email or password. Please check your credentials and try again.",
                code="invalid_credentials",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )
        login(request, user)
        get_token(request)
        return Response({"user": UserSerializer(user).data}, status=status.HTTP_200_OK)


class LogoutView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> Response:
        logout(request)
        return Response(status=status.HTTP_204_NO_CONTENT)


class PasswordResetView(APIView):
    permission_classes = [AllowAny]
    throttle_scope = "auth_reset"

    def post(self, request: Request) -> Response:
        serializer = PasswordResetRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        form = PasswordResetForm(data={"email": serializer.validated_data["email"]})
        if form.is_valid():
            form.save(
                request=request._request,
                use_https=request.is_secure(),
                from_email="no-reply@docupolish.local",
            )
        return Response(
            {"message": ("If an account exists for that email, password reset instructions have been sent.")},
            status=status.HTTP_202_ACCEPTED,
        )


class MeView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        get_token(request)
        assert isinstance(request.user, User)
        return Response({"user": UserSerializer(request.user).data})
