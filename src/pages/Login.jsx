import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { supabase } from '@/lib/supabaseClient';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Eye, EyeOff } from 'lucide-react';

const isAndroidApp = Capacitor.getPlatform() === 'android';

export default function Login() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false); const [isRecoveryMode, setIsRecoveryMode] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState(() => searchParams.get('blocked') ?? '');
  const [message, setMessage] = useState('');
  const getErrorMessageForAccess = (status, reason) => {
    if (status === 'email_confirmation_required') {
      return 'Seu e-mail ainda não foi confirmado. Verifique a caixa de entrada do seu e-mail para confirmar a conta antes de entrar.';
    }
    if (status === 'email_required') {
      return 'E-mail não identificado na conta.';
    }
    if (reason === 'canceled') {
      return isAndroidApp
        ? 'O acesso desta conta está cancelado. Se você acredita que é um engano, entre em contato com o suporte.'
        : 'Sua assinatura foi cancelada. Caso deseje reativar seu acesso, entre em contato com o suporte ou adquira um novo plano.';
    }
    if (reason === 'expired') {
      return isAndroidApp
        ? 'O acesso desta conta expirou. Se você já renovou, entre novamente com o e-mail usado na assinatura.'
        : 'Sua licença ou período de teste expirou. Renove sua assinatura para continuar acessando o sistema.';
    }
    if (reason === 'suspended') {
      return 'Seu acesso está temporariamente suspenso. Por favor, entre em contato com o suporte.';
    }
    if (reason === 'pending') {
      return 'Seu pagamento ou liberação de licença ainda está pendente de confirmação.';
    }
    return 'Não encontramos nenhuma licença ativa vinculada a este e-mail. Verifique se digitou o mesmo e-mail utilizado na compra.';
  };

  const navigateAfterLogin = async (session) => {
    const inviteToken = searchParams.get('invite');
    if (inviteToken) {
      navigate(`/workspace-invite?token=${encodeURIComponent(inviteToken)}`, { replace: true });
      return;
    }
    const nextPage = searchParams.get('next') === '/Automations' ? '/Automations' : '/';

    const { data: access, error: accessError } = await supabase.functions.invoke('activate-access', {
      headers: {
        Authorization: `Bearer ${session.access_token}`,
      },
    });

    if (accessError) {
      // Se a Edge Function retornou status HTTP de erro (ex: 403 email_confirmation_required)
      const errorStatus = accessError?.context?.status || accessError?.status;
      let msg;
      if (errorStatus === 403 || access?.status === 'email_confirmation_required') {
        msg = 'Seu e-mail ainda não foi confirmado. Verifique sua caixa de entrada para confirmar a conta antes de entrar.';
      } else {
        msg = accessError.message || 'Não foi possível verificar seu acesso.';
      }
      await supabase.auth.signOut();
      // Redireciona para /login com a mensagem codificada na URL, pois o signOut
      // dispara um re-mount do componente via AuthContext → App.jsx.
      navigate(`/login?blocked=${encodeURIComponent(msg)}`, { replace: true });
      return;
    }

    if (access?.status !== 'active') {
      const msg = getErrorMessageForAccess(access?.status, access?.access_reason);
      await supabase.auth.signOut();
      navigate(`/login?blocked=${encodeURIComponent(msg)}`, { replace: true });
      return;
    }

    navigate(nextPage, { replace: true });
  };

  // Lê mensagem de bloqueio da URL (ex: /login?blocked=...) e limpa o parâmetro
  useEffect(() => {
    const blocked = searchParams.get('blocked');
    if (blocked) {
      setError(blocked);
      // Remove o parâmetro da URL sem re-renderizar
      setSearchParams({}, { replace: true });
    }
  }, []);

  useEffect(() => {
    supabase.auth.getSession()
      .then(({ data }) => {
        if (data.session) {
          navigateAfterLogin(data.session).catch((err) => {
            setError(err.message || 'Acesso não liberado.');
          });
        }
      })
      .catch((sessionError) => setError(sessionError.message || 'Não foi possível verificar o acesso.'));
  }, [navigate]);

  const submit = async (event) => {
    event.preventDefault(); setError(''); setMessage(''); setIsSubmitting(true);
    if (isRecoveryMode) {
      const { error: recoveryError } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/definir-senha` });
      setIsSubmitting(false);
      if (recoveryError) setError(recoveryError.message || 'Não foi possível enviar o e-mail de recuperação.');
      else setMessage('Se houver uma conta com este e-mail, você receberá as instruções para redefinir a senha.');
      return;
    }
    const { data, error: signInError } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
    if (signInError) {
      setIsSubmitting(false);
      setError(signInError.message === 'Invalid login credentials' ? 'E-mail ou senha incorretos.' : (signInError.message || 'Não foi possível entrar.'));
      return;
    }
    if (data.session) {
      try {
        await navigateAfterLogin(data.session);
      } catch (accessError) {
        // Erros inesperados que não foram tratados dentro de navigateAfterLogin
        setError(accessError.message || 'Não foi possível verificar o acesso.');
      } finally {
        setIsSubmitting(false);
      }
    } else {
      setIsSubmitting(false);
    }
  };
  return (
    <main className="flex min-h-screen bg-white">
      <section className="flex w-full items-center justify-center px-6 py-12 sm:px-12 lg:w-[28%] lg:min-w-[440px] lg:px-14">
        <div className="w-full max-w-[328px]">
          <div className="mb-14 flex justify-center">
            <img src="/logo_maeztro_login.png" alt="MAEZTRO Gestão" className="h-auto w-full max-w-[235px] object-contain" />
          </div>
          <Card className="bg-white w-full border-0 shadow-none">
            <CardHeader className="space-y-1 p-0">
              <CardTitle className="text-xl font-bold text-slate-950">{isRecoveryMode ? 'Recuperar senha' : 'Login'}</CardTitle>
              <CardDescription className="text-xs text-slate-400">{isRecoveryMode ? 'Informe seu e-mail para receber as instruções de recuperação.' : 'Use o mesmo e-mail da sua conta MAEZTRO.'}</CardDescription>
            </CardHeader>
            <CardContent className="bg-white p-0 pt-5">
              <form className="space-y-3" onSubmit={submit}>
                <div className="space-y-1.5">
                  <Label htmlFor="email" className="text-xs font-medium text-slate-800">E-mail</Label>
                  <Input id="email" type="email" placeholder="seu@email.com" value={email} onChange={(event) => setEmail(event.target.value)} required className="login-input h-[30px] rounded-md border-slate-200 bg-white px-2.5 text-xs text-black shadow-none [color-scheme:light]" />
                </div>
                {!isRecoveryMode &&
                  <div className="space-y-1.5">
                    <Label htmlFor="password" className="text-xs font-medium text-slate-800">
                      Senha
                    </Label>
                    <div className="relative">
                      <Input id="password" type={showPassword ? 'text' : 'password'} placeholder="••••••••" value={password} onChange={(event) => setPassword(event.target.value)} required className="login-input h-[30px] rounded-md border-slate-200 bg-white px-2.5 pr-10 text-xs text-black shadow-none [color-scheme:light]" />
                      <Button type="button" variant="ghost" size="icon" className="absolute right-0 top-0 h-[30px] w-8 px-2 text-slate-700 hover:bg-transparent" onClick={() => setShowPassword((current) => !current)} aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}>{showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </Button>
                    </div>
                  </div>}
                {error && <p className="text-xs text-red-600">{error}</p>}
                {message && <p className="text-xs text-green-600">{message}</p>}
                <Button type="submit" className="h-[30px] w-full rounded-md bg-[#151515] text-xs font-normal text-white shadow-sm hover:bg-black" disabled={isSubmitting}>{isSubmitting ? 'Aguarde...' : isRecoveryMode ? 'Enviar instruções' : 'Entrar'}</Button>
                <button type="button" className="w-full pt-1 text-xs font-medium text-[#24618b] hover:underline" onClick={() => { setIsRecoveryMode((current) => !current); setError(''); setMessage(''); }}>{isRecoveryMode ? 'Voltar para o login' : 'Esqueci minha senha'}</button>
                {!isRecoveryMode && <button type="button" className="w-full text-xs font-medium text-[#24618b] hover:underline" onClick={() => navigate('/primeiro-acesso')}>1º acesso — criar minha senha</button>}
              </form>
            </CardContent>
          </Card>
        </div>
      </section>
      <aside className="hidden flex-1 bg-[#214a70] lg:block">
        <img src="/banner_login.png" alt="" className="h-full min-h-screen w-full object-cover object-center" />
      </aside>
    </main>
  );
}
