# Vivarth — site estático (GitHub Pages)

Site da Vivarth em HTML/CSS/JS puro, sem serviços pagos. É a versão estática do
protótipo Vivarth, com a estrutura de loja parecida com a da Hinode — sem copiar
marca, textos ou imagens da Hinode. Marca, textos e imagens são da Vivarth.

**Site no ar:** https://vivarthoficial.github.io/
**Domínio futuro:** vivarth.com.br (ainda a comprar e apontar para este site)

## O que tem neste site

- Página inicial 100% loja: faixa bege com SEJA UM CONSULTOR, cabeçalho branco
  com busca "O que você procura hoje?", navegação dourada, carrossel, faixa de
  benefícios (frete grátis a partir de R$ 149,99), prateleiras Para Você,
  Nossas Linhas, Vivarth Gold da Vez, Descontos Especiais e Últimos Vistos.
- Produtos com preços reais: Body Splash R$ 59,99 / R$ 29,99 consultor, 30 PV;
  Vivarth Gold Nº 00–99 R$ 119,99 / R$ 59,99 consultor, 60 PV. Thermo Pro+,
  Creatine Gummies e Bumby estão com preço a atualizar.
- Abas: Perfumes, Body Splash, Cuidados com a Pele, Saúde, Cuidados com o
  Cabelo, Perfumes Premium, Kits e Presentes, Linhas e Outlet.
- Seja um Consultor: "O que você faria com R$ 1.000 a mais em uma semana?",
  2 vendas/dia (compra R$ 59,99, vende R$ 119,99, lucra R$ 60,00), formulário
  curto (CPF, nome, data de nascimento, celular, e-mail), 3 passos, kits
  Básico 150 PV / Intermediário 300 PV / Premium 600 PV, escada Iniciante 0,
  Revendedor 300, Líder 600, Líder Bronze 1.200, Líder Prata 2.500,
  Líder Ouro 5.000, Esmeralda 10.000, Rubi 20.000, Safira 40.000,
  Embaixador Vivarth 80.000 PV (PP+PG), fechamento dia 30, pagamento dias
  5–15, FAQ. Prêmios no topo (cruzeiro, viagem internacional, carro) estão
  marcados como "a confirmar", sem nome de carro nem destino.
- Seja um Divulgador: nome, telefone, endereço, Facebook, Instagram, TikTok
  e Kwai.
- Trabalhe Conosco: só um link pequeno e discreto no rodapé, com formulário
  de nome completo, data de nascimento, telefone, e-mail e currículo.
- Feito no Brasil, com fragrâncias importadas, em sua maioria de Dubai
  (perfumes árabes).

## O que é estático e o que NÃO é real aqui

- **Não há pagamento real.** O checkout é simulado (Pix ou cartão) e nenhum
  valor é cobrado. Para vender de verdade, ligue um gateway (Mercado Pago,
  PagBank, Stripe ou Asaas) e troque a função `checkout()` em `index.html`.
- **Não há login de consultor, pontos nem comissões calculadas no servidor.**
  A escada e os bônus estão descritos na página; o cálculo real de comissões
  precisa de um backend com regras de negócio e de um programador.
- **Sem o Supabase configurado, cadastros e pedidos são salvos só no
  navegador** (localStorage, tabelas `vivarth_consultants`,
  `vivarth_promoters`, `vivarth_job_applications`, `vivarth_orders`).
  Isso é demonstração, não um banco de dados compartilhado.

## Backend gratuito — Supabase (como ligar)

O código já está pronto para o Supabase. Para ligar, de graça no início:

1. Crie uma conta em https://supabase.com e um projeto novo (plano Free).
2. No painel do projeto, vá em **SQL Editor** e rode o arquivo `supabase.sql`
   deste repositório. Ele cria as tabelas `consultants`, `promoters`,
   `job_applications` e `orders`.
3. Em **Project Settings → API**, copie a **Project URL** e a chave
   **anon public**.
4. Em `index.html`, preencha `SUPABASE_URL` e `SUPABASE_ANON_KEY` no topo do
   `<script>` e faça o push novamente. A partir daí, cada cadastro e pedido
   também é gravado no Supabase, além do navegador.
5. Para ver os dados, abra **Table Editor** no Supabase.

Alternativa: Firebase (plano Spark, gratuito no início) — precisaria trocar
o cliente Supabase pelo SDK do Firebase; a estrutura de tabelas é a mesma
do `supabase.sql`.

**Segurança:** a chave `anon` é pública por desenho do Supabase; nunca coloque
a chave `service_role` no site. Para produção, ative Row Level Security (RLS)
com políticas restritas e valide os dados no servidor antes de liberar
pagamentos e comissões.

## Domínio vivarth.com.br (quando comprar)

1. Compre o domínio na Registro.br ou GoDaddy.
2. No GitHub, vá em **Settings → Pages → Custom domain** e digite
   `vivarth.com.br`.
3. No painel do domínio, crie os registros DNS que o GitHub indicar
   (registros A e CNAME para o GitHub Pages) e aguarde a propagação.
4. Ative **Enforce HTTPS** no GitHub Pages.

## Como atualizar o site

Edite `index.html` neste repositório e faça o push para a branch principal.
O GitHub Pages publica a nova versão em poucos minutos. Preços, produtos e
textos estão no array `PRODUCTS` no final do arquivo.

## Arquivos

- `index.html` — site completo (loja, consultor, divulgador, trabalhe conosco, sacola).
- `supabase.sql` — tabelas do banco de dados gratuito.
- `README.md` — este documento.
