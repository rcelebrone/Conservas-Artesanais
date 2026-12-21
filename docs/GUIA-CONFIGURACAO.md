# Guia de Configuração — Conservas Artesanais (`conservasartesanais.com.br`)

Este guia reúne o passo a passo completo do que você precisa configurar e **onde** configurar cada serviço para colocar o e-commerce **Conservas Artesanais** no ar em produção na Vercel.

---

## 1. Banco de Dados PostgreSQL (Neon)

1. Acesse **[neon.tech](https://neon.tech)** e crie um novo projeto (ex.: `conservas-artesanais`).
2. Copie as duas URLs de conexão do banco:
   - **Connection String com Pooler** (`-pooler...sslmode=require&pgbouncer=true`) -> será a `DATABASE_URL`.
   - **Connection String Direta** (sem `-pooler`) -> será a `DIRECT_URL` (usada pelas migrations do Prisma).

---

## 2. E-mails Transacionais (Gmail SMTP — 2FA e Notificações)

1. Acesse a conta Google que enviará os e-mails da loja (e receberá os alertas/códigos 2FA).
2. Ative a **Verificação em duas etapas** em [myaccount.google.com/security](https://myaccount.google.com/security).
3. Crie uma **Senha de App** em [myaccount.google.com/apppasswords](https://myaccount.google.com/apppasswords) (16 caracteres, sem espaços).
4. Anote:
   - `SMTP_HOST`: `smtp.gmail.com`
   - `SMTP_PORT`: `465`
   - `SMTP_SECURE`: `true`
   - `SMTP_USER`: seu e-mail Gmail
   - `SMTP_PASS`: a senha de app de 16 caracteres
   - `SMTP_FROM`: `Conservas Artesanais <seu-email@gmail.com>`

---

## 3. Pagamentos Pix (Mercado Pago)

1. Acesse o **[Painel de Desenvolvedores do Mercado Pago](https://www.mercadopago.com.br/developers/panel/app)** com a conta recebedora da loja.
2. Crie uma aplicação (ex.: `Conservas Artesanais`) e vá em **Credenciais de produção**:
   - Copie o **Access Token** (`APP_USR-...`) -> `MERCADO_PAGO_ACCESS_TOKEN`.
3. No menu **Webhooks** da mesma aplicação:
   - **URL de produção**: `https://conservasartesanais.com.br/api/webhooks/mercadopago`
   - **Eventos**: marque `Pagamentos (payments)`.
   - Copie a **Assinatura secreta** gerada -> `MERCADO_PAGO_WEBHOOK_SECRET`.

---

## 4. Cálculo de Frete Correios (Melhor Envio)

1. Acesse **[melhorenvio.com.br](https://melhorenvio.com.br)** (ambiente de produção) com a conta da loja.
2. Vá em **Integrações -> Tokens de Acesso** (ou Gerenciar Aplicações / Token Pessoal) e gere um novo token Bearer de produção:
   - Copie o token -> `MELHOR_ENVIO_TOKEN`.
3. O **CEP de origem**, **endereço de postagem** e **e-mail de contato** poderão ser ajustados diretamente pelo painel administrativo `/gerenciar-conservas` -> aba **Configurações**.

---

## 5. Segredos e Senha Inicial do Administrador (`/gerenciar-conservas`)

No seu terminal local, dentro da pasta do projeto:

1. Gere o segredo de sessão administrativa (`ADMIN_SESSION_SECRET`):
   ```bash
   openssl rand -base64 32
   ```
2. Crie um arquivo temporário `pass.md` na raiz do projeto com a senha inicial desejada e gere o hash `scrypt`:
   ```bash
   npm run admin:hash-pass
   ```
   Copie o valor `scrypt$...` exibido no terminal -> `ADMIN_INITIAL_PASSWORD_HASH` (e apague o `pass.md` caso não tenha sido removido).

---

## 6. Hospedagem e Domínio na Vercel

1. Crie um novo repositório no GitHub e faça push do projeto para a branch `main`.
2. Acesse **[vercel.com](https://vercel.com)** -> **Add New Project** -> importe o repositório.
3. Em **Settings -> Environment Variables** (ambiente **Production**), cadastre todas as variáveis do `.env.example`:
   - `DATABASE_URL`
   - `DIRECT_URL`
   - `ADMIN_SESSION_SECRET`
   - `ADMIN_EMAIL` (e-mail do super-admin inicial, que receberá os códigos 2FA)
   - `ADMIN_INITIAL_PASSWORD_HASH`
   - `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`
   - `MERCADO_PAGO_ACCESS_TOKEN`
   - `MERCADO_PAGO_WEBHOOK_SECRET`
   - `APP_PUBLIC_URL` = `https://conservasartesanais.com.br`
   - `MELHOR_ENVIO_TOKEN`
4. Em **Settings -> Domains**, adicione `conservasartesanais.com.br` (e `www.conservasartesanais.com.br` se desejar redirecionamento) e aponte os registros DNS (`A` / `CNAME`) no seu provedor de domínio (Registro.br / Cloudflare) conforme instruído pela Vercel.

---

## 7. Deploy Automático via GitHub Actions (CI/CD)

Para que o workflow `.github/workflows/ci-cd.yml` execute migrations (`prisma migrate deploy`), provisione o admin (`npm run db:seed:admin`) e publique na Vercel a cada push na `main`, configure em **GitHub -> Settings -> Secrets and variables -> Actions**:

- `VERCEL_TOKEN`: criado em [vercel.com/account/tokens](https://vercel.com/account/tokens)
- `VERCEL_ORG_ID`: encontrado em Vercel -> Team/Account Settings (ou em `.vercel/project.json` após `vercel link`)
- `VERCEL_PROJECT_ID`: encontrado em Vercel -> Project Settings -> General

---

## 8. Primeiros Passos Após o Deploy

1. Acesse **`https://conservasartesanais.com.br/gerenciar-conservas`**.
2. Faça login com `ADMIN_EMAIL` e a senha definida no passo 5, e informe o código **2FA** enviado por e-mail.
3. Na aba **Configurações**, confirme o CEP de origem, o endereço de postagem e o e-mail de contato.
4. Na aba **Conservas**, cadastre seus produtos (Foto, Nome, Ingredientes separados por vírgula para gerar o filtro lateral, Descrição, Validade em dias, Lote, Preço, Estoque, Peso e Dimensões).
5. (Opcional) Na aba **Frete**, configure valores fixos por UF caso queira usar tabela manual como contingência.
