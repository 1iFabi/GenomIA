from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework import status
from rest_framework.exceptions import ParseError
from rest_framework.permissions import IsAuthenticated
from django.contrib.auth import authenticate, login, logout
from django.contrib.auth.models import User, update_last_login
from django.db import IntegrityError, transaction
from django.db.models import ProtectedError
from django.views.decorators.csrf import csrf_exempt
from django.utils.decorators import method_decorator
from django.contrib.auth.tokens import default_token_generator
from django.utils.http import urlsafe_base64_encode, urlsafe_base64_decode
from django.utils.encoding import force_bytes, force_str
from django.conf import settings
from django.utils import timezone
from datetime import datetime, timedelta, timezone as dt_timezone
from allauth.account.models import EmailAddress
from .email_utils import (
    EmailDeliveryError,
    send_welcome_email,
    send_client_code_email,
    send_password_reset_email,
    send_email,
    build_branded_html,
)
from .jwt_utils import encode_jwt, decode_jwt
from .authentication import JWTAuthentication
from participants.codes import ensure_client_code, new_client_code
from participants.models import Participant
from profiles.models import Profile, normalize_rut
from services.status import ClientStatus, get_service_projection, get_service_projections
from services.models import Sample, ServiceRequest, ServiceStatusLog
from reception.models import ReceptionAccessLog
from services.views import is_step_back
from django.db.models import OuterRef, Subquery
from .models import (
    ANONYMIZED_USERNAME_PREFIX, AVATAR_COLORS, AVATAR_FIGURES, AppUser, PasswordResetToken, RevokedToken, Role,
    WelcomeStatus,
)
from .email_validation import is_valid_registration_name, validate_registration_email
from .username_validation import normalize_registration_username
from .audit import audit
from .csrf import CSRF_COOKIE_NAME, CSRFDoubleSubmitMixin, cookie_session_jti, set_csrf_cookie
from .roles import (
    is_admin,
    is_analyst,
    is_admin_or_analyst,
    grant_analyst_role,
    revoke_analyst_role,
    grant_reception_role,
    revoke_reception_role,
)
import json
import re
import threading
import uuid
import logging
from html import escape

logger = logging.getLogger(__name__)


def normalize_cl_phone(raw: str):
    """Normaliza teléfonos móviles de Chile a formato +569XXXXXXXX.
    Acepta variantes comunes: +569XXXXXXXX, 569XXXXXXXX, 09XXXXXXXX, 9XXXXXXXX.
    Retorna el número normalizado o None si no es válido.
    """
    if not raw:
        return None
    s = raw.strip().replace(" ", "").replace("-", "")
    # +569XXXXXXXX
    if re.fullmatch(r"\+569\d{8}", s):
        return s
    # 569XXXXXXXX
    if re.fullmatch(r"569\d{8}", s):
        return "+" + s
    # 09XXXXXXXX
    if re.fullmatch(r"09\d{8}", s):
        return "+569" + s[2:]
    # 9XXXXXXXX
    if re.fullmatch(r"9\d{8}", s):
        return "+56" + s
    return None


def issue_auth_cookie(resp, user):
    """Emite el JWT en cookie HttpOnly y registra el login; compartido por login local y Google.

    Es una cookie de sesión (muere al cerrar el navegador) y el token vence a las JWT_EXPIRATION_HOURS.
    """
    payload = {
        "sub": str(user.id),
        "email": user.email,
        # Changes with the password hash, so a password change ends every older session.
        "sah": user.get_session_auth_hash(),
        # Changes with the functional role, so a role change ends every older session.
        "tv": AppUser.objects.filter(django_user=user).values_list("token_version", flat=True).first() or 0,
    }
    token = encode_jwt(payload)  # Fills in payload["jti"], which the CSRF token is bound to.
    cookie_name = getattr(settings, 'AUTH_COOKIE_NAME', 'access_token')
    samesite = getattr(settings, 'AUTH_COOKIE_SAMESITE', 'Lax')
    secure = bool(getattr(settings, 'AUTH_COOKIE_SECURE', False))
    resp.set_cookie(cookie_name, token, httponly=True, samesite=samesite, secure=secure, path='/')
    set_csrf_cookie(resp, payload["jti"])
    resp["Cache-Control"] = "no-store"
    update_last_login(None, user)
    audit('session_opened', user=user.pk)
    return resp


class CsrfCookieAPIView(APIView):
    """Vuelve a emitir la cookie CSRF de la sesión actual (p. ej. sesiones abiertas antes de que existiera).

    Es el patrón double-submit firmado: el SPA lee la cookie y la envía como
    `X-CSRFToken` en las peticiones mutables. Sin sesión no hay nada que firmar.
    """
    authentication_classes = []
    permission_classes = []

    def get(self, request):
        resp = Response({"success": True})
        jti = cookie_session_jti(request)
        if jti:
            set_csrf_cookie(resp, jti)
        return resp


