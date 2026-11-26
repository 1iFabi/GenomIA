from django.urls import path
from .views import ReceptionCompleteAPIView, ReceptionReceivedAPIView, ReceptionSearchAPIView, ReceptionVerifyRutAPIView

urlpatterns = [
    path('reception/search/', ReceptionSearchAPIView.as_view(), name='api_reception_search'),
    path('reception/verify-rut/', ReceptionVerifyRutAPIView.as_view(), name='api_reception_verify_rut'),
    path('reception/complete/', ReceptionCompleteAPIView.as_view(), name='api_reception_complete'),
    path('reception/received/', ReceptionReceivedAPIView.as_view(), name='api_reception_received'),
]
