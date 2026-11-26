from datetime import timedelta

from django.db import transaction
from django.utils import timezone
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.audit import audit
from accounts.authentication import JWTAuthentication
from accounts.csrf import CSRFDoubleSubmitMixin
from accounts.email_utils import send_sample_code_email
from accounts.models import AppUser, Role
from accounts.roles import is_admin_or_analyst
from participants.codes import new_client_code
from participants.models import Participant
from reception.models import ReceptionAccessLog
from services.models import Purchase, PurchaseStatus, Sample, ServiceRequest, ServiceStatus, ServiceStatusLog

STATUS_SEQUENCE = ('WAITING_SAMPLE', 'SAMPLE_RECEIVED', 'PROCESSING', 'COMPLETED')
RUT_CHECK_WINDOW = timedelta(minutes=30)


def _lock_actor(user, roles):
    return AppUser.objects.select_for_update(of=('self',)).filter(
        django_user_id=user.pk, role__code__in=roles,
    ).first()


def _sample_code_for(participant):
    """First sample reuses the client's Sample ID; repeat purchases get -2, -3, ..."""
    code, n = participant.participant_code, 1
    while Sample.objects.filter(sample_code__iexact=code).exists():
        n += 1
        code = f'{participant.participant_code}-{n}'
    return code


class ConfirmPaymentAPIView(CSRFDoubleSubmitMixin, APIView):
    """Reception confirms an in-person payment: PAID purchase, service and sample code, emailed to the client."""
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated]

    def post(self, request):
        if not isinstance(request.data, dict) or set(request.data) != {'userId'}:
            return Response({'error': 'Only userId is required'}, status=status.HTTP_400_BAD_REQUEST)
        user_id = request.data['userId']
        if type(user_id) is not int or user_id <= 0:
            return Response({'error': 'Invalid userId'}, status=status.HTTP_400_BAD_REQUEST)
        with transaction.atomic():
            actor = _lock_actor(request.user, [Role.Code.ADMIN, Role.Code.RECEPCION])
            if actor is None:
                return Response({'error': 'Forbidden'}, status=status.HTTP_403_FORBIDDEN)
            # Locking the owner serializes concurrent confirmations for the same client.
            owner = AppUser.objects.select_for_update(of=('self',)).select_related('django_user').filter(
                django_user_id=user_id, django_user__is_active=True, role__code=Role.Code.CLIENTE,
            ).first()
            if owner is None:
                return Response({'error': 'Client not found'}, status=status.HTTP_404_NOT_FOUND)
            # The ID card check is what makes the sample this person's; the screen alone cannot enforce it.
            if not ReceptionAccessLog.objects.filter(
                actor=actor, action=ReceptionAccessLog.Action.VERIFY_RUT, target_user_id=user_id,
                outcome='match', created_at__gte=timezone.now() - RUT_CHECK_WINDOW,
            ).exists():
                return Response({'error': 'Verify the client RUT first'}, status=status.HTTP_409_CONFLICT)
            if ServiceRequest.objects.filter(
                purchase__owner=owner, purchase__status__code='PAID',
            ).exclude(status__code='COMPLETED').exists():
                return Response({'error': 'Client already has an active service'}, status=status.HTTP_409_CONFLICT)
            paid = PurchaseStatus.objects.filter(code='PAID').first()
            waiting = ServiceStatus.objects.filter(code=STATUS_SEQUENCE[0]).first()
            if paid is None or waiting is None:
                return Response({'error': 'Status catalog unavailable'}, status=status.HTTP_409_CONFLICT)
            participant, _ = Participant.objects.get_or_create(
                user_id=user_id, defaults={'participant_code': new_client_code()},
            )
            purchase = Purchase.objects.create(owner=owner, status=paid, purchased_at=timezone.now())
            service = ServiceRequest.objects.create(purchase=purchase, status=waiting, participant=participant)
            log = ServiceStatusLog.objects.create(request=service, status=waiting, actor=actor)
            sample = Sample.objects.create(
                service_request=service, participant=participant, sample_code=_sample_code_for(participant),
                sample_type='saliva', status='pending_collection',
            )
        # After commit: a failed email must not undo a confirmed payment; reception sees the outcome.
        email_sent = send_sample_code_email(owner.django_user, sample.sample_code)
        return Response({
            'purchaseId': purchase.pk, 'status': 'PAID',
            'purchasedAt': purchase.purchased_at.isoformat().replace('+00:00', 'Z'),
            'serviceRequestId': service.pk, 'serviceStatus': waiting.code, 'statusLogId': log.pk,
            'sampleCode': sample.sample_code, 'sampleEmailSent': email_sent,
        }, status=status.HTTP_201_CREATED)


