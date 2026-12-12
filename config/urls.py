from django.urls import path

from config.views import (
    auth_csrf,
    auth_logout,
    auth_me,
    auth_register,
    auth_signin,
    health,
)


urlpatterns = [
    path("api/health/", health, name="health"),
    path("api/auth/csrf/", auth_csrf, name="auth-csrf"),
    path("api/auth/register/", auth_register, name="auth-register"),
    path("api/auth/sign-in/", auth_signin, name="auth-sign-in"),
    path("api/auth/sign-out/", auth_logout, name="auth-sign-out"),
    path("api/auth/me/", auth_me, name="auth-me"),
]
