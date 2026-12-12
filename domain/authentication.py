from rest_framework.authentication import SessionAuthentication as DRFSessionAuthentication


class SessionAuthentication(DRFSessionAuthentication):
    """Session authentication that returns 401 for unauthenticated API calls."""

    def authenticate_header(self, request):
        return "Session"
