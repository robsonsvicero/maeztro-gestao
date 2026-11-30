/// <reference path="../deno.d.ts" />
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import webPush from 'npm:web-push@3.6.7';
import { createPushContent } from '../_shared/pushContent.js';

type AdminClient = ReturnType<typeof createClient<any>>;

const headers = {
  'content-type': 'application/json; charset=utf-8',
};

const reply = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers });

class PushProviderError extends Error {
  code: string;
  invalidSubscription: boolean;

  constructor(code: string, invalidSubscription = false) {
    super(code);
    this.code = code;
    this.invalidSubscription = invalidSubscription;
  }
}

const toBase64Url = (value: Uint8Array) => {
  let binary = '';
  for (const byte of value) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
};

const pemToArrayBuffer = (pem: string) => {
  const encoded = pem.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, '');
  const binary = atob(encoded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0)).buffer;
};

let cachedFcmToken: string | null = null;
let cachedFcmTokenExpiresAt = 0;

async function getFcmAccessToken() {
  if (cachedFcmToken && cachedFcmTokenExpiresAt > Date.now() + 60_000) {
    return cachedFcmToken;
  }

  const serializedAccount = Deno.env.get('FIREBASE_SERVICE_ACCOUNT_JSON');
  if (!serializedAccount) throw new PushProviderError('fcm_not_configured');

  let serviceAccount: { client_email?: string; private_key?: string; project_id?: string };
  try {
    serviceAccount = JSON.parse(serializedAccount);
  } catch {
    throw new PushProviderError('fcm_configuration_invalid');
  }
  if (!serviceAccount.client_email || !serviceAccount.private_key || !serviceAccount.project_id) {
    throw new PushProviderError('fcm_configuration_invalid');
  }

  const issuedAt = Math.floor(Date.now() / 1000);
  const tokenUrl = 'https://oauth2.googleapis.com/token';
  const jwtHeader = toBase64Url(new TextEncoder().encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const jwtClaim = toBase64Url(new TextEncoder().encode(JSON.stringify({
    iss: serviceAccount.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: tokenUrl,
    iat: issuedAt,
    exp: issuedAt + 3600,
  })));
  const unsignedToken = `${jwtHeader}.${jwtClaim}`;
  let privateKey: CryptoKey;
  try {
    privateKey = await crypto.subtle.importKey(
      'pkcs8',
      pemToArrayBuffer(serviceAccount.private_key),
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['sign'],
    );
  } catch {
    throw new PushProviderError('fcm_configuration_invalid');
  }
  const signature = new Uint8Array(await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    privateKey,
    new TextEncoder().encode(unsignedToken),
  ));
  const assertion = `${unsignedToken}.${toBase64Url(signature)}`;
  let tokenResponse: Response;
  try {
    tokenResponse = await fetch(tokenUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }),
    });
  } catch {
    throw new PushProviderError('fcm_auth_network_error');
  }
  if (!tokenResponse.ok) throw new PushProviderError('fcm_auth_rejected');

  const tokenPayload = await tokenResponse.json();
  if (typeof tokenPayload.access_token !== 'string' || !Number.isFinite(tokenPayload.expires_in)) {
    throw new PushProviderError('fcm_auth_response_invalid');
  }
  cachedFcmToken = tokenPayload.access_token;
  cachedFcmTokenExpiresAt = Date.now() + Number(tokenPayload.expires_in) * 1000;
  return cachedFcmToken;
}

async function sendFirebaseMessage(
  token: string,
  projectId: string,
  content: ReturnType<typeof createPushContent>,
) {
  const accessToken = await getFcmAccessToken();
  let response: Response;
  try {
    response = await fetch(
      `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/messages:send`,
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${accessToken}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          message: {
            token,
            notification: { title: content.title, body: content.body },
            data: { path: content.url },
            android: {
              priority: 'HIGH',
              notification: { channelId: 'maeztro-alerts' },
            },
          },
        }),
      },
    );
  } catch {
    throw new PushProviderError('fcm_network_error');
  }
  if (response.ok) return;

  let errorStatus = '';
  try {
    const body = await response.json();
    errorStatus = body?.error?.details?.find(
      (detail: { errorCode?: string }) => typeof detail.errorCode === 'string',
    )?.errorCode || body?.error?.status || '';
  } catch {
    errorStatus = '';
  }
  const invalidSubscription = ['UNREGISTERED', 'NOT_FOUND'].includes(errorStatus);
  throw new PushProviderError('fcm_delivery_rejected', invalidSubscription);
}

