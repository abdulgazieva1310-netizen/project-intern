"""Small exact-origin CORS policy for the session-authenticated browser API."""

from urllib.parse import urlsplit

from django.conf import settings
from django.core.exceptions import DisallowedHost
from django.http import HttpResponse, JsonResponse
from django.utils.cache import patch_vary_headers


class AllowedOriginMiddleware:
    """Allow same-origin requests and explicitly trusted browser origins only."""

    allowed_methods = {"GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"}
    allowed_headers = {"content-type", "x-csrftoken", "x-requested-with"}

    def __init__(self, get_response):
        self.get_response = get_response
        self.trusted_origins = frozenset(settings.CSRF_TRUSTED_ORIGINS)

    def __call__(self, request):
        origin = request.headers.get("Origin")
        if not origin:
            response = self.get_response(request)
            patch_vary_headers(response, ("Origin",))
            return response

        same_origin = self._is_same_origin(origin, request)
        if not same_origin and origin not in self.trusted_origins:
            response = JsonResponse({"detail": "Origin not allowed."}, status=403)
            patch_vary_headers(response, ("Origin",))
            return response

        if request.method == "OPTIONS" and request.headers.get("Access-Control-Request-Method"):
            requested_method = request.headers["Access-Control-Request-Method"].upper()
            requested_headers = {
                header.strip().lower()
                for header in request.headers.get("Access-Control-Request-Headers", "").split(",")
                if header.strip()
            }
            if requested_method not in self.allowed_methods or not requested_headers <= self.allowed_headers:
                return JsonResponse({"detail": "Preflight request not allowed."}, status=403)
            response = HttpResponse(status=204)
            response["Access-Control-Allow-Methods"] = ", ".join(sorted(self.allowed_methods))
            response["Access-Control-Allow-Headers"] = "Content-Type, X-CSRFToken, X-Requested-With"
            response["Access-Control-Max-Age"] = "600"
        else:
            response = self.get_response(request)

        if not same_origin:
            response["Access-Control-Allow-Origin"] = origin
            response["Access-Control-Allow-Credentials"] = "true"
        patch_vary_headers(response, ("Origin",))
        return response

    @staticmethod
    def _is_same_origin(origin, request):
        try:
            parsed = urlsplit(origin)
            if parsed.scheme not in ("http", "https") or not parsed.netloc:
                return False
            if parsed.path or parsed.query or parsed.fragment or parsed.username or parsed.password:
                return False
            return origin.rstrip("/").casefold() == f"{request.scheme}://{request.get_host()}".casefold()
        except (DisallowedHost, ValueError, UnicodeError):
            return False