@method_decorator(csrf_exempt, name='dispatch')
class LoginAPIView(APIView):
    authentication_classes = []
    permission_classes = []
    throttle_scope = 'login'

    def post(self, request):
        try:
            # Obtiene el cuerpo de la petición y lo decodifica de JSON
            data = json.loads(request.body)
            username = data.get('username')
            password = data.get('password')
            identifier = username.strip() if isinstance(username, str) else username

            # Resolve both public usernames and legacy email identifiers before
            # authenticating so the backend receives the stored username.
            resolved_user = None
            if isinstance(identifier, str) and identifier:
                resolved_user = User.objects.filter(username__iexact=identifier).first()
                if not resolved_user:
                    resolved_user = User.objects.filter(email__iexact=identifier).first()
            auth_username = resolved_user.username if resolved_user else identifier

            # Autentica al usuario usando las credenciales
            user = authenticate(request, username=auth_username, password=password)

            if user is not None:
                # Verificar email confirmado con allauth
                if getattr(settings, 'REQUIRE_EMAIL_VERIFICATION', False):
                    is_verified = EmailAddress.objects.filter(user=user, email=user.email, verified=True).exists()
                    if not is_verified:
                        return Response({
                            "error": "Tu cuenta aún no ha sido verificada. Revisa tu correo para completar la verificación.",
                            "requires_verification": True
                        }, status=400)

                resp = Response({"mensaje": "Inicio de sesión exitoso", "success": True})
                return issue_auth_cookie(resp, user)
            # Respuesta genérica: no revela si el correo existe ni si la contraseña es correcta
            audit('login_failed', request)
            return Response({"success": False, "error": "Credenciales inválidas"}, status=400)
        except json.JSONDecodeError:
            # Maneja el error si el formato JSON es incorrecto
            return Response({"error": "Formato de solicitud inválido"}, status=400)
        except Exception:
            logger.exception("Error inesperado en LoginAPIView")
            return Response({"error": "Error interno del servidor"}, status=500)


USERNAME_CHANGE_EVERY = timedelta(days=30)


def _next_username_change(app_user):
    return app_user.username_changed_at + USERNAME_CHANGE_EVERY if app_user.username_changed_at else None


class MeAPIView(CSRFDoubleSubmitMixin, APIView):
    """Retorna datos básicos del usuario autenticado (JWT); PATCH cambia su username o su avatar."""
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated]

    def patch(self, request):
        locked = evaluation_account_locked(request.user)
        if locked:
            return locked
        if not isinstance(request.data, dict) or not request.data or not set(request.data) <= {'username', 'avatar'}:
            return Response({"error": "Solo se puede cambiar username o avatar"}, status=status.HTTP_400_BAD_REQUEST)
        u = request.user
        app_user = AppUser.objects.filter(django_user=u).first()
        avatar = request.data.get('avatar')
        if avatar is not None:
            if (
                app_user is None or not isinstance(avatar, dict) or set(avatar) != {'color', 'figure'}
                or avatar['color'] not in dict(AVATAR_COLORS) or avatar['figure'] not in dict(AVATAR_FIGURES)
            ):
                return Response({"error": "Avatar inválido"}, status=status.HTTP_400_BAD_REQUEST)
        username = None
        if 'username' in request.data:
            if app_user is None:
                return Response({"error": "Cuenta sin perfil"}, status=status.HTTP_400_BAD_REQUEST)
            try:
                username = normalize_registration_username(request.data['username'])
            except ValueError as exc:
                return Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        try:
            with transaction.atomic():
                if username is not None and username != u.username:
                    next_change = _next_username_change(app_user)
                    if next_change and next_change > timezone.now():
                        return Response({
                            "error": "Solo puedes cambiar tu nombre de usuario una vez cada 30 días",
                            "username_next_change_at": next_change.isoformat().replace('+00:00', 'Z'),
                        }, status=status.HTTP_429_TOO_MANY_REQUESTS)
                    if User.objects.filter(username__iexact=username).exclude(pk=u.pk).exists():
                        return Response({"error": "Ese nombre de usuario ya está en uso", "username_exists": True},
                                        status=status.HTTP_409_CONFLICT)
                    u.username = username
                    u.save(update_fields=['username'])
                    app_user.username_changed_at = timezone.now()
                if avatar is not None:
                    app_user.avatar_color, app_user.avatar_figure = avatar['color'], avatar['figure']
                if app_user is not None:
                    app_user.save(update_fields=['avatar_color', 'avatar_figure', 'username_changed_at'])
        except IntegrityError:  # two requests raced for the same name
            return Response({"error": "Ese nombre de usuario ya está en uso", "username_exists": True},
                            status=status.HTTP_409_CONFLICT)
        return self.get(request)

    def get(self, request):
        u = request.user

        projection = get_service_projection(u)

        app_user = AppUser.objects.filter(django_user=u).select_related('role').first()
        functional_role = app_user.role.code if app_user else None
        admin_flag = functional_role == Role.Code.ADMIN
        analyst_flag = functional_role == Role.Code.ANALISTA
        reception_flag = functional_role == Role.Code.RECEPCION
        data_roles = [functional_role] if functional_role else []
        if admin_flag:
            user_type = "admin"
        elif analyst_flag:
            user_type = "analyst"
        elif reception_flag:
            user_type = "reception"
        else:
            user_type = "user"
        data = {
            "id": u.id,
            "username": u.username,
            "email": u.email,
            "first_name": u.first_name,
            "last_name": u.last_name,
            "is_staff": u.is_staff,
            "is_superuser": u.is_superuser,
            "is_admin": admin_flag,
            "is_analyst": analyst_flag,
            "is_reception": reception_flag,
            "roles": data_roles,
            "user_type": user_type,
            "service_status": projection.service_status,
            "can_view_results": projection.can_view_results,
            # True once the client submitted RUT/phone to start a purchase (POST auth/me/purchase-profile/).
            "purchase_profile_complete": Profile.objects.filter(user=u, rut__isnull=False).exists(),
            # False for Google-only accounts: the UI asks for Google re-auth instead of a password.
            "has_password": u.has_usable_password(),
            # The client's own Sample ID (issued with the purchase data); shown on /no-purchased.
            "client_code": Participant.objects.filter(user=u).values_list('participant_code', flat=True).first(),
            "avatar": {"color": app_user.avatar_color, "figure": app_user.avatar_figure} if app_user else None,
            # When the client may rename again; None means now.
            "username_next_change_at": next_change.isoformat().replace('+00:00', 'Z')
            if app_user and (next_change := _next_username_change(app_user)) and next_change > timezone.now() else None,
        }
        # Evitar cacheo del perfil actual
        resp = Response({"user": data})
        resp["Cache-Control"] = "no-store"
        return resp