class AdvanceServiceStatusAPIView(CSRFDoubleSubmitMixin, APIView):
    """Analyst moves a paid service one step forward along STATUS_SEQUENCE."""
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated]
    step = 1
    verb = 'advance'

    def movable_from(self):
        return STATUS_SEQUENCE[:-1]

    def post(self, request, request_id):
        if not isinstance(request.data, dict) or request.data:
            return Response({'error': 'Moving a service does not accept fields'}, status=status.HTTP_400_BAD_REQUEST)
        with transaction.atomic():
            actor = _lock_actor(request.user, [Role.Code.ADMIN, Role.Code.ANALISTA])
            if actor is None:
                return Response({'error': 'Forbidden'}, status=status.HTTP_403_FORBIDDEN)
            service = ServiceRequest.objects.select_for_update(of=('self',)).select_related(
                'status', 'purchase__status',
            ).filter(pk=request_id).first()
            if service is None:
                return Response({'error': 'Service request not found'}, status=status.HTTP_404_NOT_FOUND)
            purchase = service.purchase
            if purchase.status is None or purchase.status.code != 'PAID' or purchase.purchased_at is None:
                return Response({'error': 'Service is not paid'}, status=status.HTTP_409_CONFLICT)
            current = service.status.code
            if current not in self.movable_from():
                return Response({'error': f'Service cannot {self.verb} from {current}'}, status=status.HTTP_409_CONFLICT)
            # Nothing can be "received" until reception has registered a sample for this service.
            if (self.step > 0 and current == 'WAITING_SAMPLE'
                    and not Sample.objects.filter(service_request=service).exists()):
                return Response({'error': 'Service has no registered sample'}, status=status.HTTP_409_CONFLICT)
            following = ServiceStatus.objects.filter(
                code=STATUS_SEQUENCE[STATUS_SEQUENCE.index(current) + self.step],
            ).first()
            if following is None:
                return Response({'error': 'Status catalog unavailable'}, status=status.HTTP_409_CONFLICT)
            service.status = following
            update_fields = ['status']
            if following.code == 'COMPLETED':
                service.completed_at = timezone.now()
                update_fields.append('completed_at')
            if following.code == 'SAMPLE_RECEIVED' and self.step > 0:
                Sample.objects.filter(service_request=service, status='pending_collection').update(
                    status='received', collected_at=timezone.now(),
                )
            if following.code == 'WAITING_SAMPLE':
                Sample.objects.filter(service_request=service, status='received').update(
                    status='pending_collection', collected_at=None,
                )
            service.save(update_fields=update_fields)
            # The log is the trail: a step back is a new row (who, when, which state), history is never edited.
            log = ServiceStatusLog.objects.create(request=service, status=following, actor=actor)
        audit(f'service_status_{self.verb}', request, actor=request.user.pk, request_id=service.pk,
              previous=current, status=following.code)
        return Response({
            'serviceRequestId': service.pk, 'previousStatus': current,
            'status': following.code, 'statusLogId': log.pk,
        })


class RevertServiceStatusAPIView(AdvanceServiceStatusAPIView):
    """Analyst undoes one step. Never from COMPLETED: the client already sees results, that is an admin decision."""
    step = -1
    verb = 'revert'

    def movable_from(self):
        return STATUS_SEQUENCE[1:-1]


ROLE_LABELS = {Role.Code.ADMIN: 'Admin', Role.Code.ANALISTA: 'Analista', Role.Code.RECEPCION: 'Recepción'}


def is_step_back(status_code, previous_code):
    """A log row is a step back when it lands earlier in STATUS_SEQUENCE than the row before it."""
    if status_code not in STATUS_SEQUENCE or previous_code not in STATUS_SEQUENCE:
        return False
    return STATUS_SEQUENCE.index(status_code) < STATUS_SEQUENCE.index(previous_code)


class ServiceHistoryAPIView(APIView):
    """Staff read a service's status trail, newest first: who moved it, when, and whether it was a step back."""
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated]

    def get(self, request, request_id):
        if not is_admin_or_analyst(request.user):
            return Response({'error': 'Forbidden'}, status=status.HTTP_403_FORBIDDEN)
        if not ServiceRequest.objects.filter(pk=request_id).exists():
            return Response({'error': 'Service request not found'}, status=status.HTTP_404_NOT_FOUND)
        logs = list(ServiceStatusLog.objects.filter(request_id=request_id).select_related(
            'status', 'actor__role', 'actor__django_user',
        ).order_by('changed_at', 'pk'))
        rows, previous = [], None
        for log in logs:
            staff = log.actor.django_user
            rows.append({
                'status': log.status.code,
                'changed_at': log.changed_at.isoformat(),
                # Staff names only (the actor is always staff); no client data in this trail.
                'actor_name': staff.get_full_name() or staff.username,
                'actor_role': ROLE_LABELS.get(log.actor.role.code, log.actor.role.code),
                'step_back': is_step_back(log.status.code, previous),
            })
            previous = log.status.code
        return Response(rows[::-1])
