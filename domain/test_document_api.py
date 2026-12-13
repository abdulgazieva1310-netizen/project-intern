from io import BytesIO
from unittest.mock import MagicMock, patch
import zipfile

from django.db import connection
from django.http import StreamingHttpResponse
from django.test import TestCase, override_settings
from django.db.models.deletion import ProtectedError
from django.urls import reverse
from rest_framework.test import APIClient

from domain.models import CandidateDocument, User
from domain.document_storage import ObjectStorageError


def pdf_bytes(padding=b""):
    content = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    objects = (
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 10 10] /Resources << >> /Contents 4 0 R >>",
        b"<< /Length 0 >> stream\n\nendstream",
    )
    for index, body in enumerate(objects, start=1):
        offsets.append(len(content))
        content.extend(f"{index} 0 obj\n".encode() + body + b"\nendobj\n")
    xref_offset = len(content)
    content.extend(f"xref\n0 {len(offsets)}\n".encode())
    content.extend(b"0000000000 65535 f \n")
    for offset in offsets[1:]:
        content.extend(f"{offset:010d} 00000 n \n".encode())
    content.extend(
        f"trailer\n<< /Size {len(offsets)} /Root 1 0 R >>\nstartxref\n{xref_offset}\n".encode()
    )
    content.extend(padding + b"%%EOF\n")
    return bytes(content)


PDF = pdf_bytes()


def docx_bytes():
    stream = BytesIO()
    with zipfile.ZipFile(stream, "w") as archive:
        archive.writestr("[Content_Types].xml", "<Types/>")
        archive.writestr("word/document.xml", "<document/>")
    return stream.getvalue()


def malformed_docx_bytes():
    stream = BytesIO()
    with zipfile.ZipFile(stream, "w") as archive:
        archive.writestr("[Content_Types].xml", "<Types/>")
        archive.writestr("word/document.xml", "<document>")
    return stream.getvalue()


def upload(name, content, content_type="application/octet-stream"):
    from django.core.files.uploadedfile import SimpleUploadedFile
    return SimpleUploadedFile(name, content, content_type=content_type)


