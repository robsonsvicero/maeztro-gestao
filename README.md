# Maestro Gestão

## Configurações do App Android (Capacitor)

Este projeto utiliza o Capacitor para empacotar a aplicação web como um aplicativo Android.

- **Localização do `build.gradle` (app/module):** O arquivo principal de configuração do módulo do aplicativo está localizado em `android/app/build.gradle`. As variáveis de versão estão definidas em `android/variables.gradle`.
- **Versão do SDK Alvo (Target SDK):** Atualmente, a versão alvo (`targetSdkVersion`) está configurada para **36** (conforme definido em `android/variables.gradle`).
- **Distribuição Android:** o app distribuído pela Play Store é somente para login e acesso de clientes com licença ativa. O checkout Kiwify e as opções de contratação ficam no site; o APK não oferece links de compra nem usa o Google Play Billing para vender assinaturas.

## ⚠️ Atenção: Arquivos Sensíveis

Antes de realizar commits ou enviar o projeto para repositórios públicos, **certifique-se de que arquivos sensíveis estão ignorados** no `.gitignore`. 
Os seguintes arquivos **nunca devem ser enviados**:
- `.env.local` (contém chaves reais e de desenvolvimento local)
- `.env`
- `google-services.json` (se existir dentro da pasta `android/app/`, pois contém credenciais do Firebase/Google)
- Chaves de assinatura como `.keystore` ou `.jks` (se geradas na pasta `android/`)

Use o arquivo `.env.example` apenas como referência de quais variáveis são necessárias.

---

## Deploy na Hostinger

O projeto é uma aplicação React/Vite estática. Execute o build e envie o conteúdo da pasta `dist/` para a pasta pública do domínio na Hostinger, normalmente `public_html/`. O arquivo `public/.htaccess` é copiado para `dist/` e mantém rotas como `/Schedule`, `/Settings` e `/login` funcionando ao atualizar a página diretamente.

Antes do build, configure as variáveis de ambiente no arquivo `.env.local` ou no ambiente de build da Hostinger:

```env
VITE_SUPABASE_URL=https://seu-projeto.supabase.co
VITE_SUPABASE_ANON_KEY=sua-chave-anon-ou-publishable-do-supabase
```

Não envie o arquivo `.env.local` ao repositório e **nunca adicione `SUPABASE_SERVICE_ROLE_KEY` à Hostinger nem ao frontend**: ela concede privilégios administrativos ao banco e não deve ser exposta no navegador.

Depois de publicar o domínio, adicione-o no Supabase em **Authentication → URL Configuration**:

- **Site URL**: `https://app-maeztro.gestfors.com.br`;
- **Redirect URLs**: `https://app-maeztro.gestfors.com.br/Settings`, `https://app-maeztro.gestfors.com.br/login` e `https://app-maeztro.gestfors.com.br/workspace-invite`.

Para recuperação de senha, confirme que o provedor SMTP está configurado no Supabase.

## Workspaces e equipe

Antes desta implantação, confirme no projeto Supabase de destino que `supabase/workspaces.sql` e `supabase/automations.sql` já foram aplicadas. Não as reaplique sem conferir o estado do banco; a implantação de push usa uma migration incremental própria.

Ordem de implantação:

Esta lista também documenta um primeiro provisionamento. Para a implantação de
push em um projeto já existente, confirme os pré-requisitos e não repita os
scripts das etapas anteriores; aplique somente a nova migration incremental.

