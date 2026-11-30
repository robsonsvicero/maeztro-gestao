import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import { supabase } from '@/lib/supabaseClient';

const DEVICE_ID_KEY = 'maeztro.push.deviceId';

const getDeviceId = () => {
  let deviceId = window.localStorage.getItem(DEVICE_ID_KEY);
  if (!deviceId) {
    deviceId = window.crypto.randomUUID();
    window.localStorage.setItem(DEVICE_ID_KEY, deviceId);
  }
  return deviceId;
};

const saveSubscription = async (subscription) => {
  const { error } = await supabase.from('push_subscriptions').upsert({
    ...subscription,
    device_id: getDeviceId(),
    enabled: true,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'user_id,device_id' });
  if (error) throw error;
};

const decodeApplicationServerKey = (key) => {
  const padding = '='.repeat((4 - key.length % 4) % 4);
  const base64 = `${key}${padding}`.replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  return Uint8Array.from(raw, (character) => character.charCodeAt(0));
};

const registerAndroidDevice = async (userId) => {
  const permissions = await PushNotifications.checkPermissions();
  const result = permissions.receive === 'granted'
    ? permissions
    : await PushNotifications.requestPermissions();
  if (result.receive !== 'granted') {
    throw new Error('Permissão de notificações negada no Android.');
  }
  await PushNotifications.createChannel({
    id: 'maeztro-alerts',
    name: 'Avisos do MAEZTRO',
    description: 'Avisos de automações',
    importance: 5,
    visibility: 1,
  });

  let resolveRegistration;
  let rejectRegistration;
  const registration = new Promise((resolve, reject) => {
    resolveRegistration = resolve;
    rejectRegistration = reject;
  });
  const registrationListener = await PushNotifications.addListener('registration', ({ value }) => {
    saveSubscription({
      user_id: userId,
      platform: 'android',
      fcm_token: value,
      endpoint: null,
      p256dh: null,
      auth: null,
    }).then(resolveRegistration).catch(rejectRegistration);
  });
  const errorListener = await PushNotifications.addListener('registrationError', () => {
    rejectRegistration(new Error('Não foi possível registrar este aparelho no Firebase.'));
  });
  const timeout = window.setTimeout(() => {
    rejectRegistration(new Error('O Firebase não respondeu a tempo. Tente novamente.'));
  }, 15000);

  try {
    await PushNotifications.register();
    await registration;
  } finally {
    window.clearTimeout(timeout);
    await registrationListener.remove();
    await errorListener.remove();
  }
};

const registerWebDevice = async (userId) => {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    throw new Error('Este navegador não oferece suporte a notificações push.');
  }

  const isAppleMobile = /iPad|iPhone|iPod/.test(window.navigator.userAgent)
    || (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);
  const isInstalled = window.matchMedia('(display-mode: standalone)').matches
    || window.navigator.standalone === true;
  if (isAppleMobile && !isInstalled) {
    throw new Error('No iPhone, adicione o MAEZTRO à Tela de Início antes de ativar notificações.');
  }

  const applicationServerKey = import.meta.env.VITE_WEB_PUSH_PUBLIC_KEY;
  if (!applicationServerKey) {
    throw new Error('As notificações do site ainda não foram configuradas neste ambiente.');
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error('Permissão de notificações negada pelo navegador.');
  }

  const serviceWorker = await navigator.serviceWorker.register('/sw.js');
  let subscription = await serviceWorker.pushManager.getSubscription();
  if (!subscription) {
    subscription = await serviceWorker.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: decodeApplicationServerKey(applicationServerKey),
    });
  }

  const subscriptionData = subscription.toJSON();
  if (!subscriptionData.endpoint || !subscriptionData.keys?.p256dh || !subscriptionData.keys?.auth) {
    throw new Error('O navegador retornou uma inscrição incompleta. Tente novamente.');
  }

  await saveSubscription({
    user_id: userId,
    platform: 'web',
    endpoint: subscriptionData.endpoint,
    p256dh: subscriptionData.keys.p256dh,
    auth: subscriptionData.keys.auth,
    fcm_token: null,
  });
};

export const pushNotificationService = {
  getCurrentDevice: async (userId) => {
    const deviceId = getDeviceId();
    const { data, error } = await supabase.from('push_subscriptions')
      .select('device_id,platform,enabled')
      .eq('user_id', userId)
      .eq('device_id', deviceId)
      .maybeSingle();
    if (error) throw error;
    return {
      enabled: Boolean(data?.enabled),
      platform: data?.platform || null,
      permission: Capacitor.isNativePlatform()
        ? null
        : ('Notification' in window ? Notification.permission : 'unsupported'),
    };
  },

  enableCurrentDevice: async (userId) => {
    if (!userId) throw new Error('Entre na sua conta para ativar as notificações.');
    if (Capacitor.getPlatform() === 'android') {
      await registerAndroidDevice(userId);
      return;
    }
    await registerWebDevice(userId);
  },

  disableCurrentDevice: async (userId) => {
    const deviceId = getDeviceId();
    const { error } = await supabase.from('push_subscriptions')
      .delete()
      .eq('user_id', userId)
      .eq('device_id', deviceId);
    if (error) throw error;

    if (!Capacitor.isNativePlatform() && 'serviceWorker' in navigator) {
      const serviceWorker = await navigator.serviceWorker.getRegistration('/');
      const subscription = await serviceWorker?.pushManager.getSubscription();
      if (subscription && !(await subscription.unsubscribe())) {
        throw new Error('O aparelho foi removido da lista de entrega, mas o navegador não confirmou o cancelamento local.');
      }
    }
  },

  getPrivacyPreference: async (userId) => {
    const { data, error } = await supabase.from('push_preferences')
      .select('show_identifier')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw error;
    return data?.show_identifier === true;
  },

  setPrivacyPreference: async (userId, showIdentifier) => {
    const { error } = await supabase.from('push_preferences').upsert({
      user_id: userId,
      show_identifier: showIdentifier,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id' });
    if (error) throw error;
  },
};
