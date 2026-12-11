# Vivarth — Cartão de crédito e Pix pela Cielo (API E-commerce 3.0)

Venda com cartão de crédito e Pix no site, sem boleto. O número do
cartão e o CVV **nunca** passam pelo site nem por esta função: o
navegador tokeniza direto na Cielo (Silent Order Post) e só o
`PaymentToken` (uso único, ~20 min) vem para cá. Parcelamento: 1x a
3x sem juros. O Pix é automático pela Cielo (Provider `Cielo2`, sem
certificado): a função gera o QR Code e o código copia-e-cola, o
cliente paga no app do banco e a Cielo avisa por webhook — o Pix
manual do Banco do Brasil foi retirado do site.

## Arquivos

- `config.ts` — secrets por variável de ambiente + credenciais de
  TESTE do sandbox (documentação oficial, só valem no sandbox).
- `cielo.ts` — cliente da API E-commerce 3.0 (venda, consulta, void,
  Pix) e do Silent Order Post (OAuth2 + AccessToken).
- `db.ts` — acesso ao banco + confirmação idempotente (cartão e Pix).
- `handler.ts` — rotas (`makeHandler`, com `buildDeps` real).
- `index.ts` — entrypoint (`serve(handler)`).
- `index.test.ts` — testes Deno (unitários + integração real no sandbox).
- `../card-charges.sql` — colunas `card_*` em `orders`, tabelas
  `card_charges` (kit) e `card_events` (log do webhook).
- `../pix-cielo.sql` — colunas `pix_*` em `orders`, tabelas
  `cielo_pix_charges` (kit) e `cielo_pix_events` (log do webhook).
- `../card-confirm.sql` — RPCs `confirm_card_payment` e
  `confirm_kit_card_payment`: a confirmação com cartão acontece
  numa só transação no banco (trava em `card_paid_at IS NULL` /
  `paid_at IS NULL`, emissão do ID no kit). A função chama estas
  RPCs — o SQL precisa estar rodado **antes** do redeploy.
- `../order-freight.sql` — colunas `freight*` em `orders` e
  sobrecarga de `create_order` com o frete: o total do pedido passa
  a incluir o frete, para o valor cobrado ser igual ao total
  mostrado ao cliente. O site passa o frete que já calcula; sem o
  SQL rodado, o site volta ao `create_order` original.

## Ações da função

Base: `https://<project-ref>.supabase.co/functions/v1/card-charge`

| Ação | Método | Para que serve |
| --- | --- | --- |
| `?action=sop-token` | GET | AccessToken do SOP + URL do script, para o site tokenizar o cartão no navegador. |
| `?action=create` | POST | Venda com `PaymentToken` (pedido da loja ou `kind=kit`). Autoriza e captura na mesma chamada. |
| `?action=status` | GET | Reconsulta a venda na Cielo e sincroniza o banco (polling do site quando fica pendente). |
| `?action=pix-create` | POST | Cobrança Pix (pedido da loja por `order_no`, ou `kind=kit` com Bearer). Devolve QR Code + copia-e-cola. |
| `?action=pix-status` | GET | Reconsulta o Pix na Cielo e sincroniza o banco (`?order_no=`, `?payment_id=` ou `?kind=kit` logado). |
| `?action=webhook` | POST | Post de Notificação da Cielo (`{PaymentId, ChangeType}`). Reconsulta antes de confirmar. Resolve cartão e Pix (pedido e kit). |
| `?action=void` | POST | Cancela/estorna uma venda com cartão. Só o dono logado (tabela `admins`). O mesmo `voidSale` serve para remover um QR Code Pix ainda não pago. |

Status da venda (`Payment.Status`): 1 autorizado, 2 pagamento
confirmado, 3 negado, 10 estornado, 11 reembolsado, 12 pendente,
13 cancelado, 20 agendado.

## Contrato do Pix com o site

`pix-create` (POST `{order_no | kind:"kit", customer:{name, identity}}`)
e `pix-status` (GET) devolvem 200 com:

