# Plataforma de Fidelidade (multiempresa)

Programa de fidelidade para vários restaurantes num só sistema. Cada restaurante é uma **empresa**, com a sua marca, os seus clientes, a sua equipe e as suas integrações, sem nenhum acesso aos dados das outras. Next.js 14 + Supabase.

A TMK é a primeira empresa (`supabase/seed/tmk.sql`).

## Como fica organizado

| Quem | Onde | O que faz |
|---|---|---|
| Você (dono da plataforma) | `/plataforma` | Cria empresas e o login do responsável, bloqueia e reativa. Vê só números (cartões, clientes, equipe), nunca os dados dos clientes. |
| Dono/equipe do restaurante | `/admin` | Painel completo da própria empresa, com a marca dela. |
| Caixa | `/scanner` | Lança compras e resgates nas lojas da empresa. |
| Cliente do restaurante | `/c/<empresa>/<cartão>` e `/card/<token>` | Cadastro e cartão no celular, com a marca do restaurante. |

O mesmo CPF pode ter cartão em dois restaurantes: são cadastros separados, com saldos separados.

## Segurança entre empresas

O isolamento não depende só do código; o próprio banco garante:

1. **Chaves compostas `(company_id, id)`**: um registro só pode apontar para outro da mesma empresa. Um cartão da empresa B nunca usa um modelo, cliente ou loja da empresa A, nem por erro do sistema.
2. **RLS por empresa e por papel**: as telas do painel consultam o banco com o login do usuário. O banco só devolve linhas da empresa dele e só nas áreas que o papel permite (o caixa não lê a base de clientes, por exemplo). A regra está na função `has_perm()` e espelha `src/lib/auth.ts`.
3. **Chave pública sem acesso**: a chave `anon` não lê nenhuma tabela nem executa nenhuma função. Saldo só muda pela função `commit_card_op`, que só o servidor executa, e a empresa das transações vem sempre do cartão.
4. **Senhas de integração** (WhatsApp, SMTP, Saipos…) ficam numa tabela sem acesso por login, nem para o dono; o painel mostra mascarado.
5. **Empresa bloqueada** para tudo de uma vez: painel, scanner, cadastro, cartão do cliente, API, automações e Saipos.
6. **Webhooks** só para endereços https públicos (bloqueia rede interna e metadados de nuvem).
7. **Equipe**: ninguém concede permissão que não tem nem altera o próprio acesso.

`tests/e2e` tem 102 testes ponta a ponta, entre eles cerca de 40 que tentam vazar dados entre duas empresas pelo painel, scanner, API e acesso direto ao banco.

## O que tem (por empresa)

**8 tipos de cartão**: Selos, Cashback (níveis progressivos), Desconto, Cupom, Recompensas (catálogo de pontos), Assinatura, Gift card e Multipass.

**Configuração por cartão**: happy hour, bônus de boas-vindas e de aniversário, validade do cartão e de cada crédito (FIFO), indicação com bônus para os dois lados, limite de emissão, formulário de cadastro editável, aceite LGPD e de ofertas, visual (herda a marca da empresa ou define o próprio), links, termos, links UTM com QR por canal e cartaz A5.

**Cartão do cliente (PWA)**, **Scanner do caixa (PWA)** com modo totem, **Painel** (visão geral, CRM com exclusão LGPD, campanhas segmentadas por push/WhatsApp/SMS/e-mail, mensagens automáticas, promoções, automações, avaliações, lojas e equipe com permissões, relatórios CSV, **Minha empresa** para logo e cores).

**Integrações (cada empresa com as suas)**: Saipos (crédito automático pelo CPF na nota), WhatsApp (Z-API ou Meta), SMS (Twilio), e-mail (SMTP), Telegram, webhooks assinados (`X-Loyalty-Signature`) e API pública (`Authorization: Bearer lyt_…`).

## Colocar no ar

### 1. Supabase

Em um projeto novo, rode no **SQL Editor**, na ordem:

1. `supabase/migrations/0001_schema.sql`
2. `supabase/migrations/0002_storage_and_admin.sql`
3. `supabase/seed/tmk.sql` (cria a TMK com as 8 lojas e IDs do Saipos)

Em **Authentication → Users → Add user**, crie seu login e rode (troque o e-mail):

```sql
-- você como dono da plataforma
insert into platform_admins (user_id) select id from auth.users where email = 'seu@email.com';

-- você como dono da TMK (opcional; pode ser outro login)
insert into managers (id, company_id, full_name, email, role)
select u.id, c.id, 'Thiago', u.email, 'owner'
from auth.users u, companies c where u.email = 'seu@email.com' and c.slug = 'tmk';
```

Em **Authentication → URL Configuration**, coloque o endereço do sistema em *Site URL*.

> Este schema é novo. Se a versão anterior (só TMK) já estiver no ar com clientes reais, não rode por cima: é preciso uma migração de dados.

### 2. Variáveis de ambiente

Copie `.env.example` para `.env.local` e preencha. Chaves de push: `npx web-push generate-vapid-keys`.

### 3. Hospedagem

**Vercel**: importe, cole as variáveis e publique. O `vercel.json` agenda as tarefas (a cada 5 min, Saipos a cada 30 min, diária às 9h); crons de 5 min exigem o plano Pro.

**Plano grátis**: agende em [cron-job.org](https://cron-job.org):

| URL | Frequência |
|---|---|
| `https://SEU-DOMINIO/api/cron/frequent?key=CRON_SECRET` | a cada 5 min |
| `https://SEU-DOMINIO/api/cron/saipos?key=CRON_SECRET` | a cada 30 min |
| `https://SEU-DOMINIO/api/cron/daily?key=CRON_SECRET` | todo dia 9h |

As tarefas rodam para todas as empresas ativas; erro numa empresa não para as outras.

### 4. Novo restaurante

1. Em `/plataforma` → **Nova empresa**: nome, endereço (slug) e o responsável (e-mail e senha, ou convite por e-mail).
2. O responsável entra em `/admin` → **Minha empresa** (logo e cores) → **Lojas e equipe** → **Cartões** → **Integrações**.

## Desenvolvimento

```bash
npm install
npm run dev        # http://localhost:3000
npx vitest run     # motor de regras
```

Teste ponta a ponta (Postgres local + PostgREST): veja `tests/e2e/README.md`.

### API pública (por empresa)

```
GET  /api/v1/cards?cpf=52998224725
POST /api/v1/cards                        {template, values, consent_lgpd, consent_marketing}
POST /api/v1/cards/<código>/operations    {op:{op:"purchase",amount:12000}, store_code:"00009", external_ref:"pdv-123"}
```

A chave só enxerga a empresa que a gerou. Valores em centavos; `external_ref` impede lançar a mesma venda duas vezes.

## Próxima fase

- Cobrança recorrente por cartão com bloqueio automático em 24h se o pagamento falhar (hoje o bloqueio é manual em `/plataforma`).
- Cadastro de novos restaurantes pelo próprio site, com teste grátis.
- Nome, marca e domínio da plataforma (`NEXT_PUBLIC_PLATFORM_NAME` troca o nome; as cores neutras ficam em `src/lib/brand.ts`).
- Apple Wallet e Google Wallet.