async function getIdentifier(
  admin: AdminClient,
  event: Record<string, unknown>,
) {
  const ruleKey = String(event.rule_key || '');
  const workspaceId = String(event.workspace_id || '');
  const entityId = typeof event.entity_id === 'string' ? event.entity_id : null;

  if (ruleKey.startsWith('students.') && event.entity_type === 'student' && entityId) {
    const { data, error } = await admin.from('student')
      .select('full_name')
      .eq('id', entityId)
      .eq('workspace_id', workspaceId)
      .maybeSingle();
    if (error) throw new Error('student_identifier_lookup_failed');
    return data?.full_name ? `Aluno: ${data.full_name}` : null;
  }

  if (ruleKey.startsWith('agenda.') && event.entity_type === 'lesson' && entityId) {
    const { data: lesson, error: lessonError } = await admin.from('lesson')
      .select('student_id,student_name')
      .eq('id', entityId)
      .eq('workspace_id', workspaceId)
      .maybeSingle();
    if (lessonError) throw new Error('lesson_identifier_lookup_failed');
    if (lesson?.student_name) return `Aluno: ${lesson.student_name}`;
    if (lesson?.student_id) {
      const { data: student, error: studentError } = await admin.from('student')
        .select('full_name')
        .eq('id', lesson.student_id)
        .eq('workspace_id', workspaceId)
        .maybeSingle();
      if (studentError) throw new Error('student_identifier_lookup_failed');
      return student?.full_name ? `Aluno: ${student.full_name}` : null;
    }
  }

  return null;
}

async function updateDelivery(
  admin: AdminClient,
  deliveryId: string,
  status: 'sent' | 'failed',
  errorCode: string | null,
) {
  const { error } = await admin.from('push_deliveries').update({
    status,
    last_error_code: errorCode,
    sent_at: status === 'sent' ? new Date().toISOString() : null,
    updated_at: new Date().toISOString(),
  }).eq('id', deliveryId);
  if (error) throw new Error('push_delivery_update_failed');
}