PURCHASE_NAME_MAX_LENGTH = 30

# The usability evaluation's accounts are shared by many people (genoma/evaluation_accounts.py): none of them
# may change, delete or fill one in for the rest.
EVALUATION_EMAIL_SUFFIX = '@prueba.genomia.cl'


def evaluation_account_locked(user):
    """A 403 for a shared evaluation account, None for anyone else."""
    if (getattr(user, 'email', '') or '').lower().endswith(EVALUATION_EMAIL_SUFFIX):
        return Response({"error": "Esta es una cuenta de prueba compartida: no se puede modificar."},
                        status=status.HTTP_403_FORBIDDEN)
    return None



class PurchaseProfileAPIView(CSRFDoubleSubmitMixin, APIView):
    """Datos que se piden recién al iniciar la compra (Ley 21.719: no en el registro).

    Guarda nombre legal, RUT y teléfono (Profile) y sexo/año de nacimiento (Participant),
    y emite el Sample ID del cliente.
    """
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated]
    throttle_scope = 'register'

    def post(self, request):
        locked = evaluation_account_locked(request.user)
        if locked:
            return locked
        user = request.user
        if not AppUser.objects.filter(django_user=user, role__code=Role.Code.CLIENTE).exists():
            return Response({"error": "Solo los clientes pueden iniciar una compra"}, status=status.HTTP_403_FORBIDDEN)
        data = request.data if isinstance(request.data, dict) else {}

        nombre = data.get('nombre').strip() if isinstance(data.get('nombre'), str) else ''
        apellido = data.get('apellido').strip() if isinstance(data.get('apellido'), str) else ''
        if not all(is_valid_registration_name(name) and len(name) <= PURCHASE_NAME_MAX_LENGTH
                   for name in (nombre, apellido)):
            return Response({"error": f"Nombres y apellidos son obligatorios, válidos y de hasta "
                                      f"{PURCHASE_NAME_MAX_LENGTH} caracteres"},
                            status=status.HTTP_400_BAD_REQUEST)
        rut = normalize_rut(data.get('rut'))
        if rut is None:
            return Response({"error": "El RUT no es válido (formato 12345678-K)"}, status=status.HTTP_400_BAD_REQUEST)
        phone = normalize_cl_phone(data.get('telefono') if isinstance(data.get('telefono'), str) else '')
        if phone is None:
            return Response({"error": "El teléfono debe tener formato +569XXXXXXXX"}, status=status.HTTP_400_BAD_REQUEST)
        sex = data.get('sexoAlNacer')
        if sex not in Participant.SexAtBirth.values:
            return Response({"error": "Sexo no válido"}, status=status.HTTP_400_BAD_REQUEST)
        year = data.get('anioNacimiento')
        if type(year) is not int or not 1900 <= year <= timezone.now().year:
            return Response({"error": "Año de nacimiento no válido"}, status=status.HTTP_400_BAD_REQUEST)

        # The RUT is what reception verifies against the ID card, so it is set once.
        if Profile.objects.filter(user=user, rut__isnull=False).exists():
            return Response({"error": "Tus datos de compra ya fueron registrados"}, status=status.HTTP_409_CONFLICT)
        rut_taken = Response({"error": "Este RUT ya está registrado", "rut_exists": True},
                             status=status.HTTP_400_BAD_REQUEST)
        if Profile.objects.filter(rut=rut).exists():
            return rut_taken

        try:
            with transaction.atomic():
                user.first_name, user.last_name = nombre[:150], apellido[:150]
                user.save(update_fields=['first_name', 'last_name'])
                Profile.objects.update_or_create(user=user, defaults={'rut': rut, 'phone': phone})
                code = ensure_client_code(user)
                Participant.objects.filter(user=user).update(sex_at_birth=sex, birth_year=year)
        except IntegrityError:
            return rut_taken

        email_sent = send_client_code_email(user, code)
        return Response({"success": True, "clientCode": code, "emailSent": email_sent},
                        status=status.HTTP_201_CREATED)


class ChangePasswordAPIView(CSRFDoubleSubmitMixin, APIView):
    """Permite a un usuario autenticado cambiar su contraseña."""
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated]

    def post(self, request):
        locked = evaluation_account_locked(request.user)
        if locked:
            return locked
        try:
            data = json.loads(request.body or '{}')
            current_password = data.get('current_password', '')
            new_password = data.get('new_password', '')
            confirm_password = data.get('confirm_password', '')

            # Validaciones básicas
            if not all([current_password, new_password, confirm_password]):
                return Response(
                    {"error": "Todos los campos son obligatorios"},
                    status=status.HTTP_400_BAD_REQUEST
                )

            # Verificar que las contraseñas nuevas coincidan
            if new_password != confirm_password:
                return Response(
                    {"error": "Las contraseñas nuevas no coinciden"},
                    status=status.HTTP_400_BAD_REQUEST
                )

            # Verificar que la contraseña actual sea correcta
            user = request.user
            if not user.check_password(current_password):
                return Response(
                    {"error": "La contraseña actual es incorrecta"},
                    status=status.HTTP_400_BAD_REQUEST
                )

            # Validar la nueva contraseña con las mismas reglas del registro
            password_errors = RegisterAPIView().validate_password(new_password)
            if password_errors:
                return Response(
                    {"error": password_errors},
                    status=status.HTTP_400_BAD_REQUEST
                )

            # Verificar que la nueva contraseña no sea igual a la actual
            if current_password == new_password:
                return Response(
                    {"error": "La nueva contraseña debe ser diferente a la actual"},
                    status=status.HTTP_400_BAD_REQUEST
                )

            # Cambiar la contraseña
            user.set_password(new_password)
            user.save()

            # Older sessions die with the old password hash; this one gets a fresh cookie.
            return issue_auth_cookie(Response(
                {"success": True, "message": "Contraseña actualizada exitosamente"},
                status=status.HTTP_200_OK
            ), user)

        except json.JSONDecodeError:
            return Response(
                {"error": "Formato de solicitud inválido"},
                status=status.HTTP_400_BAD_REQUEST
            )
        except Exception as e:
            return Response(
                {"error": "Error interno del servidor"},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )


def _anonymize_user(user):
    """Account deletion for someone whose records must stay (genomic data, purchases, lab trail).

    Everything that says who the person is goes: name, email, username, password, RUT, phone and the
    Google identity. The Sample ID and sample codes they were sent are replaced, so their genomic data
    stays for research but can no longer be traced back to them.
    """
    participant = Participant.objects.filter(user=user).first()
    if participant:
        participant.participant_code = new_client_code()
        participant.save(update_fields=['participant_code'])
        for n, sample in enumerate(Sample.objects.filter(participant=participant).order_by('created_at', 'pk'), 1):
            sample.sample_code = participant.participant_code if n == 1 else f'{participant.participant_code}-{n}'
            sample.save(update_fields=['sample_code'])
    Profile.objects.filter(user=user).delete()
    EmailAddress.objects.filter(user=user).delete()
    PasswordResetToken.objects.filter(user=user).delete()
    AppUser.objects.filter(django_user=user).update(oidc_issuer=None, oidc_subject=None)
    user.username = f'{ANONYMIZED_USERNAME_PREFIX}{uuid.uuid4().hex[:12]}'
    user.email = user.first_name = user.last_name = ''
    user.set_unusable_password()
    user.is_active = False
    user.save()


class DeleteAccountAPIView(CSRFDoubleSubmitMixin, APIView):
    """Permite a un usuario eliminar su cuenta tras confirmarlo."""
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated]

    def delete(self, request):
        locked = evaluation_account_locked(request.user)
        if locked:
            return locked
        try:
            data = json.loads(request.body or '{}')
        except json.JSONDecodeError:
            return Response(
                {"error": "Formato de solicitud invalido"},
                status=status.HTTP_400_BAD_REQUEST
            )

        password = data.get('password', '')
        confirmation = (data.get('confirmation') or '').strip().lower()
        user = request.user

        if confirmation != 'eliminar':
            return Response(
                {"error": 'Debes escribir "ELIMINAR" para confirmar'},
                status=status.HTTP_400_BAD_REQUEST
            )

        if user.has_usable_password():
            if not password:
                return Response(
                    {"error": "Debes ingresar tu contrasena actual"},
                    status=status.HTTP_400_BAD_REQUEST
                )
            if not user.check_password(password):
                return Response(
                    {"error": "Contrasena incorrecta"},
                    status=status.HTTP_400_BAD_REQUEST
                )
        else:
            # Google-only account: re-authenticate with a fresh Google sign-in instead of a password.
            from .google_auth import is_fresh_google_reauth
            if not is_fresh_google_reauth(user, data.get('googleCredential')):
                return Response(
                    {"error": "Vuelve a ingresar con Google para confirmar", "requires_google_reauth": True},
                    status=status.HTTP_400_BAD_REQUEST
                )

        user_id = user.pk  # delete() clears it
        try:
            try:
                with transaction.atomic():
                    user.delete()
                audit('account_deleted', request, user=user_id)
            except ProtectedError:
                # Records that must be kept point at this user: de-identify instead of deleting.
                with transaction.atomic():
                    _anonymize_user(user)
                audit('account_anonymized', request, user=user_id)
        except Exception:
            logger.exception("DeleteAccountAPIView failed")
            return Response(
                {"error": "No se pudo eliminar la cuenta"},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )

        return Response(
            {"success": True, "message": "Cuenta eliminada correctamente"},
            status=status.HTTP_200_OK
        )


class LogoutAPIView(CSRFDoubleSubmitMixin, APIView):
    """Logout con revocación real: marca el jti del token en la blacklist y limpia la cookie."""
    authentication_classes = []
    permission_classes = []

    def post(self, request):
        cookie_name = getattr(settings, 'AUTH_COOKIE_NAME', 'access_token')
        token = request.COOKIES.get(cookie_name)
        if token:
            try:
                payload = decode_jwt(token)
                jti = payload.get('jti')
                if jti:
                    exp_dt = datetime.fromtimestamp(payload['exp'], tz=dt_timezone.utc)
                    RevokedToken.objects.get_or_create(jti=jti, defaults={'expires_at': exp_dt, 'user_id': payload.get('sub')})
                    audit('session_revoked', request, user=payload.get('sub'))
                # An expired token is rejected by its signature check, so its blacklist row is dead weight.
                RevokedToken.objects.filter(expires_at__lt=timezone.now()).delete()
            except Exception as e:
                logger.warning("LogoutAPIView.decode_jwt failed: %s", repr(e))
        resp = Response({"success": True})
        resp.delete_cookie(cookie_name, path='/', samesite=getattr(settings, 'AUTH_COOKIE_SAMESITE', 'Lax'))
        resp.delete_cookie(CSRF_COOKIE_NAME, path='/', samesite=getattr(settings, 'AUTH_COOKIE_SAMESITE', 'Lax'))
        resp["Cache-Control"] = "no-store"
        return resp


