from django.urls import path

from services.views import AdvanceServiceStatusAPIView, ConfirmPaymentAPIView, RevertServiceStatusAPIView, ServiceHistoryAPIView

urlpatterns = [
    path('services/payments/', ConfirmPaymentAPIView.as_view(), name='service_payment_confirm'),
    path('services/requests/<uuid:request_id>/advance/', AdvanceServiceStatusAPIView.as_view(),
         name='service_status_advance'),
    path('services/requests/<uuid:request_id>/revert/', RevertServiceStatusAPIView.as_view(),
         name='service_status_revert'),
    path('services/requests/<uuid:request_id>/history/', ServiceHistoryAPIView.as_view(),
         name='service_status_history'),
]
