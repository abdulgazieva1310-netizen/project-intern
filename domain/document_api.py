"""Private candidate CV upload and management endpoints."""

from io import BytesIO
from pathlib import PurePath
import re
import uuid
import zipfile
from xml.etree import ElementTree

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from django.db import transaction
from django.db.models.deletion import ProtectedError
from rest_framework import status
from rest_framework.decorators import api_view, parser_classes, permission_classes
from rest_framework.parsers import MultiPartParser
from rest_framework.permissions import IsAuthenticated
from django.http import StreamingHttpResponse
from rest_framework.response import Response

from domain.document_storage import ObjectStorageError, delete_object, open_object, put_object
from domain.models import CandidateDocument, User
from domain.permissions import IsCandidate

DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
PDF_TYPE = "application/pdf"


def detect_document(content):
    if _is_pdf(content):
        return PDF_TYPE
    try:
        with zipfile.ZipFile(BytesIO(content)) as archive:
            required = ("[Content_Types].xml", "word/document.xml")
            entries = {item.filename: item for item in archive.infolist()}
            if all(name in entries and entries[name].file_size <= 1024 * 1024 for name in required):
                types_root = ElementTree.fromstring(archive.read(required[0]))
                document_root = ElementTree.fromstring(archive.read(required[1]))
                if types_root.tag.endswith("Types") and document_root.tag.endswith("document"):
                    return DOCX_TYPE
    except (zipfile.BadZipFile, OSError, ValueError, KeyError, ElementTree.ParseError):
        pass
    return None


def _is_pdf(content):
    """Check the PDF header, final cross-reference, and EOF markers."""
    if not re.match(rb"%PDF-[1-9]\.\d", content[:16]) or b"%%EOF" not in content[-2048:]:
        return False

    # A header and EOF marker alone are easy to spoof. The final startxref
    # must point at a classic xref table or a structurally plausible xref stream.
    match = re.search(rb"startxref\s+(\d+)\s+%%EOF\s*$", content[-2048:])
    if not match:
        return False
    offset = int(match.group(1))
    if offset >= len(content):
        return False
    xref = content[offset:offset + 1024 * 1024].lstrip()
    if xref.startswith(b"xref"):
        return b"trailer" in xref and re.search(rb"/Size\s+\d+", xref) is not None
    return (
        re.match(rb"\d+\s+\d+\s+obj\b", xref) is not None
        and re.search(rb"/Type\s*/XRef\b", xref) is not None
        and re.search(rb"/W\s*\[\s*\d+\s+\d+\s+\d+\s*\]", xref) is not None
    )


def safe_filename(name):
    name = PurePath((name or "").replace("\\", "/")).name
    name = re.sub(r"[^A-Za-z0-9._ -]", "_", name).strip(" .")
    return (name or "cv")[:255]


def _candidate_request_error(request):
    if not request.user.is_authenticated:
        return Response({"detail": "Authentication credentials were not provided."}, status=401)
    if request.user.role != User.Role.CANDIDATE:
        return Response({"detail": "You do not have permission to perform this action."}, status=403)
    if not request.user.email_verified:
        return Response({"detail": "Email verification required."}, status=403)
    return None


def _document_payload(document):
    return {
        "id": document.pk,
        "filename": document.filename,
        "content_type": document.content_type,
        "size": document.size,
        "created_at": document.created_at,
        "updated_at": document.updated_at,
    }


def _stream_content(source, chunk_size=64 * 1024):
    try:
        while True:
            chunk = source.read(chunk_size)
            if not chunk:
                break
            yield chunk
    finally:
        source.close()


@api_view(["GET", "POST"])
@parser_classes([MultiPartParser])
@permission_classes([IsAuthenticated, IsCandidate])
def candidate_documents(request):
    error = _candidate_request_error(request)
    if error:
        return error
    if request.method == "GET":
        return Response([_document_payload(item) for item in CandidateDocument.objects.filter(user=request.user)])

    uploaded = request.FILES.get("file")
    if uploaded is None:
        return Response({"file": ["This field is required."]}, status=400)
    limit = settings.CV_MAX_FILE_SIZE
    if uploaded.size == 0:
        return Response({"file": ["The file must not be empty."]}, status=400)
    if uploaded.size > limit:
        return Response({"file": [f"File must be no larger than {limit} bytes."]}, status=400)
    content = uploaded.read(limit + 1)
    if len(content) != uploaded.size or len(content) > limit:
        return Response({"file": ["File exceeds the configured size limit."]}, status=400)
    content_type = detect_document(content)
    extension_type = {".pdf": PDF_TYPE, ".docx": DOCX_TYPE}.get(
        PurePath((uploaded.name or "").lower()).suffix
    )
    if content_type is None or extension_type != content_type:
        return Response({"file": ["Upload a valid PDF or DOCX file with a matching extension."]}, status=400)

    key = f"candidate-documents/{uuid.uuid4().hex}"
    try:
        put_object(key, content)
        document = CandidateDocument.objects.create(
            user=request.user,
            object_key=key,
            filename=safe_filename(uploaded.name),
            content_type=content_type,
            size=len(content),
        )
    except (ObjectStorageError, ImproperlyConfigured):
        return Response({"detail": "Document storage is unavailable."}, status=503)
    return Response(_document_payload(document), status=201)


@api_view(["GET", "DELETE"])
@permission_classes([IsAuthenticated, IsCandidate])
def candidate_document(request, document_id):
    error = _candidate_request_error(request)
    if error:
        return error
    document = CandidateDocument.objects.filter(pk=document_id, user=request.user).first()
    if document is None:
        return Response({"detail": "Not found."}, status=404)
    if request.method == "GET":
        try:
            content = open_object(document.object_key)
        except (ObjectStorageError, ImproperlyConfigured):
            return Response({"detail": "Document storage is unavailable."}, status=503)
        response = StreamingHttpResponse(
            _stream_content(content), content_type=document.content_type
        )
        response["Content-Disposition"] = f'attachment; filename="{document.filename}"'
        response["Cache-Control"] = "private, no-store"
        response["X-Content-Type-Options"] = "nosniff"
        response["Content-Length"] = str(document.size)
        return response

    try:
        with transaction.atomic():
            # DB protected references (for example, future Application.cv links)
            # must reject deletion before the remote object is removed.
            document.delete()
            delete_object(document.object_key)
    except ProtectedError:
        return Response(
            {"detail": "This CV is attached to an application and cannot be removed."},
            status=status.HTTP_409_CONFLICT,
        )
    except (ObjectStorageError, ImproperlyConfigured):
        return Response({"detail": "Document storage is unavailable."}, status=503)
    return Response(status=status.HTTP_204_NO_CONTENT)