1. Confirme que `supabase/user_data_rls.sql` e o schema de entitlements (`supabase/google_play_billing_schema.sql`) já foram aplicados. Não reaplique migrations existentes sem revisar o estado atual do banco.
2. Faça backup e valide `supabase/workspaces.sql` primeiro em um ambiente de teste; ela cria o workspace padrão, atribui os registros existentes e substitui políticas RLS. Tabelas opcionais ausentes são ignoradas, não criadas; se precisar do recurso correspondente (por exemplo, Orçamento), aplique também o schema dessa tabela.
3. Configure `workspace_plan_limits` com os IDs reais de produtos e limites aprovados antes de enviar convites. O limite de membros considera usuários únicos em todos os workspaces do proprietário, incluindo convites pendentes. Produtos sem mapeamento ficam, intencionalmente, no limite seguro de um workspace e um membro (somente o proprietário).
4. Após `workspaces.sql`, aplique `supabase/automations.sql`. Ela cria o motor, as regras e o histórico; acrescenta professor responsável e presença às aulas e permite configurar a disponibilidade semanal.
5. Execute novamente `supabase/maintain_future_lessons.sql` para que a rotina agendada inclua o workspace, o professor e a presença pendente nas aulas criadas.
6. Revise e aplique `supabase/crm.sql`. Ela exige as colunas da tabela `public.student` usadas pela conversão e interrompe a execução se encontrar uma incompatibilidade.
7. Revise e aplique `supabase/intelligence.sql` para adicionar a data prevista de encerramento ao cadastro de alunos.
8. Depois de confirmar que `automations.sql` já está aplicada, revise e aplique `supabase/push_notifications.sql`. Ela adiciona inscrições individuais por aparelho, preferências de privacidade, fila de entrega deduplicada e políticas RLS; não altera nem reaplica o schema de automações. A fila é criada após gravar o aviso interno, então uma falha de push não reverte a notificação da central.
9. Publique as Edge Functions pelo terminal:

   - Abra o terminal do VS Code na raiz do repositório: a pasta que contém este `README.md` e a pasta `supabase/`. Não é necessário entrar em `supabase/functions/` nem em cada pasta da função.
   - Instale a [Supabase CLI](https://supabase.com/docs/guides/cli) se ainda não estiver instalada e autentique-se:

     ```bash
     supabase login
     ```

   - No Dashboard do Supabase, abra o projeto correto e copie o **Project ID** em **Project Settings > General**. Vincule a raiz local a esse projeto (substitua o texto pelo Project ID real):

     ```bash
     supabase link --project-ref SEU_PROJECT_ID
     ```

     Faça o vínculo uma vez por cópia local do repositório. Antes de publicar, confirme que o Project ID é do ambiente desejado (produção ou teste).
   - Ainda na raiz, publique as funções necessárias:

     ```bash
     supabase functions deploy activate-access --no-verify-jwt
     supabase functions deploy sync-recurrence --no-verify-jwt
     supabase functions deploy run-automations --no-verify-jwt
     supabase functions deploy send-automation-push
     ```

     `send-automation-push` mantém a verificação JWT ativa e só aceita chamadas internas autenticadas com a chave de serviço; nunca a publique com `--no-verify-jwt`. Depois, publique o frontend pelo processo de deploy do aplicativo.
10. Configure os provedores de push:

   - Gere um par VAPID com `npx web-push generate-vapid-keys`. Configure `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` e `VAPID_SUBJECT` nos secrets da Edge Function; mantenha a chave privada exclusivamente no Supabase. Configure também `VITE_WEB_PUSH_PUBLIC_KEY` com a chave pública no ambiente de build do frontend.
   - Para Android, crie no Firebase um app com o identificador `com.maeztrogestao.app`, habilite Firebase Cloud Messaging e baixe `google-services.json` para `android/app/`. O arquivo está no `.gitignore` e não deve ser commitado.
   - Salve o conteúdo da chave JSON de uma conta de serviço Firebase no secret `FIREBASE_SERVICE_ACCOUNT_JSON` do Supabase. A conta precisa poder enviar mensagens FCM. Não coloque essa credencial no app, `.env.local`, repositório, logs ou variáveis `VITE_*`.
   - Em iPhone, use o site instalado pela Tela de Início. Este repositório não contém app iOS nativo nem configuração APNs.
   - Sem as chaves de provedor configuradas, o aviso continua na central interna, mas não será entregue como push.
11. Configure e agende `run-automations`:

   - Antes de tudo, em **Edge Functions > Secrets** no Dashboard do mesmo projeto, crie `AUTOMATION_CRON_SECRET` com um valor aleatório forte. Não coloque esse valor em arquivo do repositório, `.env.local` ou GitHub.
   - No **Database > Vault** do mesmo projeto, crie os secrets `project_url` (com a URL do projeto, por exemplo `https://SEU_PROJECT_ID.supabase.co`) e `automation_cron_secret` (com exatamente o mesmo valor configurado para `AUTOMATION_CRON_SECRET`). Não crie duplicatas se esses nomes já existirem. A função rejeita chamadas cujo token `Bearer` não corresponda ao secret.
   - Abra o **SQL Editor** do Dashboard e execute para habilitar as extensões:

     ```sql
     create extension if not exists pg_cron with schema extensions;
     create extension if not exists pg_net with schema extensions;
     ```

   - Ainda no SQL Editor, execute o SQL abaixo. Ele substitui o job anterior e verifica as automações a cada cinco minutos (UTC), reduzindo a espera normal por um aviso novo. Como a avaliação percorre workspaces e dados, acompanhe `duration_ms` na resposta e `cron.job_run_details`; cinco minutos só são sustentáveis se a execução concluir antes da próxima chamada. Se houver sobreposição, erros ou custo excessivo, reduza a frequência ou separe as regras urgentes antes de manter esse intervalo.

     ```sql
     select cron.unschedule(jobid)
     from cron.job
     where jobname in ('run-automations-hourly', 'run-automations-every-five-minutes');

     select cron.schedule(
       'run-automations-every-five-minutes',
       '*/5 * * * *',
       $$
       select net.http_post(
         url := (
           select decrypted_secret
           from vault.decrypted_secrets
           where name = 'project_url'
         ) || '/functions/v1/run-automations',
         headers := jsonb_build_object(
           'Content-Type', 'application/json',
           'Authorization', 'Bearer ' || (
             select decrypted_secret
             from vault.decrypted_secrets
             where name = 'automation_cron_secret'
           )
         ),
         body := '{}'::jsonb,
         timeout_milliseconds := 30000
       );
       $$
     );
     ```

   - Confira se o job está ativo:

     ```sql
     select jobid, schedule, active
     from cron.job
     where jobname = 'run-automations-every-five-minutes';
     ```

     Para conferir as execuções, consulte `cron.job_run_details` no Dashboard. O `timeout_milliseconds` limita a requisição HTTP a 30 segundos. Não use uma chave de usuário no agendamento.

As automações desta fase geram avisos na central interna e, quando a pessoa habilita o aparelho, podem enviar push. O texto padrão é “Maeztro — Você tem um novo aviso”; a opção de privacidade permite apenas identificadores seguros, sem valores ou datas. Preferências de automação por regra continuam sendo respeitadas. Push não envia e-mail, WhatsApp ou mensagens aos alunos. O horário semanal padrão é segunda-feira às 8h de São Paulo. Regras sem dados necessários (por exemplo, ocupação sem horários cadastrados) ficam bloqueadas com o motivo registrado no histórico.

O CRM é privado ao proprietário. A migration `supabase/crm.sql` adiciona o funil de interessados, contatos, aulas experimentais, conversão com conferência de telefone e lembretes internos de follow-up. Professores designados veem na agenda apenas o horário e o rótulo “Aula experimental”.

Professores podem administrar alunos e aulas; o papel Financeiro tem leitura de finanças. A assinatura do proprietário autoriza membros ativos do workspace. Convites expiram em sete dias e só são aceitos por uma conta com o mesmo endereço de e-mail.