```json
{
  "paid": false,
  "payment_id": "df0ef334-50b5-48ee-8de1-f44cbcc93203",
  "status": 12,
  "status_label": "pendente",
  "qr_code_base64": "iVBORw0KGgo...",
  "qr_code_string": "00020126...",
  "txid": "VIV1008",
  "expires_at": "2026-12-10T21:49:00.000Z",
  "amount_cents": 10000,
  "order_no": "VIV-1008"
}
```

- QR Code expira em 30 min (`expires_at` = criação + 1800 s). O
  `MerchantOrderId` enviado à Cielo é o `order_no` sem caracteres
  especiais (ex.: `VIV-1008` vira `VIV1008`, máx. 25 caracteres).
- Kit: `{kind:"kit", code:"VIV123456"}` no lugar de `order_no`
  (o `code` só vem quando o pagamento confirma e o ID é emitido).
- Pago: `pix-status` devolve `{paid:true, payment_id, order_no}`
  (kit: `{kind:"kit", paid:true, code}`) e o QR vem `null`.
- Erros: `{error}` com 400 (dados inválidos), 401 (kit sem login),
  404 (pedido/cadastro não encontrado) ou 502 (a Cielo recusou).
- Tentativa pendente não gera outro QR: o `pix-create` reconsulta o
  QR anterior em vez de criar outro.
- Confirmação (status 2 + valor igual ao pedido/kit): marca
  `pix_paid_at` (pedido) ou `paid_at` (kit), emite o ID do consultor
  no kit e envia o e-mail (`pagamento-aprovado` no pedido,
  `bem-vindo` no kit) pela função `send-mail`. Idempotente: confirmar
  de novo não duplica nada nem manda outro e-mail.

## Fluxo no site (`index.html`)

1. Na sacola, o cliente escolhe **Pix (Cielo)** ou **Cartão de
   crédito**.
2. Com Pix, o site chama `pix-create` e mostra o QR Code + o código
   copia-e-cola (expiração 30 min). O cliente paga no app do banco;
   o site consulta `pix-status` a cada 5 s. Confirmado (status 2):
   pedido marcado como pago e e-mail `pagamento-aprovado` enviado
   pela função. O webhook da Cielo confirma mesmo se o cliente
   fechar a página.
3. Com cartão, abre o formulário (modal): nome no cartão, número,
   validade, CVV, CPF do titular e parcelas (1x–3x sem juros).
4. O site pede `sop-token`, carrega o script do SOP e chama
   `bpSop_silentOrderPost` — o cartão vai direto para a Cielo.
5. Com o `PaymentToken`, o site chama `create`. Confirmado (status 2):
   pedido marcado como pago e e-mail `pagamento-aprovado` enviado pela
   função. Negado (status 3): o pedido continua registrado e o cliente
   pode tentar com outro cartão. Pendente (1 ou 12): o site consulta
   `status` a cada 5 s por até 2 min.
6. O kit também pode ser pago com Pix ou cartão (botão na etapa de
   pagamento e no status do cadastro). Confirmado: o ID é emitido e o
   e-mail `bem-vindo` é enviado pela função — nada de simulado.
7. Tentativa pendente não gera outra venda nem outro QR: o `create` e
   o `pix-create` reconsultam a tentativa anterior em vez de cobrar
   de novo.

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
O Pix usa os **mesmos** secrets do cartão (`CIELO_MERCHANT_ID` e
`CIELO_MERCHANT_KEY`) — não há secret novo.

Opcionais: `CIELO_API_BASE`, `CIELO_QUERY_BASE`,
`CIELO_SOP_AUTH_BASE`, `CIELO_SOP_API_BASE`, `CIELO_SOP_SCRIPT_URL`.

## Deploy (quando for ligar — NÃO foi feito ainda)

1. Rodar `supabase/card-charges.sql` no SQL Editor do Supabase
   (cria as colunas e tabelas do cartão; sem RLS — revisar antes de
   produção, como nas tabelas do Pix).
2. Rodar `supabase/pix-cielo.sql` no SQL Editor (colunas `pix_*` em
   `orders`, tabelas `cielo_pix_charges` e `cielo_pix_events`; sem
   RLS — revisar antes de produção).
3. Rodar `supabase/card-confirm.sql` no SQL Editor (RPCs de
   confirmação com cartão; só a service_role executa). **Antes** do
   redeploy da função, que já chama estas RPCs.
