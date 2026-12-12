# Vivarth — auth-reset (redefinição de senha por e-mail)

Edge Function do Supabase que cuida do "esqueci a senha" do site
(https://vivarthoficial.github.io). Não pede login — quem esqueceu a
senha não tem como se autenticar.

## Ações (`?action=`)

### `request-code` — POST `{ "email": "..." }`

1. Procura o e-mail no Auth (Admin API).
2. Se o e-mail **não existir**, responde `{ "ok": true }` do mesmo
   jeito — não revela se o e-mail existe.
3. Se existir: limite de **5 códigos por e-mail/hora** (HTTP 429 se
   passar), gera um código de **6 dígitos**, guarda **só o hash
   SHA-256** na tabela `password_reset_codes` (nunca o código em
   texto), validade de **15 minutos**, e chama o `send-mail` com o
   template `redefinir-senha`.
4. Se o envio do e-mail falhar, devolve HTTP 503.

### `reset` — POST `{ "email": "...", "code": "123456", "new_password": "..." }`

1. Exige senha na regra única da Vivarth: **8 a 20 caracteres, com 1 letra maiúscula, 1 número e 1 caractere especial** (HTTP 400 fora da regra).
2. Valida o código: hash igual ao guardado, não expirado, não usado
   e com menos de **5 tentativas**. Cada falha incrementa `attempts`.
3. Qualquer falha de validação devolve o erro genérico
   `"código inválido ou expirado"` (HTTP 400) — sem dizer o motivo.
4. Se válido: redefine a senha com a Auth Admin API
   (`updateUserById`) e marca o código como usado (`used_at`).

## Respostas

- Sucesso: `{ "ok": true }`
- Erro: `{ "error": "..." }` (português simples)
- CORS liberado só para `https://vivarthoficial.github.io`.

## Banco de dados

Rodar **antes** do deploy, no SQL Editor do Supabase:

```sql
-- arquivo: supabase/password-reset-codes.sql
```

Cria a tabela `password_reset_codes` (`id`, `user_id`, `code_hash`,
`expires_at`, `attempts`, `used_at`, `created_at`) com RLS ligada e
**sem políticas** para anon/authenticated — só service_role acessa.

## Deploy (painel do Supabase)

1. Rodar `supabase/password-reset-codes.sql` no SQL Editor.
2. Deploy da função `auth-reset` (pasta
   `supabase/functions/auth-reset/`).
3. Secrets da função: `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY`
   (os mesmos que o `send-mail` já usa). A função chama o `send-mail`
   por fetch com a service_role.
4. Pré-requisito: o `send-mail` precisa estar com os templates
   `cadastro-confirmado` e `redefinir-senha` (o `redefinir-senha`
   fica fora da trava anti-duplicata, para cada código novo chegar).

## Testes

```bash
cd supabase/functions/auth-reset
deno test --allow-all --node-modules-dir=false index.test.ts
```

Os testes usam cliente Auth e envio mockados (nada real é enviado ou
alterado). Valores usados nos testes são falsos, marcados como teste.
