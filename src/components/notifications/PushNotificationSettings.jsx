import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, BellOff, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/lib/AuthContext';
import { pushNotificationService } from '@/modules/notifications/pushNotificationService';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';

export default function PushNotificationSettings() {
  const queryClient = useQueryClient();
  const { userId } = useAuth();
  const deviceQuery = useQuery({
    queryKey: ['pushDevice', userId],
    queryFn: () => pushNotificationService.getCurrentDevice(userId),
    enabled: Boolean(userId),
  });
  const privacyQuery = useQuery({
    queryKey: ['pushPrivacy', userId],
    queryFn: () => pushNotificationService.getPrivacyPreference(userId),
    enabled: Boolean(userId),
  });

  const deviceMutation = useMutation({
    mutationFn: (enabled) => enabled
      ? pushNotificationService.enableCurrentDevice(userId)
      : pushNotificationService.disableCurrentDevice(userId),
    onSuccess: async (_result, enabled) => {
      await queryClient.invalidateQueries({ queryKey: ['pushDevice', userId] });
      toast.success(enabled ? 'Notificações ativadas neste aparelho.' : 'Notificações desativadas neste aparelho.');
    },
    onError: (error) => toast.error(error.message || 'Não foi possível atualizar as notificações.'),
  });

  const privacyMutation = useMutation({
    mutationFn: (showIdentifier) => pushNotificationService.setPrivacyPreference(userId, showIdentifier),
    onSuccess: async (_result, showIdentifier) => {
      await queryClient.invalidateQueries({ queryKey: ['pushPrivacy', userId] });
      toast.success(showIdentifier ? 'Identificadores ativados nas notificações.' : 'Prévia privada ativada.');
    },
    onError: (error) => toast.error(error.message || 'Não foi possível salvar a preferência de privacidade.'),
  });

  const device = deviceQuery.data;
  const isBusy = deviceMutation.isPending || privacyMutation.isPending;

  return (
    <Card>
      <CardHeader className="border-b">
        <CardTitle className="flex items-center gap-2">
          <Bell className="h-5 w-5 text-[#094C7E]" />
          Notificações no aparelho
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-5 pt-5">
        <p className="max-w-3xl text-sm leading-6 text-slate-600 dark:text-slate-300">
          Receba avisos de automações mesmo quando o MAEZTRO estiver fechado. A ativação vale para este aparelho.
          No iPhone, instale o site pela opção “Adicionar à Tela de Início”.
        </p>

        {deviceQuery.error && (
          <p role="alert" className="text-sm text-red-700 dark:text-red-300">
            Não foi possível consultar este aparelho: {deviceQuery.error.message}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            {device?.enabled
              ? <Bell className="mt-0.5 h-5 w-5 text-[#094C7E]" aria-hidden="true" />
              : <BellOff className="mt-0.5 h-5 w-5 text-slate-400" aria-hidden="true" />}
            <div>
              <p className="font-medium text-slate-900 dark:text-slate-100">
                {deviceQuery.isLoading
                  ? 'Verificando este aparelho…'
                  : device?.enabled ? 'Notificações ativadas' : 'Notificações desativadas'}
              </p>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {device?.enabled ? 'Este aparelho está inscrito para receber avisos.' : 'Você pode ativar ou desativar quando quiser.'}
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant={device?.enabled ? 'outline' : 'default'}
            disabled={deviceQuery.isLoading || Boolean(deviceQuery.error) || isBusy}
            onClick={() => deviceMutation.mutate(!device?.enabled)}
          >
            {deviceMutation.isPending
              ? 'Atualizando…'
              : device?.enabled ? 'Desativar neste aparelho' : 'Ativar neste aparelho'}
          </Button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 pt-4 dark:border-slate-700">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 h-5 w-5 text-[#094C7E]" aria-hidden="true" />
            <div>
              <p className="font-medium text-slate-900 dark:text-slate-100">Prévia na tela bloqueada</p>
              <p className="max-w-2xl text-sm text-slate-500 dark:text-slate-400">
                Por padrão, o aviso não mostra nomes, valores, datas nem detalhes. Se ativado, mostramos apenas um identificador seguro, como “Aluno: Ana”.
              </p>
            </div>
          </div>
          <Switch
            aria-label="Mostrar identificador seguro nas notificações"
            checked={privacyQuery.data === true}
            disabled={!userId || privacyQuery.isLoading || Boolean(privacyQuery.error) || isBusy}
            onCheckedChange={(enabled) => privacyMutation.mutate(enabled)}
          />
        </div>

        {privacyQuery.error && (
          <p role="alert" className="text-sm text-red-700 dark:text-red-300">
            Não foi possível carregar a preferência de privacidade: {privacyQuery.error.message}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