4. Rodar `supabase/order-freight.sql` no SQL Editor (colunas
   `freight*` em `orders` + `create_order` com frete). Antes de
   rodar, confira a definição atual com
   `select pg_get_functiondef(oid) from pg_proc where proname =
   'create_order';` — ela deve retornar o pedido com `order_no`.
5. Deploy da função (CLI na pasta `supabase`, com `--use-api`):
   `supabase functions deploy card-charge --use-api`
6. Salvar os secrets de **produção** no Supabase
   (`CIELO_MERCHANT_ID`, `CIELO_MERCHANT_KEY`,
   `CIELO_SOP_CLIENT_ID`, `CIELO_SOP_CLIENT_SECRET`) e
   `CIELO_SANDBOX=false`.
7. No portal Cielo, habilitar o **Pix** no cadastro (só um tipo de
   Pix pode estar ativo por CNPJ) e cadastrar a URL de notificação
   (Post de Notificação, **a mesma do cartão** — um só webhook
   resolve os dois):
   `https://<project-ref>.supabase.co/functions/v1/card-charge?action=webhook`
   e selecionar o evento de mudança de status.
8. Teste com Pix real (o plano do dono é um produto a R$ 1,00) e com
   cartão real.

## Limitação do sandbox (Pix)

A documentação oficial afirma que **a nova integração Pix ainda não
tem ambiente sandbox disponível**. Confirmado em teste real em
10/12/2026, com as credenciais de teste da documentação:

- Provider `Cielo2` no sandbox: **HTTP 400**,
  `[{Code: 129, Message: "Affiliation not found"}]` — recusado.
- Provider `Simulado` no sandbox: **HTTP 201**, Status 12,
  ReturnCode `"0"`, QR Code de teste (QrCodeString falso, com
  `pix@example.com` — **não pagável**), consulta devolve 12 e o void
  (remoção do QR) devolve Status 10.

Por isso `createPixCharge` usa `Simulado` no sandbox (padrão) e
`Cielo2` só em produção. O fluxo inteiro (criar QR, consultar,
webhook, confirmar, remover QR) é testável no sandbox com o
Simulado, mas **o pagamento Pix de verdade só pode ser testado em
produção**, com o Pix habilitado no cadastro Cielo e o teste de
R$ 1,00. O dinheiro do Pix cai na conta Cielo e depois é repassado
para a conta do dono (não cai direto no BB).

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
# Resultado em 10/12/2026: 32/32 — unitários (falsos, cartão + Pix,
# incluindo as RPCs de confirmação) + integração real no sandbox
# (SOP, venda 1x e 3x, negação, consulta, void, handler; Pix Cielo2
# recusado com Code 129 e Pix Simulado com QR, consulta, void e
# handler fim-a-fim).
```

Teste jsdom do checkout (`test.js`, na raiz do trabalho local):
130/130 em 10/12/2026 — seletor Pix/cartão, Pix da Cielo (QR,
código, polling, "Já paguei", expiração, erro sem fallback), SOP sem
vazar número/CVV, CPF inválido, débito recusado, confirmação/negação
do pedido, kit, parcelamento no produto, frete no `create_order`
(valor, origem e destino, volta ao original sem o SQL, frete zero
acima de R$ 149,99), sem boleto em lugar nenhum, preços/frete sem
mudança.

## O que NÃO está aqui (próximos passos)

- **Cartão de débito:** exige autenticação 3DS (o banco do cliente
  abre uma tela de confirmação e volta para o site). O formulário
  recusa débito por enquanto, com aviso claro.
- **Produção:** credenciais do dono, deploy, Pix habilitado no
  cadastro Cielo, webhook e teste real de R$ 1,00 (Pix e cartão).
- **Boleto:** o dono disse que não vai vender por boleto por enquanto
  — não implementado em lugar nenhum.
- **Cancelar QR pelo site:** o `voidSale` já remove um QR Pix, mas
  não há ação `pix-void` na função — se o site precisar cancelar um
  QR expirado, é só expor o `void` para Pix (mesmo padrão do void
  de cartão, com `pix_payment_id`).
