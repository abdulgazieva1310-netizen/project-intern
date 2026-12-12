from django.contrib.auth import authenticate, get_user_model, login, logout
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from django.db import IntegrityError, transaction
from django.http import JsonResponse
from django.middleware.csrf import get_token
from django.views.decorators.csrf import csrf_protect, ensure_csrf_cookie
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response


@api_view(["GET"])
@permission_classes([AllowAny])
def health(request):
    return Response({"status": "ok"})


def user_payload(user):
    return {"id": user.pk, "email": user.email, "role": user.role}


def require_csrf(view):
    """Keep Django's CSRF check active around DRF's csrf-exempt API wrapper."""
    protected_view = csrf_protect(view)
    # csrf_protect uses wraps(), which copies DRF's csrf_exempt marker.
    protected_view.csrf_exempt = False
    return protected_view


@ensure_csrf_cookie
def auth_csrf(request):
    return JsonResponse({"csrfToken": get_token(request)})


@require_csrf
@api_view(["POST"])
@permission_classes([AllowAny])
def auth_register(request):
    data = request.data
    if not isinstance(data, dict):
        return Response({"detail": "Expected a JSON object."}, status=400)

    forbidden = {"is_staff", "is_superuser", "is_active", "groups", "user_permissions"}
    submitted_forbidden = sorted(forbidden.intersection(data))
    if submitted_forbidden:
        return Response(
            {field: ["This field cannot be set during registration."] for field in submitted_forbidden},
            status=400,
        )
    unknown = sorted(set(data) - {"email", "password", "role"})
    if unknown:
        return Response(
            {field: ["Unknown field."] for field in unknown}, status=400
        )

    errors = {}
    email = data.get("email")
    password = data.get("password")
    role = data.get("role", "candidate")
    if not isinstance(email, str) or not email.strip():
        errors["email"] = ["This field is required."]
    else:
        email = email.strip().casefold()
        try:
            validate_email(email)
        except ValidationError as error:
            errors["email"] = list(error.messages)
        else:
            if get_user_model().objects.filter(email__iexact=email).exists():
                errors["email"] = ["A user with this email address already exists."]
    if not isinstance(password, str) or not password:
        errors["password"] = ["This field is required."]
    if role not in ("candidate", "employer"):
        errors["role"] = ["Choose candidate or employer."]
    User = get_user_model()
    if isinstance(password, str) and password:
        candidate = User(email=email if isinstance(email, str) else "", role=role)
        try:
            validate_password(password, user=candidate)
        except ValidationError as error:
            errors["password"] = list(error.messages)
    if errors:
        return Response(errors, status=400)

    try:
        with transaction.atomic():
            candidate = User.objects.create_user(email=email, password=password, role=role)
    except IntegrityError:
        return Response(
            {"email": ["A user with this email address already exists."]}, status=400
        )
    login(request, candidate, backend="django.contrib.auth.backends.ModelBackend")
    return Response({"user": user_payload(candidate)}, status=201)


@require_csrf
@api_view(["POST"])
@permission_classes([AllowAny])
def auth_signin(request):
    if not isinstance(request.data, dict):
        return Response({"detail": "Expected a JSON object."}, status=400)
    email = request.data.get("email")
    password = request.data.get("password")
    if not isinstance(email, str) or not isinstance(password, str):
        return Response(
            {"detail": "A valid email and password are required."}, status=400
        )
    user = authenticate(request, email=email.strip(), password=password)
    if user is None:
        return Response({"detail": "Invalid email or password."}, status=400)
    login(request, user)
    return Response({"user": user_payload(user)})


@require_csrf
@api_view(["POST"])
@permission_classes([AllowAny])
def auth_logout(request):
    logout(request)
    return Response({"authenticated": False})


@api_view(["GET"])
@permission_classes([AllowAny])
def auth_me(request):
    user = getattr(request, "user", None)
    if not getattr(user, "is_authenticated", False):
        return Response({"authenticated": False, "user": None})
    return Response({"authenticated": True, "user": user_payload(user)})