Deno.serve(async (request: Request) => {
  if (request.method !== 'POST') return reply(405, { error: 'Method not allowed' });

  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const suppliedSecret = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!serviceRoleKey || suppliedSecret !== serviceRoleKey) {
    return reply(401, { error: 'Unauthorized' });
  }

  const url = Deno.env.get('SUPABASE_URL');
  if (!url) return reply(500, { error: 'Push worker is not configured.' });

  const admin = createClient(url, serviceRoleKey, { auth: { persistSession: false } });
  try {
    const { data: deliveries, error: claimError } = await admin.rpc('claim_push_deliveries', { batch_size: 100 });
    if (claimError) throw new Error('push_delivery_claim_failed');
    if (!deliveries?.length) return reply(200, { success: true, claimed: 0, sent: 0, failed: 0 });

    const eventIds = [...new Set(deliveries.map((delivery: { event_id: string }) => delivery.event_id))];
    const subscriptionIds = [...new Set(deliveries.map((delivery: { subscription_id: string }) => delivery.subscription_id))];
    const [{ data: events, error: eventsError }, { data: subscriptions, error: subscriptionsError }] = await Promise.all([
      admin.from('automation_events')
        .select('id,user_id,workspace_id,rule_key,entity_type,entity_id')
        .in('id', eventIds),
      admin.from('push_subscriptions')
        .select('id,user_id,platform,endpoint,p256dh,auth,fcm_token')
        .in('id', subscriptionIds)
        .eq('enabled', true),
    ]);
    if (eventsError || subscriptionsError) throw new Error('push_delivery_lookup_failed');

    const userIds = [...new Set((events || []).map((event) => event.user_id))];
    const { data: preferences, error: preferencesError } = userIds.length
      ? await admin.from('push_preferences').select('user_id,show_identifier').in('user_id', userIds)
      : { data: [], error: null };
    if (preferencesError) throw new Error('push_preference_lookup_failed');

    const eventById = new Map((events || []).map((event) => [event.id, event]));
    const subscriptionById = new Map((subscriptions || []).map((subscription) => [subscription.id, subscription]));
    const preferenceByUser = new Map((preferences || []).map((preference) => [preference.user_id, preference]));
    let sent = 0;
    let failed = 0;

    for (const delivery of deliveries) {
      const event = eventById.get(delivery.event_id);
      const subscription = subscriptionById.get(delivery.subscription_id);
      if (!event || !subscription || event.user_id !== subscription.user_id) {
        await updateDelivery(admin, delivery.id, 'failed', 'recipient_unavailable');
        failed += 1;
        continue;
      }

      const showIdentifier = preferenceByUser.get(event.user_id)?.show_identifier === true;
      try {
        let identifier: string | null = null;
        if (showIdentifier) identifier = await getIdentifier(admin, event);
        const content = createPushContent(String(event.rule_key), showIdentifier, identifier || undefined);

        if (subscription.platform === 'web') {
          const vapidPublicKey = Deno.env.get('VAPID_PUBLIC_KEY');
          const vapidPrivateKey = Deno.env.get('VAPID_PRIVATE_KEY');
          const vapidSubject = Deno.env.get('VAPID_SUBJECT');
          if (!vapidPublicKey || !vapidPrivateKey || !vapidSubject) {
            throw new PushProviderError('web_push_not_configured');
          }
          webPush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);
          await webPush.sendNotification({
            endpoint: subscription.endpoint,
            keys: { p256dh: subscription.p256dh, auth: subscription.auth },
          }, JSON.stringify(content), { TTL: 3600, urgency: 'normal' });
        } else if (subscription.platform === 'android' && subscription.fcm_token) {
          const serializedAccount = Deno.env.get('FIREBASE_SERVICE_ACCOUNT_JSON');
          if (!serializedAccount) throw new PushProviderError('fcm_not_configured');
          let serviceAccount: { project_id?: string };
          try {
            serviceAccount = JSON.parse(serializedAccount);
          } catch {
            throw new PushProviderError('fcm_configuration_invalid');
          }
          if (!serviceAccount.project_id) throw new PushProviderError('fcm_configuration_invalid');
          await sendFirebaseMessage(subscription.fcm_token, serviceAccount.project_id, content);
        } else {
          throw new PushProviderError('push_platform_invalid');
        }

        await updateDelivery(admin, delivery.id, 'sent', null);
        sent += 1;
      } catch (error) {
        const statusCode = typeof error === 'object' && error !== null && 'statusCode' in error
          ? (error as { statusCode?: unknown }).statusCode
          : null;
        const providerError = error instanceof PushProviderError
          ? error
          : subscription.platform === 'web'
            ? new PushProviderError(
              'web_push_delivery_rejected',
              statusCode === 404 || statusCode === 410,
            )
            : new PushProviderError('push_provider_error');
        await updateDelivery(admin, delivery.id, 'failed', providerError.code);
        if (providerError.invalidSubscription) {
          const { error: disableError } = await admin.from('push_subscriptions')
            .update({ enabled: false, updated_at: new Date().toISOString() })
            .eq('id', subscription.id);
          if (disableError) throw new Error('push_subscription_update_failed');
        }
        failed += 1;
      }
    }

    return reply(200, { success: true, claimed: deliveries.length, sent, failed });
  } catch {
    console.error('Push delivery batch failed; queued internal automation events were retained.');
    return reply(500, { error: 'Push delivery failed.' });
  }
});
