from datetime import timedelta
from zoneinfo import ZoneInfo

from django.db.models import Q
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from accounts.authentication import JWTAuthentication
from accounts.csrf import CSRFDoubleSubmitMixin
from profiles.models import Profile, normalize_rut
from accounts.models import AppUser, Role
from accounts.roles import is_admin, is_reception
from participants.models import Participant
from accounts.audit import audit
from reception.models import RUT_CHECK_WINDOW, ReceptionAccessLog
from services.models import Sample
from services.status import ClientStatus, get_service_projections


def has_reception_access(user) -> bool:
    """Devuelve True si el usuario puede operar en recepción (admin o recepción)."""
    return is_admin(user) or is_reception(user)


def _log(request, action, *, query='', target_user_id=None, outcome):
    ReceptionAccessLog.objects.create(
        actor=AppUser.objects.get(django_user_id=request.user.pk), action=action, query=query[:96],
        target_user_id=target_user_id, outcome=outcome,
    )
    audit('reception_access', request, actor=request.user.pk, action=action, subject=target_user_id, outcome=outcome)


def _staff_name(user) -> str:
    return f'{user.first_name} {user.last_name}'.strip() or user.username


def _current_code(projection, client_code):
    """The code reception works with: the newest paid service's sample, else the client's Sample ID."""
    samples = projection.service_samples if projection else ()
    return samples[0].sample_code if samples else client_code


def _last_received(user_id, code):
    """When (and by whom) this exact Sample ID was last received, or None."""
    if not code:
        return None
    log = (ReceptionAccessLog.objects.select_related('actor__django_user')
           .filter(target_user_id=user_id, action=ReceptionAccessLog.Action.COMPLETE, query__iexact=code)
           .order_by('-created_at', '-pk').first())
    return {"at": log.created_at, "received_by": _staff_name(log.actor.django_user)} if log else None


def serialize_reception_profile(profile: Profile, projection, client_code=None) -> dict:
    """Ley 21.719 proportionality: only what reception needs. No email, phone, RUT or results."""
    user = profile.user
    return {
        "user_id": user.id,
        "first_name": user.first_name,
        "last_name": user.last_name,
        "client_code": client_code,
        "service_status": projection.service_status if projection else ClientStatus.NO_PURCHASED,
        "service_request_status": projection.request_status if projection else None,
        "service_samples": [
            {field: getattr(sample, field) for field in (
                'sample_code', 'sample_type', 'status', 'collected_at', 'created_at',
            )} for sample in projection.service_samples
        ] if projection else [],
    }


class ReceptionSearchAPIView(APIView):
    """Busca un cliente solo por su Sample ID (código de cliente o de muestra). Solo recepción/admin."""
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated]

    def get(self, request):
        if not has_reception_access(request.user):
            return Response({"error": "No tienes permisos"}, status=status.HTTP_403_FORBIDDEN)
        code = (request.query_params.get("sample_code") or "").strip()
        if not code:
            return Response({"error": "Debes enviar sample_code"}, status=status.HTTP_400_BAD_REQUEST)

        client_codes = dict(Participant.objects.filter(participant_code__iexact=code)
                            .values_list('user_id', 'participant_code'))
        sample_owners = Sample.objects.filter(sample_code__iexact=code).values_list(
            'service_request__purchase__owner__django_user_id', flat=True,
        )
        profiles = list(Profile.objects.select_related("user").filter(
            Q(user_id__in=client_codes) | Q(user_id__in=sample_owners),
            user__is_active=True, user__app_user__role__code=Role.Code.CLIENTE,
        ))
        projections = get_service_projections((profile.user_id for profile in profiles), include_samples=True)
        normalized = code.casefold()
        # A Sample hit only counts when it belongs to the client's newest valid paid service.
        profiles = [
            profile for profile in profiles
            if profile.user_id in client_codes or profile.user_id in projections and any(
                sample.sample_code.casefold() == normalized
                for sample in projections[profile.user_id].service_samples
            )
        ]
        _log(request, ReceptionAccessLog.Action.SEARCH, query=code,
             target_user_id=profiles[0].user_id if len(profiles) == 1 else None,
             outcome=f'{len(profiles)} result(s)')
        codes = dict(Participant.objects.filter(user_id__in=[p.user_id for p in profiles])
                     .values_list('user_id', 'participant_code'))
        results = []
        for profile in profiles:
            projection = projections.get(profile.user_id)
            row = serialize_reception_profile(profile, projection, codes.get(profile.user_id))
            row["last_received"] = _last_received(
                profile.user_id, _current_code(projection, codes.get(profile.user_id)))
            results.append(row)
        return Response({"results": results})


class ReceptionVerifyRutAPIView(CSRFDoubleSubmitMixin, APIView):
    """Answers only whether the RUT typed from the ID card matches; the stored RUT is never returned."""
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated]
    throttle_scope = 'reception_rut'

    def post(self, request):
        if not has_reception_access(request.user):
            return Response({"error": "No tienes permisos"}, status=status.HTTP_403_FORBIDDEN)
        user_id, rut = request.data.get('userId'), normalize_rut(request.data.get('rut'))
        if type(user_id) is not int or user_id <= 0 or rut is None:
            return Response({"error": "userId y un RUT con formato 12345678-K son obligatorios"},
                            status=status.HTTP_400_BAD_REQUEST)
        profile = Profile.objects.filter(
            user_id=user_id, user__is_active=True, user__app_user__role__code=Role.Code.CLIENTE,
        ).first()
        if profile is None:
            return Response({"error": "Cliente no encontrado"}, status=status.HTTP_404_NOT_FOUND)
        matches = bool(profile.rut) and normalize_rut(profile.rut) == rut
        _log(request, ReceptionAccessLog.Action.VERIFY_RUT, target_user_id=user_id,
             outcome='match' if matches else 'no_match')
        return Response({"matches": matches})


