import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import { useAuth } from '@/lib/AuthContext';
import { toast } from 'sonner';

export default function PushNotificationNavigation() {
  const navigate = useNavigate();
  const { isAuthenticated } = useAuth();

  useEffect(() => {
    if (Capacitor.getPlatform() !== 'android') return undefined;

    let active = true;
    let listener;
    PushNotifications.addListener('pushNotificationActionPerformed', () => {
      if (!active) return;
      navigate(isAuthenticated
        ? '/Automations'
        : '/login?next=%2FAutomations');
    }).then((registeredListener) => {
      if (active) listener = registeredListener;
      else registeredListener.remove();
    }).catch(() => {
      toast.error('Não foi possível preparar a abertura dos avisos neste aparelho.');
    });

    return () => {
      active = false;
      listener?.remove();
    };
  }, [isAuthenticated, navigate]);

  return null;
}
