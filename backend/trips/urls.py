from django.urls import path

from . import views

urlpatterns = [
    path("places", views.places),
    path("trips", views.trips),
    path("heatmap", views.heatmap),
]
