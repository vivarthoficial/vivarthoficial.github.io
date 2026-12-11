-- Vivarth — Produtos pelo Painel do Dono (CMS) — 11/12/2026.
-- RODAR NO SQL EDITOR DO SUPABASE (projeto Vivarth), DEPOIS de
-- supabase/seguranca.sql. Idempotente.
--
-- Como funciona:
-- - public.products guarda o catálogo (loja + Viva Art). O site lê
--   pela RPC public_products() (só ativos, sem acesso direto à
--   tabela). Se o banco falhar ou a tabela estiver vazia, o site usa
--   o catálogo embutido no código (nunca loja vazia).
-- - O dono cadastra/edita/desativa/remove na aba Produtos do painel
--   (#/admin), via RPCs que conferem is_vivarth_admin no servidor.
--   Mudança aparece na loja sem republicar o site.
-- - Remover = soft delete (deleted_at): some da loja, histórico de
--   pedidos continua íntegro.
-- - Foto: URL https ou data URI otimizada (o painel reduz a foto no
--   navegador antes de salvar). Foto vazia nos Viva Art do seed: o
--   site mantém a foto embutida no código para esses ids.
-- - O seed abaixo traz os 42 produtos atuais (loja +
--   10 Viva Art + Body Splash Collection). Rodar de novo NÃO sobrescreve edição do dono
--   (on conflict do nothing).

create table if not exists public.products (
  id text primary key,
  name text not null,
  description text not null default '',
  price numeric(12,2),
  consult_price numeric(12,2),
  pv numeric(12,2),
  category text not null default 'Perfumes',
  image text,
  stock int,
  sku text,
  weight_g int,
  height_cm numeric(8,2),
  width_cm numeric(8,2),
  length_cm numeric(8,2),
  active boolean not null default true,
  sort_order int not null default 0,
  extra jsonb not null default '{}'::jsonb,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.products enable row level security;
revoke all on public.products from anon, authenticated;
grant select, insert, update, delete on public.products to service_role;

-- Catálogo público: só ativos e não removidos.
create or replace function public.public_products()
returns jsonb
language sql
security definer
set search_path = public
stable
as $func$
  select coalesce(jsonb_agg(to_jsonb(p) - 'deleted_at' order by p.sort_order, p.created_at), '[]'::jsonb)
    from public.products p
   where p.active and p.deleted_at is null;
$func$;
revoke all on function public.public_products() from public;
grant execute on function public.public_products() to anon, authenticated;

-- Lista completa para o dono (inclui desativados/removidos recentes).
create or replace function public.admin_list_products()
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $func$
begin
  if not public.is_vivarth_admin() then raise exception 'só o dono'; end if;
  return coalesce((
    select jsonb_agg(to_jsonb(p) order by p.sort_order, p.created_at)
      from public.products p
  ), '[]'::jsonb);
end;
$func$;

-- Criar/editar produto (o painel manda o objeto inteiro).
create or replace function public.admin_upsert_product(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $func$
declare v_id text; v_row public.products;
begin
  if not public.is_vivarth_admin() then raise exception 'só o dono'; end if;
  v_id := lower(regexp_replace(trim(coalesce(p->>'id','')), '[^a-zA-Z0-9-]+', '-', 'g'));
  if v_id = '' or length(v_id) > 60 then raise exception 'id inválido'; end if;
  if coalesce(trim(p->>'name'),'') = '' then raise exception 'nome obrigatório'; end if;
  if (p->>'price') is not null and (p->>'price')::numeric < 0 then raise exception 'preço inválido'; end if;
  if (p->>'stock') is not null and ((p->>'stock')::int < 0 or (p->>'stock')::int > 1000000) then
    raise exception 'estoque inválido';
  end if;
  if (p->>'weight_g') is not null and ((p->>'weight_g')::int < 0 or (p->>'weight_g')::int > 1000000) then
    raise exception 'peso inválido';
  end if;
  if length(coalesce(p->>'image','')) > 400000 then raise exception 'foto muito grande: reduza a imagem'; end if;
  insert into public.products
    (id,name,description,price,consult_price,pv,category,image,stock,active,sort_order,extra,
     sku,weight_g,height_cm,width_cm,length_cm)
  values
    (v_id,
     trim(p->>'name'),
     coalesce(p->>'description',''),
     (p->>'price')::numeric,
     (p->>'consult_price')::numeric,
     (p->>'pv')::numeric,
     coalesce(nullif(trim(p->>'category'),''),'Perfumes'),
     nullif(p->>'image',''),
     (p->>'stock')::int,
     coalesce((p->>'active')::boolean,true),
     coalesce((p->>'sort_order')::int,0),
     coalesce(p->'extra','{}'::jsonb),
     nullif(trim(coalesce(p->>'sku','')),''),
     (p->>'weight_g')::int,
     (p->>'height_cm')::numeric,
     (p->>'width_cm')::numeric,
     (p->>'length_cm')::numeric)
  on conflict (id) do update set
    name = excluded.name,
    description = excluded.description,
    price = excluded.price,
    consult_price = excluded.consult_price,
    pv = excluded.pv,
    category = excluded.category,
    image = excluded.image,
    stock = excluded.stock,
    active = excluded.active,
    sort_order = excluded.sort_order,
    extra = excluded.extra,
    sku = excluded.sku,
    weight_g = excluded.weight_g,
    height_cm = excluded.height_cm,
    width_cm = excluded.width_cm,
    length_cm = excluded.length_cm,
    deleted_at = null,
    updated_at = now()
  returning * into v_row;
  return to_jsonb(v_row);
end;
$func$;

-- Ativar/desativar na loja (sem apagar).
create or replace function public.admin_set_product_active(p_id text, p_active boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $func$
declare v_row public.products;
begin
  if not public.is_vivarth_admin() then raise exception 'só o dono'; end if;
  update public.products
     set active = coalesce(p_active,true), updated_at = now()
   where id = p_id and deleted_at is null
  returning * into v_row;
  if v_row.id is null then raise exception 'produto não encontrado'; end if;
  return to_jsonb(v_row);
end;
$func$;

-- Remover da loja (soft delete: histórico de pedidos fica íntegro).
create or replace function public.admin_delete_product(p_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $func$
declare v_row public.products;
begin
  if not public.is_vivarth_admin() then raise exception 'só o dono'; end if;
  update public.products
     set deleted_at = now(), active = false, updated_at = now()
   where id = p_id and deleted_at is null
  returning * into v_row;
  if v_row.id is null then raise exception 'produto não encontrado'; end if;
  return to_jsonb(v_row);
end;
$func$;

-- Reordenar o catálogo (o painel manda a lista de ids na ordem nova).
create or replace function public.admin_reorder_products(p_ids text[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $func$
declare i int;
begin
  if not public.is_vivarth_admin() then raise exception 'só o dono'; end if;
  if p_ids is null then raise exception 'lista vazia'; end if;
  for i in 1 .. coalesce(array_length(p_ids,1),0) loop
    update public.products
       set sort_order = i - 1, updated_at = now()
     where id = p_ids[i];
  end loop;
  return jsonb_build_object('ok', true, 'count', coalesce(array_length(p_ids,1),0));
end;
$func$;

revoke all on function public.admin_list_products() from public, anon;
revoke all on function public.admin_upsert_product(jsonb) from public, anon;
revoke all on function public.admin_set_product_active(text, boolean) from public, anon;
revoke all on function public.admin_delete_product(text) from public, anon;
revoke all on function public.admin_reorder_products(text[]) from public, anon;
grant execute on function public.admin_list_products() to authenticated;
grant execute on function public.admin_upsert_product(jsonb) to authenticated;
grant execute on function public.admin_set_product_active(text, boolean) to authenticated;
grant execute on function public.admin_delete_product(text) to authenticated;
grant execute on function public.admin_reorder_products(text[]) to authenticated;

-- Seed: os produtos atuais (inclui Vivarth XPLODE com 2 fotos embutidas no site — principal +
-- pote com sacola Vivarth — e os kits de presente, em breve sem preço) (loja + 10 Viva Art + Body Splash
-- Collection). Rodar de novo não sobrescreve edição do dono.
insert into public.products
  (id,name,description,price,consult_price,pv,category,image,stock,active,sort_order,extra)
values
  ('bs01','Body Splash Vivarth N-01 — Feminino 200 ml','Body Splash feminino, 200 ml.',59.99,29.99,30,'Body Splash',null,null,true,1,'{"icon": "🧴"}'::jsonb),
  ('bs02','Body Splash Árabe — Feminino 200 ml','Body Splash com fragrância árabe importada de Dubai.',59.99,29.99,30,'Body Splash',null,null,true,2,'{"icon": "🧴"}'::jsonb),
  ('golden-bee','Vivarth Golden Bee — Body Splash 200 ml','Radiante como mel ao sol. Golden Bee é uma fragrância delicada e envolvente, inspirada na doçura dourada do mel e na beleza das flores — frescor, feminilidade e alegria em cada borrifada. Abre com notas frutadas luminosas, refrescantes e levemente adocicadas; no coração, flores delicadas se misturam à suavidade do mel dourado; ao fundo, baunilha cremosa e musk branco deixam uma assinatura macia e aconchegante de pele perfumada. Jovem, alegre e delicadamente doce, perfeita para todos os momentos do dia. GOLDEN BEE — GOLDEN HONEY GLOW. VIVARTH — Sua essência, seu brilho. Notas de saída: pera suculenta, mandarina e frutas amarelas. Coração: mel dourado, jasmim e flor de laranjeira. Fundo: baunilha, musk branco e âmbar suave. Body Splash 200 ml.',129.99,65,65,'Body Splash Collection',null,null,true,3,'{"icon": "🐝", "line": "Body Splash Collection", "collection": "body-splash", "autoral": {"descricao": "Radiante como mel ao sol. Golden Bee é uma fragrância delicada e envolvente, inspirada na doçura dourada do mel e na beleza das flores — frescor, feminilidade e alegria em cada borrifada. Abre com notas frutadas luminosas, refrescantes e levemente adocicadas; no coração, flores delicadas se misturam à suavidade do mel dourado; ao fundo, baunilha cremosa e musk branco deixam uma assinatura macia e aconchegante de pele perfumada. Jovem, alegre e delicadamente doce, perfeita para todos os momentos do dia. GOLDEN BEE — GOLDEN HONEY GLOW. VIVARTH — Sua essência, seu brilho.", "notas": {"saida": "pera suculenta, mandarina e frutas amarelas", "coracao": "mel dourado, jasmim e flor de laranjeira", "fundo": "baunilha, musk branco e âmbar suave"}, "familia": "Floral Frutada Gourmand", "reguas": {"intensidade": 50, "frescor": 85, "docura": 85, "amadeirado": 20}, "concentracao": "Body Splash", "volume": "200 ml", "nome": "Vivarth Golden Bee"}}'::jsonb),
  ('ruby-glow','Vivarth Ruby Glow — Body Splash 200 ml','Vibrante como frutas vermelhas ao sol. Ruby Glow é uma fragrância envolvente e irresistivelmente delicada, inspirada na intensidade das frutas vermelhas e na beleza das flores — feminilidade, alegria e sensualidade na medida certa. Abre com a suculência da cereja vermelha, da framboesa e do morango silvestre, uma explosão frutada, fresca e levemente adocicada. No coração, rosa, peônia e flor de cerejeira se encontram em um bouquet romântico e feminino, de suavidade e elegância. Ao fundo, a baunilha cremosa se mistura ao musk branco e ao âmbar suave, em um acabamento macio, aconchegante e delicadamente adocicado sobre a pele. Perfeito para acompanhar a rotina, com frescor e um toque irresistível de frutas vermelhas. RUBY GLOW — RED FRUITY BLOOM. VIVARTH — Sua essência, seu brilho. Notas de saída: cereja vermelha, framboesa e morango silvestre. Coração: rosa, peônia e flor de cerejeira. Fundo: baunilha, musk branco e âmbar suave. Body Splash 200 ml.',129.99,65,65,'Body Splash Collection',null,null,true,4,'{"icon": "🌹", "line": "Body Splash Collection", "collection": "body-splash", "autoral": {"descricao": "Vibrante como frutas vermelhas ao sol. Ruby Glow é uma fragrância envolvente e irresistivelmente delicada, inspirada na intensidade das frutas vermelhas e na beleza das flores — feminilidade, alegria e sensualidade na medida certa. Abre com a suculência da cereja vermelha, da framboesa e do morango silvestre, uma explosão frutada, fresca e levemente adocicada. No coração, rosa, peônia e flor de cerejeira se encontram em um bouquet romântico e feminino, de suavidade e elegância. Ao fundo, a baunilha cremosa se mistura ao musk branco e ao âmbar suave, em um acabamento macio, aconchegante e delicadamente adocicado sobre a pele. Perfeito para acompanhar a rotina, com frescor e um toque irresistível de frutas vermelhas. RUBY GLOW — RED FRUITY BLOOM. VIVARTH — Sua essência, seu brilho.", "notas": {"saida": "cereja vermelha, framboesa e morango silvestre", "coracao": "rosa, peônia e flor de cerejeira", "fundo": "baunilha, musk branco e âmbar suave"}, "familia": "Floral Frutada Gourmand", "reguas": {"intensidade": 65, "frescor": 55, "docura": 85, "amadeirado": 15}, "concentracao": "Body Splash", "volume": "200 ml", "nome": "Vivarth Ruby Glow"}}'::jsonb),
  ('purple-dream','Vivarth Purple Dream — Body Splash 200 ml','Delicado como um sonho lilás. Purple Dream é uma fragrância envolvente e encantadora, que combina a suculência das frutas com a elegância das flores — leveza, feminilidade e um toque de sofisticação. Abre frutado e luminoso, com pera, amora e framboesa negra em um frescor levemente adocicado e irresistível. No coração, a flor de violeta encontra a íris e a frésia em um bouquet sofisticado, macio e feminino. Ao fundo, a baunilha suave se mistura ao musk branco e à madeira de cashmere, em uma assinatura aconchegante, cremosa e delicadamente envolvente sobre a pele. Perfeito para acompanhar a rotina, trazendo leveza e um toque especial a cada momento. PURPLE DREAM — DREAMY FLORAL GLOW. VIVARTH — Sua essência, seu brilho. Notas de saída: pera, amora e framboesa negra. Coração: flor de violeta, íris e frésia. Fundo: baunilha suave, musk branco e madeira de cashmere. Body Splash 200 ml.',129.99,65,65,'Body Splash Collection',null,null,true,5,'{"icon": "💜", "line": "Body Splash Collection", "collection": "body-splash", "autoral": {"descricao": "Delicado como um sonho lilás. Purple Dream é uma fragrância envolvente e encantadora, que combina a suculência das frutas com a elegância das flores — leveza, feminilidade e um toque de sofisticação. Abre frutado e luminoso, com pera, amora e framboesa negra em um frescor levemente adocicado e irresistível. No coração, a flor de violeta encontra a íris e a frésia em um bouquet sofisticado, macio e feminino. Ao fundo, a baunilha suave se mistura ao musk branco e à madeira de cashmere, em uma assinatura aconchegante, cremosa e delicadamente envolvente sobre a pele. Perfeito para acompanhar a rotina, trazendo leveza e um toque especial a cada momento. PURPLE DREAM — DREAMY FLORAL GLOW. VIVARTH — Sua essência, seu brilho.", "notas": {"saida": "pera, amora e framboesa negra", "coracao": "flor de violeta, íris e frésia", "fundo": "baunilha suave, musk branco e madeira de cashmere"}, "familia": "Floral Frutada Musk", "reguas": {"intensidade": 50, "frescor": 65, "docura": 70, "amadeirado": 20}, "concentracao": "Body Splash", "volume": "200 ml", "nome": "Vivarth Purple Dream"}}'::jsonb),
  ('gold00','Vivarth Gold Nº 00 — Masculino 100 ml','Perfume masculino 100 ml, linha numerada Vivarth Gold. Alta fixação, com duração de até 8 horas na pele.',119.99,59.99,60,'Perfumes','img/gold-00.jpg',null,true,6,'{"icon": "🌟", "line": "Vivarth Gold", "goldNum": 0, "goldSex": "M"}'::jsonb),
  ('gold01','Vivarth Gold Nº 01 — Masculino 100 ml','Perfume masculino 100 ml, linha numerada Vivarth Gold. Alta fixação, com duração de até 8 horas na pele.',119.99,59.99,60,'Perfumes','02.jpeg',null,true,7,'{"icon": "🌟", "line": "Vivarth Gold", "goldNum": 1, "goldSex": "M"}'::jsonb),
  ('gold02','Vivarth Gold Nº 02 — Masculino 100 ml','Perfume masculino 100 ml, linha numerada Vivarth Gold. Alta fixação, com duração de até 8 horas na pele.',119.99,59.99,60,'Perfumes','03.jpeg',null,true,8,'{"icon": "🌟", "line": "Vivarth Gold", "goldNum": 2, "goldSex": "M"}'::jsonb),
  ('gold03','Vivarth Gold Nº 03 — Masculino 100 ml','Perfume masculino 100 ml, linha numerada Vivarth Gold. Alta fixação, com duração de até 8 horas na pele.',119.99,59.99,60,'Perfumes',null,null,true,9,'{"icon": "🌟", "line": "Vivarth Gold", "goldNum": 3, "goldSex": "M"}'::jsonb),
  ('gold04','Vivarth Gold Nº 04 — Masculino 100 ml','Perfume masculino 100 ml, linha numerada Vivarth Gold. Alta fixação, com duração de até 8 horas na pele.',119.99,59.99,60,'Perfumes',null,null,true,10,'{"icon": "🌟", "line": "Vivarth Gold", "goldNum": 4, "goldSex": "M"}'::jsonb),
  ('gold05','Vivarth Gold Nº 05 — Masculino 100 ml','Perfume masculino 100 ml, linha numerada Vivarth Gold. Alta fixação, com duração de até 8 horas na pele.',119.99,59.99,60,'Perfumes',null,null,true,11,'{"icon": "🌟", "line": "Vivarth Gold", "goldNum": 5, "goldSex": "M"}'::jsonb),
  ('arteviver','فن العيش','Perfume de nicho. Frasco inspirado no Museu do Futuro de Dubai. Lançamento em breve — preço e data a definir.',null,null,null,'Perfumes de Nicho','img/arte-de-viver.jpg',null,true,12,'{"icon": "✨", "line": "Perfume de Nicho", "comingSoon": true}'::jsonb),
  ('excl01','Perfume Exclusivo Vivarth — Embalagem Exclusiva','Perfume exclusivo com embalagem exclusiva. Faixa de preço prevista: R$ 800,00 a R$ 900,00 — preço final a definir. Em breve.',null,null,null,'Perfumes Exclusivos',null,null,true,13,'{"icon": "💎", "line": "Perfumes Exclusivos"}'::jsonb),
  ('prem01','Perfume Premium Vivarth — Autoral 100 ml','Perfume premium autoral 100 ml.',null,null,null,'Perfumes Premium',null,null,true,14,'{"icon": "💎"}'::jsonb),
  ('prem02','Perfume Premium Vivarth — Árabe 100 ml','Perfume premium com fragrância árabe, 100 ml.',null,null,null,'Perfumes Premium',null,null,true,15,'{"icon": "💎"}'::jsonb),
  ('xplode','Vivarth XPLODE — Creatina em pó 300 g, 25 porções','A força começa de dentro. A performance não tem limites. Vivarth XPLODE é a creatina da linha Performance, criada para acompanhar atletas e praticantes de atividades físicas que buscam intensidade, disciplina e evolução nos treinos. Suplemento alimentar em pó, peso líquido 300 g, 25 porções. Exploda seu potencial. Em breve — aguardando lançamento. Suplementos alimentares não são medicamentos. Siga sempre as orientações do rótulo.',null,null,null,'Suplementação / Nutrição',null,null,true,15,'{"icon": "💥", "line": "Suplementação"}'::jsonb),
  ('thermo','Thermo Pro+ — Suplemento em cápsulas, 30 cápsulas','Extrato de laranja moro, psyllium e cafeína. 30 cápsulas.',null,null,null,'Suplementação / Nutrição','img/thermo-pro-1.jpg',null,true,16,'{"icon": "💊"}'::jsonb),
  ('creatina','Creatine Gummies — Creatina em gomas, 60 gomas, frutas vermelhas, 5 g por porção','Creatina monohidratada em gomas, frutas vermelhas. 60 gomas.',null,null,null,'Suplementação / Nutrição','img/creatine-gummies-1.jpg',null,true,17,'{"icon": "🍬"}'::jsonb),
  ('whey01','Whey Protein Vivarth — em pó','Whey protein em pó. Em breve — sabor, tamanho e preço a definir.',null,null,null,'Suplementação / Nutrição',null,null,true,18,'{"icon": "🥛"}'::jsonb),
  ('creatpo01','Creatina Vivarth — em pó','Creatina em pó. Em breve — tamanho e preço a definir.',null,null,null,'Suplementação / Nutrição',null,null,true,19,'{"icon": "🥄"}'::jsonb),
  ('bumby','Bumby — Creme Corporal Firmador 250 g, tecnologia Thermo','Creme corporal firmador 250 g, tecnologia Thermo. Cafeína, centella asiática, niacinamida e pantenol.',null,null,null,'Suplementação / Nutrição','img/bumby-1.jpg',null,true,20,'{"icon": "🧴"}'::jsonb),
  ('shampoo01','Shampoo Vivarth','Shampoo Vivarth. Em breve — tamanho e preço a definir.',null,null,null,'Cuidados Pessoais / Capilar',null,null,true,21,'{"icon": "🧴"}'::jsonb),
  ('cond01','Condicionador Vivarth','Condicionador Vivarth. Em breve — tamanho e preço a definir.',null,null,null,'Cuidados Pessoais / Capilar',null,null,true,22,'{"icon": "🧴"}'::jsonb),
  ('dental01','Creme Dental Vivarth','Creme dental Vivarth. Em breve — tamanho e preço a definir.',null,null,null,'Cuidados Pessoais / Capilar',null,null,true,23,'{"icon": "🪥"}'::jsonb),
  ('batom01','Batom Vivarth','Batom Vivarth. Em breve — cores e preço a definir.',null,null,null,'Maquiagem',null,null,true,24,'{"icon": "💄"}'::jsonb),
  ('store-camisa','Camisa Vivarth','Camisa Vivarth. Em breve — modelo, tamanho e preço a definir.',null,null,null,'Vivarth Store',null,null,true,25,'{"icon": "👕"}'::jsonb),
  ('store-bone','Boné Vivarth','Boné Vivarth. Em breve — modelo e preço a definir.',null,null,null,'Vivarth Store',null,null,true,26,'{"icon": "🧢"}'::jsonb),
  ('store-adesivo','Adesivo Vivarth','Adesivo Vivarth. Em breve — modelo e preço a definir.',null,null,null,'Vivarth Store',null,null,true,27,'{"icon": "🏷️"}'::jsonb),
  ('store-copo','Copo Vivarth','Copo Vivarth. Em breve — modelo e preço a definir.',null,null,null,'Vivarth Store',null,null,true,28,'{"icon": "🥤"}'::jsonb),
  ('store-chaveiro','Chaveiro Vivarth','Chaveiro Vivarth. Em breve — modelo e preço a definir.',null,null,null,'Vivarth Store',null,null,true,29,'{"icon": "🔑"}'::jsonb),
  ('kitb','Kit Básico Vivarth — 299 PV','3× Vivarth Gold + 1× Body Splash — R$ 419,96 em produtos.',299.99,299.99,299,'Kits',null,null,true,30,'{"icon": "🎁"}'::jsonb),
  ('kiti','Kit Intermediário Vivarth — 799 PV','8× Vivarth Gold + 3× Body Splash — R$ 1.139,89 em produtos.',799.99,799.99,799,'Kits',null,null,true,31,'{"icon": "🎁"}'::jsonb),
  ('kitp','Kit Premium Vivarth — 1.099 PV','15× Vivarth Gold + 6× Body Splash — R$ 2.159,79 em produtos.',1099.99,1099.99,1099,'Kits',null,null,true,32,'{"icon": "🎁"}'::jsonb),
  ('bourbon-n1','Viva Art Bourbon Nº 1 — 50 ml','Parfum intenso e marcante. O bourbon envelhecido em carvalho encontra a baunilha bourbon de Madagascar — uma das matérias-primas mais raras da perfumaria — em uma composição quente, elegante e autoral. Notas de saída: bergamota da Calábria, pimenta-preta e cardamomo. Coração: bourbon envelhecido em barril de carvalho, tabaco e couro. Fundo: baunilha bourbon de Madagascar, fava tonka e âmbar. Parfum 50 ml.',189.9,94.95,95,'Viva Art',null,null,true,33,'{"icon": "✨", "line": "Viva Art", "fixacao": "12h", "autoral": {"descricao": "Parfum intenso e marcante. O bourbon envelhecido em carvalho encontra a baunilha bourbon de Madagascar — uma das matérias-primas mais raras da perfumaria — em uma composição quente, elegante e autoral.", "notas": {"saida": "bergamota da Calábria, pimenta-preta e cardamomo", "coracao": "bourbon envelhecido em barril de carvalho, tabaco e couro", "fundo": "baunilha bourbon de Madagascar, fava tonka e âmbar"}, "familia": "Amadeirada especiada", "reguas": {"intensidade": 85, "frescor": 20, "docura": 55, "amadeirado": 90}, "concentracao": "Parfum", "volume": "50 ml", "nome": "Viva Art Bourbon Nº 1", "genero": "masculino"}}'::jsonb),
  ('candy-noir-n2','Viva Art Candy Noir Nº 2 — 50 ml','Uma doçura rara, um encanto impossível de esquecer. Candy Noir Nº 2 é um gourmand sofisticado e misterioso, que abre com a intensidade da cereja negra em contraste com a amêndoa amarga e o toque luminoso da davana. No coração, o chocolate amargo encontra o praliné e as frutas vermelhas em uma cremosidade elegante e envolvente. O fundo de baunilha, fava tonka, benjoim e musk assina a fragrância com um rastro quente, aveludado e sensual. Para quem busca algo além do convencional: doçura com personalidade, em estado puro. Família olfativa: Oriental Gourmand. VIVA ART — uma assinatura que não se esquece. Notas de saída: cereja negra, amêndoa amarga e davana. Coração: chocolate amargo, praliné e frutas vermelhas. Fundo: baunilha, fava tonka, benjoim e musk. Parfum Sweet Blend 50 ml.',189.9,94.95,95,'Viva Art',null,null,true,34,'{"icon": "✨", "line": "Viva Art", "fixacao": "12h", "autoral": {"descricao": "Uma doçura rara, um encanto impossível de esquecer. Candy Noir Nº 2 é um gourmand sofisticado e misterioso, que abre com a intensidade da cereja negra em contraste com a amêndoa amarga e o toque luminoso da davana. No coração, o chocolate amargo encontra o praliné e as frutas vermelhas em uma cremosidade elegante e envolvente. O fundo de baunilha, fava tonka, benjoim e musk assina a fragrância com um rastro quente, aveludado e sensual. Para quem busca algo além do convencional: doçura com personalidade, em estado puro. Família olfativa: Oriental Gourmand. VIVA ART — uma assinatura que não se esquece.", "notas": {"saida": "cereja negra, amêndoa amarga e davana", "coracao": "chocolate amargo, praliné e frutas vermelhas", "fundo": "baunilha, fava tonka, benjoim e musk"}, "familia": "Oriental Gourmand", "reguas": {"intensidade": 70, "frescor": 15, "docura": 95, "amadeirado": 25}, "concentracao": "Parfum Sweet Blend", "volume": "50 ml", "nome": "Viva Art Candy Noir Nº 2", "genero": "feminino"}}'::jsonb),
  ('deep-freeze-n3','Viva Art Deep Freeze Nº 3 — 50 ml','Uma explosão de frescor, uma presença impossível de ignorar. Deep Freeze Nº 3 traduz a sensação de um mergulho em águas glaciais: abre com o frescor cortante da hortelã-pimenta e da menta selvagem, iluminado pelo limão siciliano e pelo eucalipto. No coração, zimbro, alecrim e sálvia esclareia desenham um aromático sofisticado, verde e levemente resinoso, atravessado por um acorde de ar gelado. O fundo de vetiver haitiano, cedro da Virgínia, musk branco e âmbar mineral revela uma base amadeirada, elegante e persistente. Família olfativa: Aromática amadeirada. DEEP FREEZE — COLD IS A STATEMENT. O frio também pode deixar sua marca. Notas de saída: hortelã-pimenta, menta selvagem, limão siciliano e eucalipto. Coração: zimbro, alecrim, sálvia esclareia e acorde de ar gelado. Fundo: vetiver haitiano, cedro da Virgínia, musk branco e âmbar mineral. Parfum Ice Accord 50 ml.',189.9,94.95,95,'Viva Art',null,null,true,35,'{"icon": "✨", "line": "Viva Art", "fixacao": "12h", "autoral": {"descricao": "Uma explosão de frescor, uma presença impossível de ignorar. Deep Freeze Nº 3 traduz a sensação de um mergulho em águas glaciais: abre com o frescor cortante da hortelã-pimenta e da menta selvagem, iluminado pelo limão siciliano e pelo eucalipto. No coração, zimbro, alecrim e sálvia esclareia desenham um aromático sofisticado, verde e levemente resinoso, atravessado por um acorde de ar gelado. O fundo de vetiver haitiano, cedro da Virgínia, musk branco e âmbar mineral revela uma base amadeirada, elegante e persistente. Família olfativa: Aromática amadeirada. DEEP FREEZE — COLD IS A STATEMENT. O frio também pode deixar sua marca.", "notas": {"saida": "hortelã-pimenta, menta selvagem, limão siciliano e eucalipto", "coracao": "zimbro, alecrim, sálvia esclareia e acorde de ar gelado", "fundo": "vetiver haitiano, cedro da Virgínia, musk branco e âmbar mineral"}, "familia": "Aromática amadeirada", "reguas": {"intensidade": 85, "frescor": 98, "docura": 15, "amadeirado": 55}, "concentracao": "Parfum Ice Accord", "volume": "50 ml", "nome": "Viva Art Deep Freeze Nº 3", "genero": "masculino"}}'::jsonb),
  ('honey-noir-n4','Viva Art Honey Noir Nº 4 — 50 ml','A riqueza dourada do mel, destilada em fragrância. Honey Noir Nº 4 é um gourmand intenso e sofisticado, que abre com o mel dourado em contraste com o açafrão, a pera dourada e a davana — uma entrada adocicada, frutada e levemente licorosa. No coração, o mel absoluto assume o protagonismo, envolto pelo osmanthus aveludado, pelo jasmim sambac e pela flor de laranjeira. O fundo de baunilha de Madagascar, benjoim do Sião, fava tonka e sândalo forma uma base cremosa, quente e ambarada, de profundidade e personalidade. Doçura transformada em sofisticação: um rastro dourado, elegante e memorável. Família olfativa: Oriental Gourmand. HONEY NOIR — GOLDEN SEDUCTION. Uma essência dourada. Uma presença inesquecível. Notas de saída: mel dourado, açafrão, pera dourada e davana. Coração: mel absoluto, osmanthus, jasmim sambac e flor de laranjeira. Fundo: baunilha de Madagascar, benjoim do Sião, fava tonka e sândalo. Parfum Golden Seduction 50 ml.',189.9,94.95,95,'Viva Art',null,null,true,36,'{"icon": "✨", "line": "Viva Art", "fixacao": "12h", "autoral": {"descricao": "A riqueza dourada do mel, destilada em fragrância. Honey Noir Nº 4 é um gourmand intenso e sofisticado, que abre com o mel dourado em contraste com o açafrão, a pera dourada e a davana — uma entrada adocicada, frutada e levemente licorosa. No coração, o mel absoluto assume o protagonismo, envolto pelo osmanthus aveludado, pelo jasmim sambac e pela flor de laranjeira. O fundo de baunilha de Madagascar, benjoim do Sião, fava tonka e sândalo forma uma base cremosa, quente e ambarada, de profundidade e personalidade. Doçura transformada em sofisticação: um rastro dourado, elegante e memorável. Família olfativa: Oriental Gourmand. HONEY NOIR — GOLDEN SEDUCTION. Uma essência dourada. Uma presença inesquecível.", "notas": {"saida": "mel dourado, açafrão, pera dourada e davana", "coracao": "mel absoluto, osmanthus, jasmim sambac e flor de laranjeira", "fundo": "baunilha de Madagascar, benjoim do Sião, fava tonka e sândalo"}, "familia": "Oriental Gourmand", "reguas": {"intensidade": 85, "frescor": 15, "docura": 90, "amadeirado": 50}, "concentracao": "Parfum Golden Seduction", "volume": "50 ml", "nome": "Viva Art Honey Noir Nº 4", "genero": "feminino"}}'::jsonb),
  ('red-inferno-n5','Viva Art Red Inferno Nº 5 — 50 ml','Personalidade poderosa, presença que não passa despercebida. Red Inferno Nº 5 é uma composição intensa e provocante de especiarias ardentes, nuances defumadas e madeiras profundas. Abre em explosão: pimenta vermelha, cardamomo negro e mandarina sanguínea em um acorde vibrante, quente e especiado. No coração, revela sua faceta mais ousada — folha de tomate verde e metálica, chá preto defumado, açafrão e gerânio escuro, em profundidade e mistério. O fundo de guaiaco, patchouli envelhecido, cipriol, ládano e couro escuro assina uma base resinosa e amadeirada, quente e envolvente. Força, atitude e impacto em estado puro. Família olfativa: Oriental Amadeirada Especiada. RED INFERNO — EMBER FORCE. Uma presença que incendeia. Uma assinatura que permanece. Notas de saída: pimenta vermelha CO₂, cardamomo negro, mandarina sanguínea e acorde de especiarias incandescentes. Coração: acorde de folha de tomate, chá preto defumado, açafrão, gerânio escuro e acorde mineral metálico. Fundo: madeira de guaiaco, patchouli envelhecido, nagarmotha (cipriol), ládano, âmbar amadeirado e acorde de couro escuro. Parfum Ember Force 50 ml.',189.9,94.95,95,'Viva Art',null,null,true,37,'{"icon": "✨", "line": "Viva Art", "fixacao": "12h", "autoral": {"descricao": "Personalidade poderosa, presença que não passa despercebida. Red Inferno Nº 5 é uma composição intensa e provocante de especiarias ardentes, nuances defumadas e madeiras profundas. Abre em explosão: pimenta vermelha, cardamomo negro e mandarina sanguínea em um acorde vibrante, quente e especiado. No coração, revela sua faceta mais ousada — folha de tomate verde e metálica, chá preto defumado, açafrão e gerânio escuro, em profundidade e mistério. O fundo de guaiaco, patchouli envelhecido, cipriol, ládano e couro escuro assina uma base resinosa e amadeirada, quente e envolvente. Força, atitude e impacto em estado puro. Família olfativa: Oriental Amadeirada Especiada. RED INFERNO — EMBER FORCE. Uma presença que incendeia. Uma assinatura que permanece.", "notas": {"saida": "pimenta vermelha CO₂, cardamomo negro, mandarina sanguínea e acorde de especiarias incandescentes", "coracao": "acorde de folha de tomate, chá preto defumado, açafrão, gerânio escuro e acorde mineral metálico", "fundo": "madeira de guaiaco, patchouli envelhecido, nagarmotha (cipriol), ládano, âmbar amadeirado e acorde de couro escuro"}, "familia": "Oriental Amadeirada Especiada", "reguas": {"intensidade": 98, "frescor": 20, "docura": 20, "amadeirado": 90}, "concentracao": "Parfum Ember Force", "volume": "50 ml", "nome": "Viva Art Red Inferno Nº 5", "genero": "masculino"}}'::jsonb),
  ('blush-n6','Viva Art Blush Nº 6 — 50 ml','Leveza que se sente na pele. Blush Nº 6 é uma fragrância delicada, fresca e envolvente, criada para acompanhar todos os momentos com elegância natural. Abre com a suculência da pera fresca e do pêssego branco, iluminados pela mandarina suave — um frescor frutado limpo e luminoso. No coração, frésia, magnólia e peônia formam um bouquet floral sofisticado, acalmado pela suavidade reconfortante do chá branco. Ao fundo, musk branco, madeira de cashmere e almíscar de ambreta deixam uma assinatura macia, limpa e aconchegante sobre a pele. Delicadeza na medida certa: perfeito para depois do banho, para o trabalho e para os momentos especiais do dia a dia. BLUSH Nº 6 — SOFT FRUITY BLOOM. Notas de saída: pera fresca, pêssego branco e mandarina suave. Coração: frésia, magnólia, peônia e chá branco. Fundo: musk branco, madeira de cashmere e almíscar de ambreta. Parfum Soft Floral Fruity 50 ml.',189.9,94.95,95,'Viva Art',null,null,true,38,'{"icon": "✨", "line": "Viva Art", "fixacao": "12h", "autoral": {"descricao": "Leveza que se sente na pele. Blush Nº 6 é uma fragrância delicada, fresca e envolvente, criada para acompanhar todos os momentos com elegância natural. Abre com a suculência da pera fresca e do pêssego branco, iluminados pela mandarina suave — um frescor frutado limpo e luminoso. No coração, frésia, magnólia e peônia formam um bouquet floral sofisticado, acalmado pela suavidade reconfortante do chá branco. Ao fundo, musk branco, madeira de cashmere e almíscar de ambreta deixam uma assinatura macia, limpa e aconchegante sobre a pele. Delicadeza na medida certa: perfeito para depois do banho, para o trabalho e para os momentos especiais do dia a dia. BLUSH Nº 6 — SOFT FRUITY BLOOM.", "notas": {"saida": "pera fresca, pêssego branco e mandarina suave", "coracao": "frésia, magnólia, peônia e chá branco", "fundo": "musk branco, madeira de cashmere e almíscar de ambreta"}, "familia": "Floral Frutada", "reguas": {"intensidade": 40, "frescor": 80, "docura": 50, "amadeirado": 20}, "concentracao": "Parfum Soft Floral Fruity", "volume": "50 ml", "nome": "Viva Art Blush Nº 6", "genero": "feminino"}}'::jsonb),
  ('cardamom-wood-n7','Viva Art Cardamom Wood Nº 7 — 50 ml','Especiarias nobres sobre madeiras profundas. Cardamom Wood Nº 7 é uma fragrância sofisticada e envolvente, que combina o frescor aromático das especiarias com a intensidade das madeiras nobres. Abre com o caráter marcante do cardamomo da Guatemala, a luminosidade da bergamota, o frescor do gengibre e o toque vibrante da pimenta Sichuan e do elemi. No coração, noz-moscada, canela e cravo encontram a suavidade aromática da lavanda e da folha de violeta, enquanto um acorde licoroso de whisky acrescenta profundidade, personalidade e refinamento. Ao fundo, sândalo cremoso, cedro e cashmeran se unem a patchouli, vetiver, musk e âmbar em uma base quente, amadeirada e elegante. Moderna, marcante e de assinatura quente e sofisticada. CARDAMOM WOOD Nº 7 — WARM SPICE SIGNATURE. Notas de saída: cardamomo da Guatemala, bergamota, pimenta Sichuan, gengibre e elemi. Coração: noz-moscada, canela, cravo, lavanda, folha de violeta e acorde licoroso de whisky. Fundo: sândalo, cedro, cashmeran, patchouli, vetiver, musk e âmbar. Parfum Spicy Woody 50 ml.',189.9,94.95,95,'Viva Art',null,null,true,39,'{"icon": "✨", "line": "Viva Art", "fixacao": "12h", "autoral": {"descricao": "Especiarias nobres sobre madeiras profundas. Cardamom Wood Nº 7 é uma fragrância sofisticada e envolvente, que combina o frescor aromático das especiarias com a intensidade das madeiras nobres. Abre com o caráter marcante do cardamomo da Guatemala, a luminosidade da bergamota, o frescor do gengibre e o toque vibrante da pimenta Sichuan e do elemi. No coração, noz-moscada, canela e cravo encontram a suavidade aromática da lavanda e da folha de violeta, enquanto um acorde licoroso de whisky acrescenta profundidade, personalidade e refinamento. Ao fundo, sândalo cremoso, cedro e cashmeran se unem a patchouli, vetiver, musk e âmbar em uma base quente, amadeirada e elegante. Moderna, marcante e de assinatura quente e sofisticada. CARDAMOM WOOD Nº 7 — WARM SPICE SIGNATURE.", "notas": {"saida": "cardamomo da Guatemala, bergamota, pimenta Sichuan, gengibre e elemi", "coracao": "noz-moscada, canela, cravo, lavanda, folha de violeta e acorde licoroso de whisky", "fundo": "sândalo, cedro, cashmeran, patchouli, vetiver, musk e âmbar"}, "familia": "Amadeirada Especiada", "reguas": {"intensidade": 85, "frescor": 50, "docura": 35, "amadeirado": 95}, "concentracao": "Parfum Spicy Woody", "volume": "50 ml", "nome": "Viva Art Cardamom Wood Nº 7", "genero": "masculino"}}'::jsonb),
  ('madeleine-n8','Viva Art Madeleine Nº 8 — 50 ml','A delicadeza da confeitaria francesa encontra a elegância da perfumaria parisiense. Madeleine Nº 8 é uma fragrância intensa, sofisticada e irresistivelmente envolvente, que abre com a suculência da framboesa iluminada pela bergamota e pelo toque levemente picante da pimenta-rosa — uma introdução frutada, vibrante e delicadamente provocante. No coração, a tuberosa revela sua faceta floral cremosa e envolvente, acompanhada por um acorde licoroso de rum e pela delicadeza da flor de laranjeira. Ao fundo, a baunilha e o praliné revelam uma doçura cremosa e sofisticada, envolvida pelo conforto do musk branco e pela elegância amadeirada do sândalo, deixando um rastro quente, macio e marcante sobre a pele. Uma verdadeira experiência gourmand, com personalidade e presença. MADELEINE Nº 8 — PARISIAN SWEET ELEGANCE. Notas de saída: framboesa, pimenta-rosa e bergamota. Coração: tuberosa, acorde de rum e flor de laranjeira. Fundo: baunilha, praliné, musk branco e sândalo. Parfum Floral Oriental Gourmand 50 ml.',189.9,94.95,95,'Viva Art',null,null,true,40,'{"icon": "✨", "line": "Viva Art", "fixacao": "12h", "autoral": {"descricao": "A delicadeza da confeitaria francesa encontra a elegância da perfumaria parisiense. Madeleine Nº 8 é uma fragrância intensa, sofisticada e irresistivelmente envolvente, que abre com a suculência da framboesa iluminada pela bergamota e pelo toque levemente picante da pimenta-rosa — uma introdução frutada, vibrante e delicadamente provocante. No coração, a tuberosa revela sua faceta floral cremosa e envolvente, acompanhada por um acorde licoroso de rum e pela delicadeza da flor de laranjeira. Ao fundo, a baunilha e o praliné revelam uma doçura cremosa e sofisticada, envolvida pelo conforto do musk branco e pela elegância amadeirada do sândalo, deixando um rastro quente, macio e marcante sobre a pele. Uma verdadeira experiência gourmand, com personalidade e presença. MADELEINE Nº 8 — PARISIAN SWEET ELEGANCE.", "notas": {"saida": "framboesa, pimenta-rosa e bergamota", "coracao": "tuberosa, acorde de rum e flor de laranjeira", "fundo": "baunilha, praliné, musk branco e sândalo"}, "familia": "Floral Oriental Gourmand", "reguas": {"intensidade": 85, "frescor": 35, "docura": 95, "amadeirado": 35}, "concentracao": "Parfum Floral Oriental Gourmand", "volume": "50 ml", "nome": "Viva Art Madeleine Nº 8", "genero": "feminino"}}'::jsonb),
  ('saffron-amber-n9','Viva Art Saffron Amber Nº 9 — 50 ml','A riqueza do açafrão, a especiaria mais preciosa da perfumaria, em estado puro. Saffron Amber Nº 9 é uma fragrância intensa, sofisticada e envolvente, construída em torno do açafrão e da combinação de especiarias quentes com madeiras nobres. Abre com o frescor aromático do cardamomo e da mandarina, acompanhados por um toque licoroso de rum — uma introdução elegante e levemente vibrante. No coração, o açafrão assume o protagonismo, revelando sua faceta quente, exótica e levemente metálica, combinado à intensidade da pimenta-preta, da noz-moscada, do cravo e da canela, e à presença aromática do alecrim e da artemísia. Ao fundo, o âmbar proporciona profundidade e calor, enquanto patchouli, vetiver, sândalo e madeira guaiac formam uma base amadeirada e sofisticada. O musgo e o acorde de couro completam a composição, deixando uma assinatura marcante, elegante e envolvente. SAFFRON AMBER Nº 9 — GOLDEN SPICE SIGNATURE. Notas de saída: cardamomo, mandarina e rum. Coração: açafrão, pimenta-preta, noz-moscada, cravo, canela, alecrim e artemísia. Fundo: âmbar, patchouli, vetiver, madeira guaiac, sândalo, musgo e acorde de couro. Parfum Oriental Spicy 50 ml.',189.9,94.95,95,'Viva Art',null,null,true,41,'{"icon": "✨", "line": "Viva Art", "fixacao": "12h", "autoral": {"descricao": "A riqueza do açafrão, a especiaria mais preciosa da perfumaria, em estado puro. Saffron Amber Nº 9 é uma fragrância intensa, sofisticada e envolvente, construída em torno do açafrão e da combinação de especiarias quentes com madeiras nobres. Abre com o frescor aromático do cardamomo e da mandarina, acompanhados por um toque licoroso de rum — uma introdução elegante e levemente vibrante. No coração, o açafrão assume o protagonismo, revelando sua faceta quente, exótica e levemente metálica, combinado à intensidade da pimenta-preta, da noz-moscada, do cravo e da canela, e à presença aromática do alecrim e da artemísia. Ao fundo, o âmbar proporciona profundidade e calor, enquanto patchouli, vetiver, sândalo e madeira guaiac formam uma base amadeirada e sofisticada. O musgo e o acorde de couro completam a composição, deixando uma assinatura marcante, elegante e envolvente. SAFFRON AMBER Nº 9 — GOLDEN SPICE SIGNATURE.", "notas": {"saida": "cardamomo, mandarina e rum", "coracao": "açafrão, pimenta-preta, noz-moscada, cravo, canela, alecrim e artemísia", "fundo": "âmbar, patchouli, vetiver, madeira guaiac, sândalo, musgo e acorde de couro"}, "familia": "Oriental Especiada", "reguas": {"intensidade": 95, "frescor": 35, "docura": 25, "amadeirado": 85}, "concentracao": "Parfum Oriental Spicy", "volume": "50 ml", "nome": "Viva Art Saffron Amber Nº 9", "genero": "masculino"}}'::jsonb),
  ('libre-eclat-n10','Viva Art Libre Éclat Nº 10 — 50 ml','Luminoso como um raio de sol sobre a pele. Libre Éclat Nº 10 é uma fragrância sofisticada e marcante, criada para quem expressa sua personalidade com liberdade, elegância e confiança. Abre vibrante, com mandarina, bergamota e groselha-negra emolduradas pela lavanda francesa — um frescor elegante e envolvente. No coração, a flor de laranjeira e o jasmim sambac encontram a lavanda em um bouquet floral luminoso e irresistível. Ao fundo, a baunilha cremosa se mistura à fava tonka, ao musk branco e ao cedro, deixando uma assinatura quente, confortável e sensual. Frescor, flores e doçura sofisticada em equilíbrio — versátil e cheio de personalidade. LIBRE ÉCLAT Nº 10 — GOLDEN FREEDOM. Notas de saída: mandarina, bergamota, groselha-negra e lavanda francesa. Coração: flor de laranjeira, jasmim sambac e lavanda. Fundo: baunilha, fava tonka, musk branco e cedro. Parfum Floral Amber 50 ml.',189.9,94.95,95,'Viva Art',null,null,true,42,'{"icon": "✨", "line": "Viva Art", "fixacao": "12h", "autoral": {"descricao": "Luminoso como um raio de sol sobre a pele. Libre Éclat Nº 10 é uma fragrância sofisticada e marcante, criada para quem expressa sua personalidade com liberdade, elegância e confiança. Abre vibrante, com mandarina, bergamota e groselha-negra emolduradas pela lavanda francesa — um frescor elegante e envolvente. No coração, a flor de laranjeira e o jasmim sambac encontram a lavanda em um bouquet floral luminoso e irresistível. Ao fundo, a baunilha cremosa se mistura à fava tonka, ao musk branco e ao cedro, deixando uma assinatura quente, confortável e sensual. Frescor, flores e doçura sofisticada em equilíbrio — versátil e cheio de personalidade. LIBRE ÉCLAT Nº 10 — GOLDEN FREEDOM.", "notas": {"saida": "mandarina, bergamota, groselha-negra e lavanda francesa", "coracao": "flor de laranjeira, jasmim sambac e lavanda", "fundo": "baunilha, fava tonka, musk branco e cedro"}, "familia": "Floral Âmbar", "reguas": {"intensidade": 75, "frescor": 65, "docura": 55, "amadeirado": 35}, "concentracao": "Parfum Floral Amber", "volume": "50 ml", "nome": "Viva Art Libre Éclat Nº 10", "genero": "feminino"}}'::jsonb),
  ('kit-presente-deep-freeze-candy-noir','Kit Presente Deep Freeze + Candy Noir','O contraste perfeito para presentear: o frescor gelado e marcante do Deep Freeze Nº 3 encontra a doçura envolvente do Candy Noir Nº 2. Dois parfums Viva Art de 50 ml acompanhados da sacola de presente Vivarth, prontos para entregar com elegância. Em breve.',null,null,null,'Kits',null,null,true,43,'{"icon": "🎁", "line": "Kits e Presentes"}'::jsonb),
  ('kit-presente-golden-bee-cardamom-wood','Kit Presente Golden Bee + Cardamom Wood','Brilho dourado e presença marcante: o Golden Bee Body Splash Collection de 200 ml, com seu toque luminoso de mel, ao lado das especiarias amadeiradas do Cardamom Wood Nº 7, parfum Viva Art de 50 ml. Acompanha a sacola de presente Vivarth, pronta para encantar. Em breve.',null,null,null,'Kits',null,null,true,44,'{"icon": "🎁", "line": "Kits e Presentes"}'::jsonb)
on conflict (id) do nothing;

notify pgrst, 'reload schema';
