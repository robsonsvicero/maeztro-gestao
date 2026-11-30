import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { Capacitor } from "@capacitor/core";
import { supabase } from "@/lib/supabaseClient";
import { useAuth } from "@/lib/AuthContext";
import { isStudioMember } from "@/modules/shared/accessControl";
import AvailabilityEditor from "@/components/availability/AvailabilityEditor";
import PushNotificationSettings from "@/components/notifications/PushNotificationSettings";
import { profileService } from "@/modules/auth/services/profileService";
import { availabilityService } from "@/modules/availability/services/availabilityService";
import { appSettingsService } from "@/modules/settings/services/settingsService";
import { storageService } from "@/modules/shared/services/storageService";
import { getSubscriptionPlans, isGooglePlayBillingAvailable, openSubscriptionManagement, purchaseSubscription } from "@/services/billing/googlePlayBilling";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Settings as SettingsIcon, Image, Upload, Lock, CreditCard, XCircle, Eye, EyeOff, Clock, Plus, Trash2, FileText } from "lucide-react";
import { formatPhone, unformatPhone } from "@/utils/formatUtils";
import { LEGAL_DOCUMENT_VERSION } from "@/lib/legalDocuments";
import { ThemeSwitch } from "@/components/ui/theme-switch";

const dayLabels = {
  monday: "Segunda-feira",
  tuesday: "Terça-feira",
  wednesday: "Quarta-feira",
  thursday: "Quinta-feira",
  friday: "Sexta-feira",
  saturday: "Sábado",
  sunday: "Domingo"
};

const emptyHours = {
  monday: [], tuesday: [], wednesday: [], thursday: [], friday: [], saturday: [], sunday: []
};