class ContactAPIView(APIView):
    """Recibe mensajes del formulario de contacto y los envía por correo."""
    authentication_classes = []
    permission_classes = []
    throttle_scope = 'contact'

    def post(self, request):
        # Intentar leer JSON, si falla, usar form-encoded
        try:
            data = json.loads(request.body or '{}')
        except json.JSONDecodeError:
            data = request.POST or {}

        nombre = (data.get('nombre') or '').strip()
        email = (data.get('email') or '').strip().lower()
        mensaje = (data.get('mensaje') or '').strip()

        # Validaciones básicas
        errors = {}
        if not nombre:
            errors['nombre'] = 'El nombre es obligatorio.'
        if not email or not re.match(r'^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$', email):
            errors['email'] = 'El correo electrónico no es válido.'
        if not mensaje or len(mensaje) < 5:
            errors['mensaje'] = 'El mensaje es demasiado corto.'

        if errors:
            return Response({"ok": False, "errors": errors}, status=status.HTTP_400_BAD_REQUEST)

        # Construir contenidos
        subject = f"Nuevo mensaje de contacto de {nombre}"
        text_body = (
            f"Nombre: {nombre}\n"
            f"Email: {email}\n\n"
            f"Mensaje:\n{mensaje}\n"
        )

        safe_nombre = escape(nombre)
        safe_email = escape(email, quote=True)
        safe_mensaje = escape(mensaje)
        inner_html = f"""
          <p><strong>Nombre:</strong> {safe_nombre}</p>
          <p><strong>Email:</strong> {safe_email}</p>
          <div style=\"margin-top:16px; padding:12px; background:#f9fafb; border:1px solid #e5e7eb; border-radius:8px;\">
            <div style=\"font-weight:600; color:#374151; margin-bottom:8px;\">Mensaje</div>
            <div style=\"white-space:pre-wrap; color:#111827;\">{safe_mensaje}</div>
          </div>
        """
        html_body = build_branded_html(inner_html=inner_html, title_text="Nuevo mensaje de contacto")

        # Enviar el correo al buzón de GenomIA
        recipient = 'seqgenomia@gmail.com'
        ok = False
        try:
            ok = send_email(to_email=recipient, subject=subject, html_body=html_body, text_body=text_body)
        except Exception as e:
            ok = False

        if not ok:
            return Response({"ok": False, "error": "No se pudo enviar el mensaje en este momento."}, status=status.HTTP_502_BAD_GATEWAY)

        return Response({"ok": True, "message": "Mensaje enviado correctamente."}, status=status.HTTP_200_OK)


def _email_validation_response(result):
    return Response(result.as_api_error(), status=status.HTTP_400_BAD_REQUEST)


class RegistrationEmailValidationAPIView(APIView):
    """Validate a registration email without exposing server-side blocklist details."""

    authentication_classes = []
    permission_classes = []
    throttle_scope = 'register_email_validation'

    def post(self, request):
        try:
            data = json.loads(request.body or '{}')
        except (TypeError, json.JSONDecodeError):
            return Response({"error": "El correo no es válido."}, status=status.HTTP_400_BAD_REQUEST)

        raw_email = (data.get('email') or data.get('correo')) if isinstance(data, dict) else None
        validation = validate_registration_email(raw_email)
        if not validation.valid:
            return _email_validation_response(validation)

        return Response(
            {
                "valid": True,
                "normalized_email": validation.normalized_email,
            },
            status=status.HTTP_200_OK,
        )


class ResendVerificationAPIView(APIView):
    """Send a fresh confirmation link; the answer never tells whether the address exists or is verified."""

    authentication_classes = []
    permission_classes = []
    throttle_scope = 'resend'

    def post(self, request):
        try:
            data = request.data
        except ParseError:
            data = {}
        email = data.get('email') if isinstance(data, dict) else None
        if isinstance(email, str) and email.strip():
            address = EmailAddress.objects.select_related('user').filter(
                email__iexact=email.strip(), user__email__iexact=email.strip(), verified=False,
            ).first()
            if address:
                try:
                    address.send_confirmation(request, signup=True)
                except EmailDeliveryError:
                    logger.warning("Resend verification delivery failed (domain=%s)", address.email.rsplit('@', 1)[-1])
        return Response({"success": True})


