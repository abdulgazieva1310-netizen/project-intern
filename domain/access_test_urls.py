"""Representative endpoints used to test access permissions over HTTP."""

from django.urls import path
from rest_framework.response import Response
from rest_framework.views import APIView

from domain.models import CandidateProfile, Vacancy
from domain.permissions import (
    IsAdministrator,
    IsCandidate,
    IsCandidateOwner,
    IsCompanyMember,
    IsPrivateRecordOwner,
)


class CandidateEndpoint(APIView):
    permission_classes = [IsCandidate]

    def get(self, request):
        return Response({"allowed": True})


class AdministratorEndpoint(APIView):
    permission_classes = [IsAdministrator]

    def get(self, request):
        return Response({"allowed": True})


class CompanyEndpoint(APIView):
    permission_classes = [IsCompanyMember]

    def get(self, request, company_id):
        return Response({"allowed": True})


class CandidateProfileEndpoint(APIView):
    permission_classes = [IsCandidate, IsCandidateOwner]

    def get(self, request, profile_id):
        profile = CandidateProfile.objects.get(pk=profile_id)
        self.check_object_permissions(request, profile)
        return Response({"allowed": True})


class CompanyPrivateRecordEndpoint(APIView):
    permission_classes = [IsPrivateRecordOwner]

    def get(self, request, vacancy_id):
        vacancy = Vacancy.objects.get(pk=vacancy_id)
        self.check_object_permissions(request, vacancy)
        return Response({"allowed": True})


urlpatterns = [
    path("candidate/", CandidateEndpoint.as_view()),
    path("administrator/", AdministratorEndpoint.as_view()),
    path("companies/<int:company_id>/", CompanyEndpoint.as_view()),
    path("profiles/<int:profile_id>/", CandidateProfileEndpoint.as_view()),
    path("private-vacancies/<int:vacancy_id>/", CompanyPrivateRecordEndpoint.as_view()),
]