const KIWIFY_CHECKOUTS = {
  monthly: 'https://pay.kiwify.com.br/LNHszQc',
  annual: 'https://pay.kiwify.com.br/h4t2yde',
};
const isAndroidApp = Capacitor.getPlatform() === 'android';
export default function Settings() {
  const queryClient = useQueryClient();
  const {
    accessType,
    accessProvider,
    accessStatus,
    accessEndsAt,
    activeWorkspaceId,
    accountType,
    isAdmin,
    userId,
    workspaceRole,
  } = useAuth();
  const isMemberSettings = isStudioMember(workspaceRole, accountType, isAdmin);
  const isStudioTeacher = accountType === 'studio' && workspaceRole === 'teacher' && !isAdmin;
  const [uploading, setUploading] = useState(false);
  const [subscriptionPlans, setSubscriptionPlans] = useState([]);
  const [billingAvailable, setBillingAvailable] = useState(false);
  const [billingMessage, setBillingMessage] = useState('');
  const [purchasingPlan, setPurchasingPlan] = useState(null);
  const [isKiwifyCancelDialogOpen, setIsKiwifyCancelDialogOpen] = useState(false);
  const [legalConsent, setLegalConsent] = useState(null);
  const { data: settings = [], isLoading: _isLoading } = useQuery({
    queryKey: ['appSettings'],
    queryFn: () => appSettingsService.list(),
  });
  const teacherAvailabilityQuery = useQuery({
    queryKey: ['teacherAvailability', activeWorkspaceId, userId],
    queryFn: () => availabilityService.listTeachers(activeWorkspaceId, userId),
    enabled: isStudioTeacher && Boolean(activeWorkspaceId && userId),
  });

  const [formData, setFormData] = useState({
    professional_name: "",
    logo_url: "",
    teacher_phone: "",
    cpf_cnpj: "",
    default_lesson_duration: 60,
    available_hours: emptyHours,
  });

  const [passwordForm, setPasswordForm] = useState({
    password: "",
    confirmPassword: "",
  });
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [passwordFeedback, setPasswordFeedback] = useState({
    type: "",
    message: "",
  });

  useEffect(() => {
    const loadLegalConsent = async () => {
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user) return;

      setLegalConsent(await profileService.getLegalConsent(user.id));
    };

    loadLegalConsent().catch((error) => {
      console.error('Erro ao carregar o aceite dos documentos:', error);
    });
  }, []);

  useEffect(() => {
    if (settings.length > 0) {
      setFormData({
        professional_name: settings[0].professional_name || "",
        logo_url: settings[0].logo_url || "",
        teacher_phone: settings[0].teacher_phone || "",
        cpf_cnpj: settings[0].cpf_cnpj || "",
        default_lesson_duration: settings[0].default_lesson_duration || 60,
        available_hours: settings[0].available_hours || emptyHours,
      });
    }
  }, [settings]);

  useEffect(() => {
    let mounted = true;
    const loadSubscriptionPlans = async () => {
      try {
        if (isMemberSettings) return;
        if (!(await isGooglePlayBillingAvailable())) return;
        const plans = await getSubscriptionPlans();
        if (mounted) {
          setSubscriptionPlans(plans);
          setBillingAvailable(true);
        }
      } catch (error) {
        if (mounted) setBillingMessage(error.message || 'Não foi possível carregar os planos.');
      }
    };
    loadSubscriptionPlans();
    return () => { mounted = false; };
  }, [isMemberSettings]);

  const buySubscriptionPlan = async (plan) => {
    setPurchasingPlan(plan.identifier);
    setBillingMessage('');
    try {
      await purchaseSubscription(plan);
      window.location.reload();
    } catch (error) {
      setBillingMessage(error.message || 'Não foi possível iniciar a assinatura.');
    } finally {
      setPurchasingPlan(null);
    }
  };

  const buyKiwifyPlan = (planId) => {
    window.location.assign(KIWIFY_CHECKOUTS[planId]);
  };

  const cancelSubscription = async () => {
    setBillingMessage('');
    try {
      await openSubscriptionManagement();
    } catch (error) {
      setBillingMessage(error.message || 'Não foi possível abrir o gerenciamento da assinatura.');
    }
  };

  const cancelKiwifySubscription = () => {
    setIsKiwifyCancelDialogOpen(true);
  };

  const currentPlanLabel = accessType === 'trial'
    ? 'Teste gratuito'
    : accessType === 'lifetime'
      ? 'Licença vitalícia'
      : accessType === 'subscription'
        ? accessProvider === 'kiwify' ? 'Assinatura Kiwify' : 'Assinatura Google Play'
        : accessStatus === 'active'
          ? 'Acesso administrativo'
          : 'Sem plano ativo';
  const currentPlanDescription = accessType === 'trial'
    ? 'Você está usando o período de teste gratuito.'
    : accessType === 'lifetime'
      ? 'Seu acesso não possui data de expiração.'
      : accessType === 'subscription'
        ? accessProvider === 'kiwify' ? 'Sua assinatura é gerenciada pela Kiwify.' : 'Sua assinatura é gerenciada pelo Google Play.'
        : 'Escolha um plano para continuar usando todos os recursos.';

  const handleLogoUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploading(true);
    try {
      const { file_url } = await storageService.uploadLogo(file);
      setFormData({ ...formData, logo_url: file_url });
      // Limpar o input file
      e.target.value = "";
      alert("Logo enviado com sucesso! Clique em 'Salvar Configurações' para confirmar.");
    } catch (error) {
      const errorMessage = error?.message || "Erro ao fazer upload do logo";
      alert(errorMessage);
      console.error("Upload error:", error);
    } finally {
      setUploading(false);
    }
  };

  const [saveFeedback, setSaveFeedback] = useState({
    type: "",
    message: "",
  });

  const saveTeacherAvailabilityMutation = useMutation({
    mutationFn: (rows) => availabilityService.saveTeacher(activeWorkspaceId, userId, rows),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['teacherAvailability', activeWorkspaceId] });
      await queryClient.invalidateQueries({ queryKey: ['teacherAvailability', activeWorkspaceId, userId] });
      await queryClient.invalidateQueries({ queryKey: ['dashboardIntelligence', activeWorkspaceId] });
      setSaveFeedback({ type: 'success', message: 'Sua disponibilidade foi salva.' });
    },
    onError: (error) => setSaveFeedback({
      type: 'error',
      message: error.message || 'Não foi possível salvar sua disponibilidade.',
    }),
  });

  const updateMutation = useMutation({
    mutationFn: async (data) => {
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError || !user) throw userError || new Error('Sessão inválida.');

      const existingRows = await appSettingsService.list();

      const targetRow = settings[0] ?? existingRows[0];

      if (isMemberSettings) {
        if (!activeWorkspaceId) throw new Error('Nenhum estúdio ativo foi selecionado.');
        const { data: savedSettings, error } = await supabase.rpc('update_studio_member_settings', {
          target_workspace_id: activeWorkspaceId,
          new_professional_name: data.professional_name,
          new_teacher_phone: data.teacher_phone,
          new_logo_url: data.logo_url,
          new_default_lesson_duration: data.default_lesson_duration,
        });
        if (error) throw error;
        if (!savedSettings) throw new Error('O servidor não confirmou a atualização das configurações.');
        return savedSettings;
      }

      if (targetRow?.id) {
        return appSettingsService.update(targetRow.id, data);
      }

      return appSettingsService.create(data);
    },
    onSuccess: (savedSettings) => {
      setSaveFeedback({ type: "success", message: "Configurações salvas com sucesso!" });
      queryClient.invalidateQueries({ queryKey: ['appSettings'] });
      window.dispatchEvent(new CustomEvent('app-settings-updated', {
        detail: savedSettings || formData,
      }));
      setTimeout(() => setSaveFeedback({ type: "", message: "" }), 3000);
    },
    onError: (error) => {
      setSaveFeedback({ type: "error", message: error.message || "Erro ao salvar configurações" });
    },
  });

  const handleSubmit = (e) => {
    e.preventDefault();
    updateMutation.mutate(formData);
  };

  const addTimeSlot = (day) => {
    setFormData({
      ...formData,
      available_hours: {
        ...formData.available_hours,
        [day]: [...(formData.available_hours?.[day] || []), { start: "09:00", end: "10:00" }]
      }
    });
  };

  const removeTimeSlot = (day, index) => {
    const newSlots = [...(formData.available_hours?.[day] || [])];
    newSlots.splice(index, 1);
    setFormData({
      ...formData,
      available_hours: {
        ...formData.available_hours,
        [day]: newSlots
      }
    });
  };

  const updateTimeSlot = (day, index, field, value) => {
    const newSlots = [...(formData.available_hours?.[day] || [])];
    newSlots[index] = { ...newSlots[index], [field]: value };
    setFormData({
      ...formData,
      available_hours: {
        ...formData.available_hours,
        [day]: newSlots
      }
    });
  };

  const handlePasswordUpdate = async (e) => {
    e.preventDefault();

    if (!passwordForm.password || !passwordForm.confirmPassword) {
      setPasswordFeedback({ type: "error", message: "Preencha os dois campos de senha." });
      return;
    }

    if (passwordForm.password.length < 6) {
      setPasswordFeedback({ type: "error", message: "A nova senha deve ter pelo menos 6 caracteres." });
      return;
    }

    if (passwordForm.password !== passwordForm.confirmPassword) {
      setPasswordFeedback({ type: "error", message: "As senhas não coincidem." });
      return;
    }

    try {
      const { data, error } = await supabase.auth.updateUser({ password: passwordForm.password });

      if (error || !data?.user) {
        throw error || new Error('O Supabase não confirmou a alteração da senha.');
      }

      setPasswordForm({ password: "", confirmPassword: "" });
      setPasswordFeedback({
        type: "success",
        message: "Tudo certo! Sua senha foi atualizada com sucesso.",
      });
    } catch (error) {
      const message = error?.message || "Não foi possível alterar a senha.";
      setPasswordFeedback({ type: "error", message });
    }
  };

  return (
    <div className="p-4 md:p-8 space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl md:text-4xl font-bold mb-2">
            Configurações
          </h1>
          <p className="text-slate-600 dark:text-slate-400">
            Gerencie as configurações do aplicativo
          </p>
        </div>
        <ThemeSwitch className="shrink-0 lg:hidden" />
      </div>

      <div className="space-y-6">
        <PushNotificationSettings />

        {/* Informações Gerais */}
        {isStudioTeacher && (
          <div className="space-y-3">
            {teacherAvailabilityQuery.error && (
              <p role="alert" className="text-sm text-red-700 dark:text-red-300">
                Não foi possível carregar sua disponibilidade: {teacherAvailabilityQuery.error.message}
              </p>
            )}
            <AvailabilityEditor
              title="Minha disponibilidade"
              description="Seus horários só poderão receber aulas quando também estiverem dentro do funcionamento do estúdio."
              rows={teacherAvailabilityQuery.data || []}
              idPrefix={`teacher-hours-${userId}`}
              isLoading={teacherAvailabilityQuery.isLoading}
              isSaving={saveTeacherAvailabilityMutation.isPending}
              isDisabled={Boolean(teacherAvailabilityQuery.error)}
              onSave={(rows) => saveTeacherAvailabilityMutation.mutate(rows)}
            />
          </div>
        )}

        <Card className="shadow-xl">
          <CardHeader className="border-b">
            <CardTitle className="flex items-center gap-2">
              <SettingsIcon className="w-5 h-5 text-[#094C7E]" />
              Informações Gerais
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-6 space-y-4">
            <div className="grid md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="professional_name">
                  Nome do profissional
                </Label>
                <Input
                  id="professional_name"
                  value={formData.professional_name}
                  onChange={(e) => setFormData({ ...formData, professional_name: e.target.value })}
                  placeholder="Ex: João da Silva"
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="teacher_phone">
                  Telefone do Professor
                </Label>
                <Input
                  id="teacher_phone"
                  value={formatPhone(formData.teacher_phone)}
                  onChange={(e) => setFormData({ ...formData, teacher_phone: unformatPhone(e.target.value) })}
                  placeholder="(00) 00000-0000"
                />
              </div>
            </div>

            {!isMemberSettings && <div className="space-y-2">
              <Label htmlFor="cpf_cnpj">
                CPF ou CNPJ
              </Label>
              <Input
                id="cpf_cnpj"
                value={formData.cpf_cnpj}
                onChange={(e) => setFormData({ ...formData, cpf_cnpj: e.target.value })}
                placeholder="Digite o CPF ou CNPJ"
              />
            </div>}

            <div className="space-y-2">
              <Label>Logo ou foto do profissional</Label>
              <div className="flex items-center gap-4">
                {formData.logo_url ? (
                  <img src={formData.logo_url} alt="Logo" className="w-20 h-20 object-contain rounded-lg border" />
                ) : (
                  <div className="w-20 h-20 rounded-lg border bg-slate-100 dark:bg-slate-800 flex items-center justify-center">
                    <Image className="w-8 h-8 text-slate-400" />
                  </div>
                )}
                <div className="flex-1">
                  <input
                    type="file"
                    accept=".jpg,.jpeg,.png,.gif,.webp,.svg"
                    onChange={handleLogoUpload}
                    className="hidden"
                    id="logo-upload"
                  />
                  <label htmlFor="logo-upload">
                    <Button type="button" variant="outline" disabled={uploading} asChild>
                      <span>
                        <Upload className="w-4 h-4 mr-2" />
                        {uploading ? 'Enviando...' : 'Fazer Upload'}
                      </span>
                    </Button>
                  </label>
                  {formData.logo_url && (
                    <Button
                      type="button"
                      variant="ghost"
                      className="ml-2 text-red-600"
                      onClick={() => setFormData({ ...formData, logo_url: "" })}
                    >
                      Remover
                    </Button>
                  )}
                </div>
              </div>
              <p className="text-sm text-slate-500">
                Faça upload do logo ou da sua foto. Se não tiver, o ícone padrão será exibido.
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="default_lesson_duration">
                Duração Padrão das Aulas (minutos)
              </Label>
              <Input
                id="default_lesson_duration"
                type="number"
                min="1"
                max="480"
                value={formData.default_lesson_duration}
                onChange={(e) => setFormData({ ...formData, default_lesson_duration: parseInt(e.target.value) })}
              />
            </div>
          </CardContent>
        </Card>

        {/* Documentos Legais - LGPD*/}
        <Card className="shadow-xl">
          <CardHeader className="border-b">
            <CardTitle className="flex items-center gap-2">
              <FileText className="h-5 w-5 text-[#094C7E]" />
              Documentos legais
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 pt-6">
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Consulte os documentos que regulam o uso do MAEZTRO Gestão e o tratamento de dados pessoais.
            </p>
            <div className="flex flex-wrap gap-4 text-sm font-medium">
              <Link className="text-[#094C7E] underline hover:text-[#073B60] dark:text-sky-300" to="/termos-de-uso" target="_blank">
                Termos de Uso
              </Link>
              <Link className="text-[#094C7E] underline hover:text-[#073B60] dark:text-sky-300" to="/politica-de-privacidade" target="_blank">
                Política de Privacidade
              </Link>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {legalConsent?.legal_documents_accepted_at
                ? `Aceite registrado em ${new Date(legalConsent.legal_documents_accepted_at).toLocaleString('pt-BR')} (versão ${legalConsent.legal_documents_version || LEGAL_DOCUMENT_VERSION}).`
                : 'O aceite dos documentos ainda não foi registrado nesta conta.'}
            </p>
          </CardContent>
        </Card>

        {!isMemberSettings && <Card className="shadow-xl">
          <CardHeader className="border-b">
            <CardTitle className="flex items-center gap-2">
              <CreditCard className="h-5 w-5 text-[#094C7E]" />
              Plano
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-5 pt-6">
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 dark:border-emerald-900 dark:bg-emerald-950/30">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-emerald-900 dark:text-emerald-100">Plano atual</p>
                  <h2 className="mt-1 text-xl font-bold text-slate-900 dark:text-slate-100">{currentPlanLabel}</h2>
                  <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{currentPlanDescription}</p>
                  {accessEndsAt && accessType !== 'lifetime' && (
                    <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
                      Válido até {new Date(accessEndsAt).toLocaleDateString('pt-BR')}
                    </p>
                  )}
                </div>
                {accessType === 'subscription' && (
                  <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-800 dark:bg-emerald-900 dark:text-emerald-100">
                    Assinatura ativa
                  </span>
                )}
              </div>
              {accessType === 'subscription' && accessProvider === 'google_play' && (
                <Button type="button" variant="outline" className="mt-4 border-red-200 text-red-700 hover:bg-red-50" onClick={cancelSubscription}>
                  <XCircle className="h-4 w-4" />
                  Cancelar assinatura
                </Button>
              )}
              {accessType === 'subscription' && accessProvider === 'kiwify' && (
                <Button type="button" variant="outline" className="mt-4 border-red-200 text-red-700 hover:bg-red-50" onClick={cancelKiwifySubscription}>
                  <XCircle className="h-4 w-4" />
                  Cancelar assinatura
                </Button>
              )}
            </div>

            <div>
              <h3 className="text-lg font-semibold">Opções de plano</h3>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Escolha entre o plano mensal ou anual.</p>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              {[
                { id: 'monthly', name: 'Plano Mensal', price: 'R$ 29,90', period: '/mês' },
                { id: 'annual', name: 'Plano Anual', price: 'R$ 274,90', period: '/ano' },
              ].map((option) => {
                const availablePlan = subscriptionPlans.find((plan) => plan.identifier === option.id);
                const usesKiwifyCheckout = !isAndroidApp;
                const isUnavailable = usesKiwifyCheckout ? false : !billingAvailable || !availablePlan || purchasingPlan !== null;
                return (
                  <div key={option.id} className="rounded-lg border border-slate-200 p-4 dark:border-slate-700">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{option.id === 'annual' ? 'Melhor custo-benefício' : 'Cobrança recorrente'}</p>
                    <h3 className="mt-2 text-lg font-bold">{option.name}</h3>
                    <p className="mt-3 text-2xl font-bold">{option.price} <span className="text-sm font-normal text-slate-500">{option.period}</span></p>
                    <Button type="button" className="mt-4 w-full bg-[#094C7E] text-white hover:bg-[#073B60]" disabled={isUnavailable} onClick={() => usesKiwifyCheckout ? buyKiwifyPlan(option.id) : buySubscriptionPlan(availablePlan)}>
                      {purchasingPlan === option.id ? 'Abrindo...' : 'Quero este plano'}
                    </Button>
                  </div>
                );
              })}
            </div>
            {billingMessage && <p className="text-sm text-amber-700 dark:text-amber-300">{billingMessage}</p>}
          </CardContent>
        </Card>}

        {(accountType !== 'studio' || isAdmin) && <Card className="shadow-xl">
          <CardHeader className="border-b">
            <CardTitle className="flex items-center gap-2">
              <Clock className="w-5 h-5 text-[#094C7E]" />
              Horários Disponíveis
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-6 space-y-6">
            {Object.entries(dayLabels).map(([day, label]) => (
              <div key={day} className="space-y-3">
                <div className="flex items-center justify-between">
                  <Label className="text-slate-700 dark:text-slate-300">{label}</Label>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => addTimeSlot(day)}
                    className="border-[#094C7E]/30 text-[#094C7E] hover:bg-[#094C7E]/5"
                  >
                    <Plus className="w-4 h-4 mr-2" />
                    Adicionar Horário
                  </Button>
                </div>
                <div className="space-y-2">
                  {(formData.available_hours?.[day] || []).map((slot, index) => (
                    <div key={`${day}-${index}`} className="flex items-center gap-2">
                      <Input
                        type="time"
                        value={slot.start}
                        onChange={(e) => updateTimeSlot(day, index, 'start', e.target.value)}
                        className="flex-1 bg-white dark:bg-slate-700"
                      />
                      <span className="text-slate-600 dark:text-slate-400">até</span>
                      <Input
                        type="time"
                        value={slot.end}
                        onChange={(e) => updateTimeSlot(day, index, 'end', e.target.value)}
                        className="flex-1 bg-white dark:bg-slate-700"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => removeTimeSlot(day, index)}
                        className="text-red-600 hover:text-red-700"
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  ))}
                  {(formData.available_hours?.[day] || []).length === 0 && (
                    <p className="text-sm text-slate-400 dark:text-slate-500">
                      Nenhum horário configurado
                    </p>
                  )}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>}

        <Card className="shadow-xl">
          <CardHeader className="border-b">
            <CardTitle className="flex items-center gap-2">
              <Lock className="w-5 h-5 text-[#094C7E]" />
              Segurança da conta
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-6">
            <form onSubmit={handlePasswordUpdate} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="new_password">Nova senha</Label>
                <div className="relative">
                  <Input
                    id="new_password"
                    type={showNewPassword ? "text" : "password"}
                    value={passwordForm.password}
                    onChange={(e) => setPasswordForm({ ...passwordForm, password: e.target.value })}
                    placeholder="Digite a nova senha"
                    className="pr-10"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="absolute right-0 top-0 h-full px-3"
                    onClick={() => setShowNewPassword((current) => !current)}
                    aria-label={showNewPassword ? "Ocultar senha" : "Mostrar senha"}
                  >
                    {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </Button>
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="confirm_password">Confirmar nova senha</Label>
                <div className="relative">
                  <Input
                    id="confirm_password"
                    type={showConfirmPassword ? "text" : "password"}
                    value={passwordForm.confirmPassword}
                    onChange={(e) => setPasswordForm({ ...passwordForm, confirmPassword: e.target.value })}
                    placeholder="Confirme a nova senha"
                    className="pr-10"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="absolute right-0 top-0 h-full px-3"
                    onClick={() => setShowConfirmPassword((current) => !current)}
                    aria-label={showConfirmPassword ? "Ocultar confirmação de senha" : "Mostrar confirmação de senha"}
                  >
                    {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </Button>
                </div>
              </div>

              {passwordFeedback.message && (
                <div
                  className={
                    passwordFeedback.type === 'success'
                      ? 'rounded-md border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700'
                      : 'rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700'
                  }
                >
                  {passwordFeedback.message}
                </div>
              )}

              <div className="flex justify-end">
                <Button type="submit" variant="outline" className="border-[#094C7E] text-[#094C7E] hover:bg-[#094C7E] hover:text-white">
                  Alterar senha
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        {saveFeedback.message && (
          <div
            className={
              saveFeedback.type === 'success'
                ? 'rounded-md border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700'
                : 'rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700'
            }
          >
            {saveFeedback.message}
          </div>
        )}

        <div className="flex justify-end">
          <Button
            type="button"
            onClick={handleSubmit}
            className="bg-gradient-to-r from-[#094C7E] to-[#0A5A94]"
            disabled={updateMutation.isPending}
          >
            {updateMutation.isPending ? 'Salvando...' : 'Salvar Configurações'}
          </Button>
        </div>
      </div>
      {isKiwifyCancelDialogOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" role="dialog" aria-modal="true" aria-labelledby="kiwify-cancel-title">
          <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-2xl dark:bg-slate-900">
            <h2 id="kiwify-cancel-title" className="text-xl font-bold">Cancelar assinatura</h2>
            <p className="mt-3 text-sm leading-6 text-slate-600 dark:text-slate-300">
              Para cancelar sua assinatura, abra o e-mail da Kiwify com o assunto “Pagamento de assinatura aprovado” e clique em “Gerenciar assinatura”. Por segurança, o cancelamento é concluído diretamente pela Kiwify.
            </p>
            <p className="mt-3 text-sm leading-6 text-slate-600 dark:text-slate-300">
              Se tiver dificuldade para acessar a Kiwify, entre em contato pelo e-mail{' '}
              <a className="font-medium text-[#094C7E] hover:underline" href="mailto:suporte@app-maeztro.gestfors.com.br">suporte@app-maeztro.gestfors.com.br</a>.
            </p>
            <div className="mt-6 flex justify-end">
              <Button type="button" className="bg-[#094C7E] text-white hover:bg-[#073B60]" onClick={() => setIsKiwifyCancelDialogOpen(false)}>Entendi</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