@method_decorator(csrf_exempt, name='dispatch')
class RegisterAPIView(APIView):
    # Public: a stale auth cookie must not turn this into a 403.
    authentication_classes = []
    throttle_scope = 'register'

    def post(self, request):
        try:
            data = json.loads(request.body)
            if not isinstance(data, dict):
                return Response({"error": "Formato de solicitud inválido"}, status=status.HTTP_400_BAD_REQUEST)

            try:
                normalized_username = normalize_registration_username(data.get('username'))
            except ValueError as exc:
                return Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

            nombre = data.get('nombre') if isinstance(data.get('nombre'), str) else ''
            apellido = data.get('apellido') if isinstance(data.get('apellido'), str) else ''
            correo = data.get('correo') if isinstance(data.get('correo'), str) else ''
            contraseña = data.get('contraseña', '')
            repetir_contraseña = data.get('repetirContraseña', '')
            terminos = data.get('terminos', False)
            # RUT y teléfono ya no se piden aquí (Ley 21.719): se piden al iniciar la compra.

            nombre = nombre.strip()
            apellido = apellido.strip()
            correo = correo.strip().lower()

            # Validaciones básicas
            if not correo:
                return Response({"error": "El correo no es válido."}, status=status.HTTP_400_BAD_REQUEST)
            if (
                not isinstance(contraseña, str)
                or not contraseña
                or not isinstance(repetir_contraseña, str)
                or not repetir_contraseña
            ):
                return Response({"error": "Todos los campos son obligatorios"}, status=status.HTTP_400_BAD_REQUEST)

            if nombre and not is_valid_registration_name(nombre):
                return Response({"error": "El nombre no es válido"}, status=status.HTTP_400_BAD_REQUEST)
            if apellido and not is_valid_registration_name(apellido):
                return Response({"error": "El apellido no es válido"}, status=status.HTTP_400_BAD_REQUEST)
            
            if not terminos:
                return Response({"error": "Debes aceptar los términos y condiciones"}, status=status.HTTP_400_BAD_REQUEST)
            
            if contraseña != repetir_contraseña:
                return Response({"error": "Las contraseñas no coinciden"}, status=status.HTTP_400_BAD_REQUEST)
            
            # Validación de contraseña
            password_errors = self.validate_password(contraseña)
            if password_errors:
                return Response({"error": password_errors}, status=status.HTTP_400_BAD_REQUEST)
            
            # Validate email syntax and MX records again before creating a user.
            email_validation = validate_registration_email(correo)
            if not email_validation.valid:
                return _email_validation_response(email_validation)
            correo = email_validation.normalized_email

            require_email_verification = bool(getattr(settings, 'REQUIRE_EMAIL_VERIFICATION', False))

            # Verificar identificadores existentes con comparación insensible a mayúsculas.
            if User.objects.filter(username__iexact=normalized_username).exists():
                return Response({
                    "error": "Este nombre de usuario ya está registrado",
                    "username_exists": True
                }, status=status.HTTP_400_BAD_REQUEST)

            if User.objects.filter(email__iexact=correo).exists():
                return Response({
                    "error": "Este correo ya está registrado",
                    "email_exists": True
                }, status=status.HTTP_400_BAD_REQUEST)

            # Crear el usuario y su confirmación de correo como una sola operación.
            try:
                with transaction.atomic():
                    user = User.objects.create_user(
                        username=normalized_username,
                        email=correo,
                        password=contraseña,
                        first_name=nombre,
                        last_name=apellido,
                    )
                    if require_email_verification:
                        # Keep the allauth confirmation record in the same transaction
                        # as the user/profile so delivery failures roll everything back.
                        email_address = EmailAddress.objects.add_email(
                            request,
                            user,
                            correo,
                            confirm=True,
                            signup=True,
                        )
                        # The direct manager API does not mark a new address primary.
                        if not email_address.primary:
                            EmailAddress.objects.filter(user=user, primary=True).exclude(
                                pk=email_address.pk
                            ).update(primary=False)
                            email_address.primary = True
                            email_address.save(update_fields=['primary'])
            except IntegrityError:
                if User.objects.filter(username__iexact=normalized_username).exists():
                    return Response({
                        "error": "Este nombre de usuario ya está registrado",
                        "username_exists": True
                    }, status=status.HTTP_400_BAD_REQUEST)
                if User.objects.filter(email__iexact=correo).exists():
                    return Response({
                        "error": "Este correo ya está registrado",
                        "email_exists": True
                    }, status=status.HTTP_400_BAD_REQUEST)
                return Response(
                    {"error": "No se pudo completar el registro. Inténtalo nuevamente."},
                    status=status.HTTP_400_BAD_REQUEST,
                )


            if not require_email_verification:
                try:
                    welcome_sent = bool(send_welcome_email(user))
                except Exception as e:
                    welcome_sent = False
                    print(f"Error enviando email de bienvenida: {e}")
                if welcome_sent:
                    try:
                        WelcomeStatus.objects.update_or_create(
                            user=user,
                            defaults={"welcome_sent": True, "sent_at": timezone.now()},
                        )
                    except Exception as e:
                        logger.warning("RegisterAPIView.mark_welcome_sent failed: %s", repr(e))

            requires_verif = require_email_verification
            mensaje = "Usuario registrado exitosamente"
            if requires_verif:
                mensaje = "Usuario registrado exitosamente. Debes verificar tu cuenta desde tu correo para poder continuar."

            return Response({
                "mensaje": mensaje, 
                "success": True,
                "user_id": user.id,
                "username": user.username,
                "requires_verification": requires_verif
            }, status=status.HTTP_201_CREATED)
            
        except EmailDeliveryError:
            logger.exception("RegisterAPIView verification email delivery failed")
            return Response(
                {
                    "error": "No pudimos enviar el correo de verificación. Inténtalo nuevamente.",
                    "email_delivery_failed": True,
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        except json.JSONDecodeError:
            return Response({"error": "Formato de solicitud inválido"}, status=status.HTTP_400_BAD_REQUEST)
        except IntegrityError:
            # Do not attribute an unrelated race or storage failure to the email.
            return Response(
                {"error": "No se pudo completar el registro. Inténtalo nuevamente."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        except Exception as e:
            return Response({"error": "Error interno del servidor"}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

    def validate_password(self, password):
        """Valida que la contraseña cumpla con los requisitos"""
        errors = []
        
        if len(password) < 10:
            errors.append("La contraseña debe tener al menos 10 caracteres")
        
        if not re.search(r'[A-Z]', password):
            errors.append("La contraseña debe contener al menos una letra mayúscula")
        
        if not re.search(r'[0-9]', password):
            errors.append("La contraseña debe contener al menos un número")
        
        if not re.search(r'[!@#$%^&*(),.?":{}|<>]', password):
            errors.append("La contraseña debe contener al menos un símbolo especial")
        
        return ". ".join(errors) if errors else None


@method_decorator(csrf_exempt, name='dispatch')
class PasswordResetRequestAPIView(APIView):
    authentication_classes = []
    throttle_scope = 'reset'

    def post(self, request):
        try:
            data = json.loads(request.body or '{}')
            email = (data.get('email') or '').strip().lower()
            if not email:
                return Response({"error": "Email es obligatorio"}, status=status.HTTP_400_BAD_REQUEST)

            # Mensaje genérico para no revelar existencia del correo
            generic_ok = {"message": "Si el correo está registrado, te enviaremos un enlace para restablecer tu contraseña."}

            user = User.objects.filter(email=email).first()
            if not user:
                return Response(generic_ok)

            # Crear token de restablecimiento
            from .models import PasswordResetToken
            expire_hours = int(getattr(settings, 'PASSWORD_RESET_EXPIRE_HOURS', getattr(settings, 'EMAIL_VERIFICATION_EXPIRE_HOURS', 24)))
            expires_at = timezone.now() + timedelta(hours=expire_hours)
            prt = PasswordResetToken.objects.create(user=user, expires_at=expires_at)

            # Link al frontend que abre el modal de reset
            frontend_base = getattr(settings, 'FRONTEND_DOMAIN', 'http://localhost:5173').rstrip('/')
            reset_url = f"{frontend_base}/login?token={prt.token}"

            # Sent off the request: a slow send only for registered emails would reveal who has an account.
            threading.Thread(target=send_password_reset_email, daemon=True, kwargs={
                'user_email': user.email, 'user_name': user.first_name or user.username, 'reset_url': reset_url,
            }).start()

            return Response(generic_ok)
        except Exception as e:
            return Response({"error": "Error interno del servidor"}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@method_decorator(csrf_exempt, name='dispatch')
class PasswordResetConfirmAPIView(APIView):
    authentication_classes = []

    def post(self, request):
        try:
            data = json.loads(request.body or '{}')
            token = (data.get('token') or '').strip()
            password = data.get('password') or ''
            confirm = data.get('confirmPassword') or ''

            if not token or not password or not confirm:
                return Response({"error": "Datos incompletos"}, status=status.HTTP_400_BAD_REQUEST)
            if password != confirm:
                return Response({"error": "Las contraseñas no coinciden"}, status=status.HTTP_400_BAD_REQUEST)

            # Validar políticas de password similares al registro
            errors = RegisterAPIView().validate_password(password)
            if errors:
                return Response({"error": errors}, status=status.HTTP_400_BAD_REQUEST)

            from .models import PasswordResetToken
            try:
                token = uuid.UUID(token)
            except ValueError:
                return Response({"error": "Token inválido"}, status=status.HTTP_400_BAD_REQUEST)
            prt = PasswordResetToken.objects.select_related('user').filter(token=token).first()
            if not prt:
                return Response({"error": "Token inválido"}, status=status.HTTP_400_BAD_REQUEST)
            if prt.is_expired:
                return Response({"error": "El enlace ha expirado"}, status=status.HTTP_400_BAD_REQUEST)

            # Claim the token atomically so two concurrent requests cannot both use it.
            if not PasswordResetToken.objects.filter(pk=prt.pk, used=False).update(used=True):
                return Response({"error": "El enlace ha expirado"}, status=status.HTTP_400_BAD_REQUEST)
            user = prt.user
            user.set_password(password)
            user.save()
            # Any other link still in a mailbox must not reset the new password.
            PasswordResetToken.objects.filter(user=user, used=False).update(used=True)

            return Response({"success": True})
        except Exception as e:
            return Response({"error": "Error interno del servidor"}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


class ManageAnalystRoleAPIView(CSRFDoubleSubmitMixin, APIView):
    """
    Permite a un ADMIN otorgar o revocar roles privilegiados (ANALISTA o RECEPCION).
    """
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated]

    def post(self, request):
        if not is_admin(request.user):
            return Response({"error": "No tienes permisos"}, status=status.HTTP_403_FORBIDDEN)
        try:
            data = json.loads(request.body or '{}')
        except json.JSONDecodeError:
            data = request.data or {}

        user_id = data.get("userId") or data.get("user_id")
        grant = data.get("grant")
        if user_id is None or type(grant) is not bool:
            return Response(
                {"error": "userId y grant (true/false) son obligatorios"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            target = User.objects.get(id=user_id)
        except User.DoesNotExist:
            return Response({"error": "Usuario no encontrado"}, status=status.HTTP_404_NOT_FOUND)
        # Granting or revoking would overwrite ADMIN and could leave the system without an admin.
        if AppUser.objects.filter(django_user=target, role__code=Role.Code.ADMIN).exists():
            return Response({"error": "No se puede cambiar el rol de un administrador"},
                            status=status.HTTP_409_CONFLICT)

        role_raw = (data.get("role") or data.get("rol") or "analyst")
        role_value = str(role_raw).strip().lower()
        if role_value in ("analyst", "analista"):
            target_role = "analyst"
        elif role_value in ("reception", "recepcion", "recepcionista"):
            target_role = "reception"
        else:
            return Response(
                {"error": "Rol invalido. Usa 'analyst' o 'reception'."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            # Keep the helper's row lock through the response snapshot.
            with transaction.atomic():
                if target_role == "analyst":
                    if grant:
                        grant_analyst_role(target)
                    else:
                        revoke_analyst_role(target)
                else:
                    if grant:
                        grant_reception_role(target)
                    else:
                        revoke_reception_role(target)
                functional_role = AppUser.objects.select_related("role").get(django_user=target).role.code
                response_data = {
                    "user_id": target.id,
                    "is_analyst": functional_role == Role.Code.ANALISTA,
                    "is_reception": functional_role == Role.Code.RECEPCION,
                    "role": target_role,
                    "roles": [functional_role],
                }
        except AppUser.DoesNotExist:
            return Response({"error": "Usuario sin rol funcional"}, status=status.HTTP_400_BAD_REQUEST)
        return Response(response_data)


class GetUsersAPIView(APIView):
    """Endpoint para obtener lista de usuarios (solo staff)."""
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated]

    def get(self, request):
        if not is_admin_or_analyst(request.user):
            return Response({"error": "No tienes permisos"}, status=status.HTTP_403_FORBIDDEN)

        user_is_analyst = is_analyst(request.user)

        if user_is_analyst:
            # Analysts see paid client services, which they advance via services/requests/<id>/advance/.
            # The lab works by Sample ID only (Ley 21.719): no name, email or RUT reaches this list.
            first_sample = Sample.objects.filter(service_request=OuterRef('pk')).order_by('created_at', 'pk')
            latest_log = ServiceStatusLog.objects.filter(request=OuterRef('pk')).order_by('-changed_at', '-pk')
            services = ServiceRequest.objects.filter(
                purchase__status__code='PAID',
                purchase__owner__django_user__is_active=True,
                purchase__owner__role__code=Role.Code.CLIENTE,
            ).annotate(
                sample=Subquery(first_sample.values('sample_code')[:1]),
                since=Subquery(latest_log.values('changed_at')[:1]),
                before=Subquery(latest_log.values('status__code')[1:2]),
            ).values('service_request_id', 'purchase__owner__django_user_id', 'status__code', 'sample', 'since', 'before')
            services = list(services)
            # reception's "Finalizar" for this exact Sample ID: newest per (client, code); staff name only
            received = {}
            for log in (ReceptionAccessLog.objects.select_related('actor__django_user')
                        .filter(action=ReceptionAccessLog.Action.COMPLETE,
                                target_user_id__in={s['purchase__owner__django_user_id'] for s in services})
                        .order_by('created_at', 'pk')):
                received[(log.target_user_id, log.query.upper())] = log
            def reception_mark(service):
                log = received.get((service['purchase__owner__django_user_id'], (service['sample'] or '').upper()))
                if not log:
                    return {"received_at": None, "received_by": None}
                staff = log.actor.django_user
                return {"received_at": log.created_at.isoformat(),
                        "received_by": f'{staff.first_name} {staff.last_name}'.strip() or staff.username}
            return Response([{
                "id": service['purchase__owner__django_user_id'],
                "service_request_id": service['service_request_id'],
                "service_status": service['status__code'],
                "sample_code": service['sample'],
                "status_since": service['since'].isoformat() if service['since'] else None,
                # the last move went backwards: the lab corrected this sample
                "step_back": is_step_back(service['status__code'], service['before']),
                **reception_mark(service),
            } for service in services])

        # Admin: información completa
        users = list(User.objects.filter(is_active=True).values(
            "id", "username", "email", "first_name", "last_name", "is_staff", "is_superuser",
            "date_joined", "last_login",
        ))
        user_ids = [user['id'] for user in users]
        roles_by_user = dict(AppUser.objects.filter(
            django_user_id__in=user_ids
        ).values_list('django_user_id', 'role__code'))
        paid = get_service_projections(user_ids)
        users_list = []
        for user in users:
            user_dict = dict(user)
            user_dict["service_status"] = (paid[user['id']].service_status
                                           if user['id'] in paid else ClientStatus.NO_PURCHASED)

            role_code = roles_by_user.get(user['id'])
            user_dict['roles'] = [role_code] if role_code else []
            user_dict['is_admin'] = role_code == Role.Code.ADMIN
            user_dict['is_analyst'] = role_code == Role.Code.ANALISTA
            user_dict['is_reception'] = role_code == Role.Code.RECEPCION

            users_list.append(user_dict)

        return Response(users_list)

class AdminStatsAPIView(APIView):
    """Endpoint para obtener estadísticas del sistema (solo staff)."""
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated]

    def get(self, request):
        # Verificar que sea staff
        if not is_admin_or_analyst(request.user):
            return Response({"error": "No tienes permisos"}, status=status.HTTP_403_FORBIDDEN)
        
        clients = User.objects.filter(is_active=True, app_user__role__code=Role.Code.CLIENTE)
        try:
            client_ids = list(clients.values_list('id', flat=True))
            projected = [projection.service_status for projection in get_service_projections(client_ids).values()]
            total_users = len(client_ids)
            analysis_count = projected.count(ClientStatus.COMPLETED)
            pending_reports = projected.count(ClientStatus.PENDING)
            
            payload = {
                "total_users": total_users,
                "pending_reports": pending_reports,
                "analysis_count": analysis_count,
                "last_update": timezone.now().strftime("%d/%m/%Y"),
            }
            resp = Response(payload)
            resp["Cache-Control"] = "no-store"
            return resp
        except Exception as e:
            print(f"Error en AdminStatsAPIView: {e}")
            # Devolver al menos los usuarios que podemos contar
            return Response({
                "total_users": clients.count(),
                "analysis_count": 0,
                "last_update": timezone.now().strftime("%d/%m/%Y"),
            })