@override_settings(
    S3_ENDPOINT_URL="http://minio:9000",
    S3_BUCKET="private-cvs",
    S3_ACCESS_KEY_ID="test-key",
    S3_SECRET_ACCESS_KEY="test-secret",
    S3_REGION="us-east-1",
    CV_MAX_FILE_SIZE=4096,
)
class CandidateDocumentAPITests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.candidate = User.objects.create_user(
            "candidate@example.com", password="a-strong-test-password",
            role=User.Role.CANDIDATE, email_verified=True,
        )
        self.other = User.objects.create_user(
            "other@example.com", password="a-strong-test-password",
            role=User.Role.CANDIDATE, email_verified=True,
        )
        self.employer = User.objects.create_user(
            "employer@example.com", password="a-strong-test-password",
            role=User.Role.EMPLOYER, email_verified=True,
        )
        self.client.force_authenticate(self.candidate)

    @patch("domain.document_api.put_object")
    def test_uploads_pdf_and_docx_to_private_object_storage(self, put_object):
        pdf = self.client.post(reverse("candidate-documents"), {"file": upload("candidate@example.com.pdf", PDF)}, format="multipart")
        docx = docx_bytes()
        result = self.client.post(reverse("candidate-documents"), {"file": upload("resume.docx", docx)}, format="multipart")
        self.assertEqual(pdf.status_code, 201, pdf.data)
        self.assertEqual(result.status_code, 201, result.data)
        self.assertEqual(put_object.call_count, 2)
        records = list(CandidateDocument.objects.order_by("pk"))
        self.assertEqual(records[0].content_type, "application/pdf")
        self.assertEqual(records[1].content_type, "application/vnd.openxmlformats-officedocument.wordprocessingml.document")
        self.assertEqual(records[0].size, len(PDF))
        self.assertNotIn("candidate@example.com", records[0].object_key)
        self.assertNotIn("candidate@example.com", records[0].filename)
        self.assertNotIn("object_key", pdf.data)
        put_object.assert_any_call(records[0].object_key, PDF)

    @patch("domain.document_api.put_object")
    def test_exact_configured_limit_is_accepted_and_larger_file_is_rejected(self, put_object):
        with self.settings(CV_MAX_FILE_SIZE=128):
            return self._assert_exact_limit_and_over_limit(put_object)

    def _assert_exact_limit_and_over_limit(self, put_object):
        exact_pdf = pdf_bytes(b" " * 128)
        with self.settings(CV_MAX_FILE_SIZE=len(exact_pdf)):
            response = self.client.post(reverse("candidate-documents"), {"file": upload("cv.pdf", exact_pdf)}, format="multipart")
        self.assertEqual(response.status_code, 201, response.data)
        oversized = pdf_bytes(b" " * 129)
        with self.settings(CV_MAX_FILE_SIZE=len(exact_pdf)):
            response = self.client.post(reverse("candidate-documents"), {"file": upload("cv.pdf", oversized)}, format="multipart")
        self.assertEqual(response.status_code, 400)
        self.assertIn("file", response.data)
        self.assertEqual(CandidateDocument.objects.count(), 1)
        self.assertEqual(put_object.call_count, 1)

    @patch("domain.document_api.put_object")
    def test_rejects_empty_malformed_unsupported_and_mismatched_content(self, put_object):
        cases = (
            ("empty.pdf", b""),
            ("malformed.pdf", b"%PDF-1.4\nmissing eof"),
            ("spoofed.pdf", b"%PDF-1.4\nnot a PDF\nstartxref\n0\n%%EOF\n"),
            ("wrong.pdf", b"not a PDF"),
            ("mismatch.docx", PDF),
            ("unsupported.txt", b"plain text"),
            ("broken.docx", malformed_docx_bytes()),
        )
        for filename, content in cases:
            with self.subTest(filename=filename):
                response = self.client.post(reverse("candidate-documents"), {"file": upload(filename, content)}, format="multipart")
                self.assertEqual(response.status_code, 400)
                self.assertIn("file", response.data)
        self.assertFalse(CandidateDocument.objects.exists())
        put_object.assert_not_called()


    @override_settings(
        S3_ENDPOINT_URL="http://minio:9000",
        S3_BUCKET="private-cvs",
        S3_ACCESS_KEY_ID="test-key",
        S3_SECRET_ACCESS_KEY="test-secret",
        S3_REGION="us-east-1",
    )
    @patch("domain.document_storage.urlopen")
    def test_storage_requests_are_authenticated_and_do_not_make_objects_public(self, urlopen):
        from domain.document_storage import put_object

        response = MagicMock()
        response.__enter__.return_value = response
        urlopen.return_value = response
        put_object("candidate-documents/opaque-key", PDF)

        request = urlopen.call_args.args[0]
        self.assertEqual(request.full_url, "http://minio:9000/private-cvs/candidate-documents/opaque-key")
        self.assertIn("AWS4-HMAC-SHA256 Credential=test-key/", request.get_header("Authorization"))
        self.assertIsNone(request.get_header("X-amz-acl"))

    @override_settings(S3_ENDPOINT_URL="", S3_BUCKET="", S3_ACCESS_KEY_ID="", S3_SECRET_ACCESS_KEY="")
    def test_storage_refuses_requests_without_private_bucket_credentials(self):
        from django.core.exceptions import ImproperlyConfigured
        from domain.document_storage import put_object

        with self.assertRaises(ImproperlyConfigured):
            put_object("candidate-documents/opaque-key", PDF)

    @patch("domain.document_api.open_object")
    @patch("domain.document_api.put_object")
    def test_list_and_download_are_owner_only_and_stream_without_exposing_storage_keys(self, _put, open_object):
        source = MagicMock()
        source.read.side_effect = (PDF[:7], PDF[7:], b"")
        open_object.return_value = source
        self.client.post(reverse("candidate-documents"), {"file": upload("resume.pdf", PDF)}, format="multipart")
        document = CandidateDocument.objects.get()
        listing = self.client.get(reverse("candidate-documents"))
        self.assertEqual(listing.status_code, 200)
        self.assertNotIn("object_key", listing.data[0])
        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.get(reverse("candidate-documents")).data, [])
        self.assertEqual(self.client.get(reverse("candidate-document", args=[document.pk])).status_code, 404)
        self.client.force_authenticate(self.candidate)
        response = self.client.get(reverse("candidate-document", args=[document.pk]))
        self.assertEqual(response.status_code, 200)
        self.assertIsInstance(response, StreamingHttpResponse)
        self.assertEqual(b"".join(response.streaming_content), PDF)
        self.assertEqual(response["Cache-Control"], "private, no-store")
        open_object.assert_called_once_with(document.object_key)
        self.assertEqual(source.read.call_count, 3)
        source.close.assert_called_once_with()

    @patch("domain.document_api.open_object")
    @patch("domain.document_api.put_object")
    def test_closing_download_response_closes_upstream_storage_stream(self, _put, open_object):
        source = MagicMock()
        source.read.return_value = b"first chunk"
        open_object.return_value = source
        self.client.post(reverse("candidate-documents"), {"file": upload("resume.pdf", PDF)}, format="multipart")
        document = CandidateDocument.objects.get()

        response = self.client.get(reverse("candidate-document", args=[document.pk]))
        stream = iter(response.streaming_content)
        self.assertEqual(next(stream), b"first chunk")
        # response.close() sends request_finished, and close_old_connections would
        # then close the shared test database connection on PostgreSQL, breaking
        # every later test. Keep the connection open while closing the response.
        with patch.object(connection, "close_if_unusable_or_obsolete"):
            response.close()
        source.close.assert_called_once_with()

    @patch("domain.document_api.open_object", side_effect=ObjectStorageError("offline"))
    @patch("domain.document_api.put_object")
    def test_download_connection_failure_returns_storage_unavailable(self, _put, _open_object):
        self.client.post(reverse("candidate-documents"), {"file": upload("resume.pdf", PDF)}, format="multipart")
        document = CandidateDocument.objects.get()

        response = self.client.get(reverse("candidate-document", args=[document.pk]))

        self.assertEqual(response.status_code, 503)
        self.assertFalse(response.streaming)

    @patch("domain.document_api.delete_object")
    @patch("domain.document_api.put_object")
    def test_delete_is_owner_only_and_removes_metadata_and_private_object(self, _put, delete_object):
        self.client.post(reverse("candidate-documents"), {"file": upload("resume.pdf", PDF)}, format="multipart")
        document = CandidateDocument.objects.get()
        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.delete(reverse("candidate-document", args=[document.pk])).status_code, 404)
        self.client.force_authenticate(self.candidate)
        response = self.client.delete(reverse("candidate-document", args=[document.pk]))
        self.assertEqual(response.status_code, 204)
        self.assertFalse(CandidateDocument.objects.exists())
        delete_object.assert_called_once_with(document.object_key)

    @patch("domain.document_api.delete_object")
    @patch.object(CandidateDocument, "delete", side_effect=lambda *args, **kwargs: (_ for _ in ()).throw(ProtectedError("in use", [])))
    @patch("domain.document_api.put_object")
    def test_delete_returns_conflict_when_database_protects_an_in_use_document(self, _put, _delete, delete_object):
        self.client.post(reverse("candidate-documents"), {"file": upload("resume.pdf", PDF)}, format="multipart")
        document = CandidateDocument.objects.get()
        response = self.client.delete(reverse("candidate-document", args=[document.pk]))
        self.assertEqual(response.status_code, 409)
        self.assertTrue(CandidateDocument.objects.filter(pk=document.pk).exists())
        delete_object.assert_not_called()

    @patch("domain.document_api.put_object")
    def test_anonymous_wrong_role_and_unverified_users_cannot_upload_or_list(self, _put):
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get(reverse("candidate-documents")).status_code, 401)
        self.client.force_authenticate(self.employer)
        self.assertEqual(self.client.get(reverse("candidate-documents")).status_code, 403)
        self.candidate.email_verified = False
        self.candidate.save(update_fields=("email_verified",))
        self.client.force_authenticate(self.candidate)
        response = self.client.post(reverse("candidate-documents"), {"file": upload("cv.pdf", PDF)}, format="multipart")
        self.assertEqual(response.status_code, 403)
        self.assertFalse(CandidateDocument.objects.exists())

