# Vivarth — Cartão de crédito pela Cielo (API E-commerce 3.0)

Venda com cartão de crédito no site, sem tirar o Pix manual do Banco do
Brasil do ar e sem boleto. O número do cartão e o CVV **nunca** passam
pelo site nem por esta função: o navegador tokeniza direto na Cielo
(Silent Order Post) e só o `PaymentToken` (uso único, ~20 min) vem para
cá. Parcelamento: 1x a 3x sem juros.

## Arquivos

- `config.ts` — secrets por variável de ambiente + credenciais de
  TESTE do sandbox (documentação oficial, só valem no sandbox).
- `cielo.ts` — cliente da API E-commerce 3.0 (venda, consulta, void)
  e do Silent Order Post (OAuth2 + AccessToken).
- `db.ts` — acesso ao banco + confirmação idempotente.
- `handler.ts` — rotas (`makeHandler`, com `buildDeps` real).
- `index.ts` — entrypoint (`serve(handler)`).
- `index.test.ts` — testes Deno (unitários + integração real no sandbox).
- `../card-charges.sql` — colunas `card_*` em `orders`, tabelas
  `card_charges` (kit) e `card_events` (log do webhook).

## Ações da função

Base: `https://<project-ref>.supabase.co/functions/v1/card-charge`

| Ação | Método | Para que serve |
| --- | --- | --- |
| `?action=sop-token` | GET | AccessToken do SOP + URL do script, para o site tokenizar o cartão no navegador. |
| `?action=create` | POST | Venda com `PaymentToken` (pedido da loja ou `kind=kit`). Autoriza e captura na mesma chamada. |
| `?action=status` | GET | Reconsulta a venda na Cielo e sincroniza o banco (polling do site quando fica pendente). |
| `?action=webhook` | POST | Post de Notificação da Cielo (`{PaymentId, ChangeType}`). Reconsulta antes de confirmar. |
| `?action=void` | POST | Cancela/estorna uma venda. Só o dono logado (tabela `admins`). |

Status da venda (`Payment.Status`): 1 autorizado, 2 pagamento
confirmado, 3 negado, 10 estornado, 11 reembolsado, 12 pendente,
13 cancelado, 20 agendado.

## Fluxo no site (`index.html`)

1. Na sacola, o cliente escolhe **Pix (Banco do Brasil)** ou
   **Cartão de crédito** (o pedido é registrado com `payment` igual a
   `Pix` ou `Cartão de crédito` — o RPC `create_order` já aceita os dois).
2. Com cartão, abre o formulário (modal): nome no cartão, número,
   validade, CVV, CPF do titular e parcelas (1x–3x sem juros).
3. O site pede `sop-token`, carrega o script do SOP e chama
   `bpSop_silentOrderPost` — o cartão vai direto para a Cielo.
4. Com o `PaymentToken`, o site chama `create`. Confirmado (status 2):
   pedido marcado como pago e e-mail `pagamento-aprovado` enviado pela
   função. Negado (status 3): o pedido continua registrado e o cliente
   pode tentar com outro cartão. Pendente (1 ou 12): o site consulta
   `status` a cada 5 s por até 2 min.
5. O kit também pode ser pago com cartão (botão na etapa de pagamento
   e no status do cadastro). Confirmado: o ID é emitido e o e-mail
   `bem-vindo` é enviado pela função — nada de simulado.
6. Tentativa pendente não gera outra venda: o `create` reconsulta a
   venda anterior em vez de cobrar de novo.

## Secrets (Supabase → Edge Functions → card-charge)

| Secret | Para que serve |
| --- | --- |
| `CIELO_MERCHANT_ID` | MerchantId da conta Cielo (produção, vem do dono). |
| `CIELO_MERCHANT_KEY` | MerchantKey da conta Cielo (produção, vem do dono). |
| `CIELO_SOP_CLIENT_ID` | ClientId do Silent Order Post (portal Cielo/Braspag). |
| `CIELO_SOP_CLIENT_SECRET` | ClientSecret do Silent Order Post. |
| `CIELO_SANDBOX` | `true` = sandbox (padrão), `false` = produção. |

Sem os secrets e com `CIELO_SANDBOX=true`, a função usa as
credenciais de **teste** da documentação oficial da Cielo (fixas e
públicas, só valem no sandbox). Em produção sem secrets, a função
recusa qualquer cobrança. Nunca há secret de produção no código.

Opcionais: `CIELO_API_BASE`, `CIELO_QUERY_BASE`,
`CIELO_SOP_AUTH_BASE`, `CIELO_SOP_API_BASE`, `CIELO_SOP_SCRIPT_URL`.

## Deploy (quando for ligar — NÃO foi feito ainda)

1. Rodar `supabase/card-charges.sql` no SQL Editor do Supabase
   (cria as colunas e tabelas; sem RLS — revisar antes de produção,
   como nas tabelas do Pix).
2. Deploy da função (CLI na pasta `supabase`, com `--use-api`):
   `supabase functions deploy card-charge --use-api`
3. Salvar os secrets de **produção** no Supabase
   (`CIELO_MERCHANT_ID`, `CIELO_MERCHANT_KEY`,
   `CIELO_SOP_CLIENT_ID`, `CIELO_SOP_CLIENT_SECRET`) e
   `CIELO_SANDBOX=false`.
4. No portal Cielo, cadastrar a URL de notificação (Post de
   Notificação):
   `https://<project-ref>.supabase.co/functions/v1/card-charge?action=webhook`
   e selecionar o evento de mudança de status.
5. Teste com cartão real (o plano do dono é um produto a R$ 1,00).

## Cartões de teste (sandbox)

- **Aprova:** Master `5555555555554444`, validade 12/2030, CVV 123,
  titular "Comprador Teste Cielo", CPF `12345678909`.
- **Nega:** Visa `4012001037141112` (mesma validade/CVV) — status 3,
  "Not Authorized".
- Não usar `4532117080573700` nem `4024007153763191`: falham no
  Luhn e a Cielo recusa com `CP990`.

## Testes

```bash
# Função (a partir desta pasta; --node-modules-dir=false porque a raiz
# do projeto tem package.json dos testes jsdom do site):
deno test --allow-all --node-modules-dir=false index.test.ts
# Resultado em 10/12/2026: 18/18 — unitários (falsos) + integração real
# no sandbox (SOP, venda 1x e 3x, negação, consulta, void, handler).
```

Teste jsdom do checkout (`test.js`, na raiz do trabalho local):
46/46 em 10/12/2026 — seletor Pix/cartão, Pix manual intacto (QR de
verdade, sem banner de demonstração), SOP sem vazar número/CVV,
CPF inválido, débito recusado, confirmação/negação do pedido, kit,
parcelamento no produto, preços/frete sem mudança.

## O que NÃO está aqui (próximos passos)

- **Cartão de débito:** exige autenticação 3DS (o banco do cliente
  abre uma tela de confirmação e volta para o site). O formulário
  recusa débito por enquanto, com aviso claro.
- **Produção:** credenciais do dono, deploy, webhook e teste real.
- **Boleto:** o dono disse que não vai vender por boleto por enquanto
  — não implementado em lugar nenhum.
