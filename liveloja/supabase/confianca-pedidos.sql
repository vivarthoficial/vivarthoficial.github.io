-- LiveLoja — regras de confiança: retenção, avaliação, prova de envio e punição
-- Rodar uma vez no SQL Editor do projeto Supabase GRATUITO da LiveLoja,
-- junto de verificacao-vendedores.sql e rastreio-vendas.sql
-- (usa public.is_liveloja_admin()).
--
-- Regras fechadas pelo Maicon (15/12/2026):
--  * Todo cadastro (comprador, loja, afiliado) com documento + foto do
--    rosto; CNPJ: foto do dono/representante (verificacao-vendedores.sql).
--  * Pagamento retido pela LiveLoja e liberado SÓ para conta/Pix no nome
--    da pessoa ou do CNPJ do cadastro (mesmo titular).
--  * Loja posta em até 2 dias úteis com PROVA DE ENVIO: foto ou vídeo
--    curto (~30s) embalando/enviando, em bucket PRIVADO.
--  * Cliente tem 48h após a entrega para avaliar (foto, estrelas e
--    descrição). Sem avaliação em 48h = entregue e tudo certo.
--  * Vendedor e afiliado recebem 7 dias depois da entrega confirmada.
--  * Loja que não envia (inclusive o que o afiliado vendeu) recebe
--    punição progressiva: advertência -> menor alcance -> suspensão.
--
-- Segurança: RLS ligado, SEM políticas públicas. Quem grava é o backend
-- (service_role / função segura após pagamento confirmado pelo gateway),
-- nunca a página pública com a chave anon. Só o dono lê pela API.
-- Valores em centavos. Chave Pix nunca em texto puro aqui: guardar só
-- referência tokenizada no provedor de pagamento + dados mascarados.

create table if not exists public.payout_accounts (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  user_id uuid not null,                  -- auth.users do vendedor/afiliado
  titular_nome text not null,             -- igual ao documento/CNPJ
  titular_documento text not null,        -- CPF ou CNPJ (só dígitos)
  pix_mascarada text,                     -- ex.: '12•••89' (nunca a chave inteira)
  provedor_ref text,                      -- token/referência no gateway
  verificado boolean not null default false, -- titular == cadastro conferido
  unique (user_id, titular_documento)
);

create table if not exists public.trust_orders (
  id text primary key,                    -- nº do pedido, ex.: LL-1001
  created_at timestamptz not null default now(),
  comprador_id uuid,
  loja_id text not null,
  afiliado_id uuid,
  total_centavos bigint not null check (total_centavos >= 0),
  status text not null default 'pago_retido'
    check (status in ('pago_retido','enviado','entregue',
                      'entrega_confirmada','liberado','reembolsado','cancelado')),
  prazo_envio timestamptz not null,       -- pago + 2 dias úteis
  enviado_em timestamptz,
  entregue_em timestamptz,
  prazo_avaliacao timestamptz,            -- entregue + 48h
  entrega_confirmada_em timestamptz,      -- avaliação OU fim das 48h
  liberacao_em timestamptz,               -- confirmada + 7 dias
  liberado_em timestamptz,
  -- Liberação nunca antes de confirmada + 7 dias:
  constraint liberacao_respeita_7_dias check (
    liberacao_em is null or entrega_confirmada_em is null
    or liberacao_em >= entrega_confirmada_em + interval '7 days')
);

create index if not exists trust_orders_loja_idx
  on public.trust_orders (loja_id, created_at desc);
create index if not exists trust_orders_prazo_envio_idx
  on public.trust_orders (prazo_envio) where status = 'pago_retido';
create index if not exists trust_orders_liberacao_idx
  on public.trust_orders (liberacao_em) where status = 'entrega_confirmada';

-- Prova de envio: foto ou vídeo curto embalando/enviando o produto.
-- Arquivo em bucket PRIVADO 'provas-envio' (criar no painel do Supabase,
-- public = false); aqui fica só o caminho. Histórico visível para a loja
-- e para o dono por link assinado temporário gerado pelo backend.
create table if not exists public.shipment_proofs (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  pedido_id text not null references public.trust_orders(id),
  loja_id text not null,
  tipo text not null check (tipo in ('foto','video')),
  caminho text not null,                  -- ex.: LL-1001/prova-1.mp4
  duracao_segundos int check (duracao_segundos is null or duracao_segundos <= 60),
  hash_sha256 text                        -- prova de integridade do arquivo
);

create index if not exists shipment_proofs_pedido_idx
  on public.shipment_proofs (pedido_id, created_at);
create index if not exists shipment_proofs_loja_idx
  on public.shipment_proofs (loja_id, created_at desc);

-- Avaliação do cliente (foto, estrelas e descrição), até 48h da entrega.
create table if not exists public.order_reviews (
  pedido_id text primary key references public.trust_orders(id),
  created_at timestamptz not null default now(),
  comprador_id uuid,
  estrelas int not null check (estrelas between 1 and 5),
  texto text,
  foto_caminho text                       -- bucket privado 'avaliacoes'
);

-- Punições da loja que não envia (inclusive venda do afiliado).
create table if not exists public.store_penalties (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  loja_id text not null,
  pedido_id text references public.trust_orders(id),
  nivel int not null check (nivel between 1 and 4),
  -- 1 advertência · 2 menor alcance · 3 suspensão 7 dias · 4 suspensão 30 dias
  motivo text not null,
  suspenso_ate timestamptz
);

create index if not exists store_penalties_loja_idx
  on public.store_penalties (loja_id, created_at desc);

alter table public.payout_accounts enable row level security;
alter table public.trust_orders enable row level security;
alter table public.shipment_proofs enable row level security;
alter table public.order_reviews enable row level security;
alter table public.store_penalties enable row level security;

-- Só o dono lê pela API; escrita é do backend (service_role ignora RLS).
-- Loja/afiliado/comprador veem o próprio pedido por função segura do
-- backend, nunca direto com a chave pública.
drop policy if exists "dono le pedidos confianca" on public.trust_orders;
create policy "dono le pedidos confianca"
  on public.trust_orders for select
  to authenticated
  using (public.is_liveloja_admin());

drop policy if exists "dono le provas de envio" on public.shipment_proofs;
create policy "dono le provas de envio"
  on public.shipment_proofs for select
  to authenticated
  using (public.is_liveloja_admin());

drop policy if exists "dono le punicoes" on public.store_penalties;
create policy "dono le punicoes"
  on public.store_penalties for select
  to authenticated
  using (public.is_liveloja_admin());

-- Bucket privado das provas (se o SQL tiver permissão no projeto;
-- senão, criar no painel: Storage -> New bucket -> 'provas-envio',
-- Public bucket DESLIGADO). Sem políticas públicas de leitura/escrita:
-- upload e link assinado passam pelo backend.
insert into storage.buckets (id, name, public)
values ('provas-envio', 'provas-envio', false)
on conflict (id) do nothing;

insert into storage.buckets (id, name, public)
values ('avaliacoes', 'avaliacoes', false)
on conflict (id) do nothing;