class ReceptionCompleteAPIView(CSRFDoubleSubmitMixin, APIView):
    """Logs that reception finished the on-screen checklist for a paid client.

    The other five checklist points live only on screen, so the server insists on the one it can
    prove: this receptionist matched this client's RUT recently. Nothing about the client changes.
    """
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated]

    def post(self, request):
        if not has_reception_access(request.user):
            return Response({"error": "No tienes permisos"}, status=status.HTTP_403_FORBIDDEN)
        user_id = request.data.get('userId')
        if type(user_id) is not int or user_id <= 0:
            return Response({"error": "userId es obligatorio"}, status=status.HTTP_400_BAD_REQUEST)
        if not Profile.objects.filter(
            user_id=user_id, user__is_active=True, user__app_user__role__code=Role.Code.CLIENTE,
        ).exists():
            return Response({"error": "Cliente no encontrado"}, status=status.HTTP_404_NOT_FOUND)
        projection = get_service_projections([user_id], include_samples=True).get(user_id)
        if projection is None:
            return Response({"error": "El cliente no tiene un servicio pagado"}, status=status.HTTP_409_CONFLICT)
        rut_matched = ReceptionAccessLog.objects.filter(
            actor__django_user_id=request.user.pk, target_user_id=user_id,
            action=ReceptionAccessLog.Action.VERIFY_RUT, outcome='match',
            created_at__gte=timezone.now() - RUT_CHECK_WINDOW,
        ).exists()
        if not rut_matched:
            return Response({"error": "Verifica el RUT del cliente antes de finalizar la recepción"},
                            status=status.HTTP_409_CONFLICT)
        code = _current_code(projection, Participant.objects.filter(user_id=user_id)
                             .values_list('participant_code', flat=True).first())
        # query keeps the received Sample ID for the team's list; the admin panel never returns it.
        _log(request, ReceptionAccessLog.Action.COMPLETE, query=code or '', target_user_id=user_id,
             outcome='completed')
        return Response({"completed": True})


RECEIVED_PAGE = 50
RECEIVED_RANGES = {'today', 'week', 'all'}
# The server runs in UTC; "today" is the reception desk's day in Chile.
DESK_TZ = ZoneInfo('America/Santiago')


def range_start(span):
    """Start of 'today' or 'week' (today and the six days before) on the desk's clock; None for 'all'."""
    if span == 'all':
        return None
    start = timezone.localtime(timezone=DESK_TZ).replace(hour=0, minute=0, second=0, microsecond=0)
    return start - timedelta(days=6) if span == 'week' else start


def _parse_cursor(raw):
    """'<iso time>_<pk>' -> (time, pk); several logs can share one instant, so the pk breaks ties."""
    when, _, pk = (raw or '').rpartition('_')
    at = parse_datetime(when) if when else None
    return (at, int(pk)) if at and pk.isdigit() else None


class ReceptionReceivedAPIView(APIView):
    """Every finished reception by the whole reception team, newest first.

    Only the Sample ID, when, who received it and the service's current stage: no client name,
    email or RUT (Ley 21.719). ?range=today|week|all (today by default), ?q= part of a Sample ID,
    ?before= the previous page's next_before ('<iso time>_<id>').
    """
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated]

    def get(self, request):
        if not has_reception_access(request.user):
            return Response({"error": "No tienes permisos"}, status=status.HTTP_403_FORBIDDEN)
        span = request.query_params.get('range') or 'today'
        raw_before = request.query_params.get('before')
        before = _parse_cursor(raw_before) if raw_before else None
        if span not in RECEIVED_RANGES or (raw_before and before is None):
            return Response({"error": "Filtro inválido"}, status=status.HTTP_400_BAD_REQUEST)

        logs = (ReceptionAccessLog.objects.select_related('actor__django_user')
                .filter(action=ReceptionAccessLog.Action.COMPLETE))
        start = range_start(span)
        if start:
            logs = logs.filter(created_at__gte=start)
        q = (request.query_params.get('q') or '').strip()
        if q:
            logs = logs.filter(query__icontains=q)
        if before:
            logs = logs.filter(Q(created_at__lt=before[0]) | Q(created_at=before[0], pk__lt=before[1]))
        page = list(logs.order_by('-created_at', '-pk')[:RECEIVED_PAGE])

        projections = get_service_projections({log.target_user_id for log in page if log.target_user_id})
        rows = [{
            "id": log.pk,
            "at": log.created_at,
            "sample_code": log.query,
            "received_by": _staff_name(log.actor.django_user),
            "stage": getattr(projections.get(log.target_user_id), 'request_status', None),
        } for log in page]
        return Response({
            "receptions": rows,
            "next_before": f'{page[-1].created_at.isoformat()}_{page[-1].pk}' if len(page) == RECEIVED_PAGE else None,
        })
