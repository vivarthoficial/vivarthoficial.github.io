# Vivarth — loja virtual (GitHub Pages)

Site da Vivarth em HTML/CSS/JS puro, sem serviços pagos. É a versão em código
do protótipo Vivarth, com a estrutura de loja parecida com a da Hinode — sem
copiar marca, textos ou imagens da Hinode. Marca, textos e imagens são da
Vivarth, com as fotos reais dos produtos.

**Site no ar:** https://vivarthoficial.github.io/
**Domínio futuro:** vivarth.com.br (ainda a comprar e apontar para este site)

## O que tem neste site

- Página inicial 100% loja, nesta ordem: faixa de frete grátis com SEJA UM
  CONSULTOR, cabeçalho branco com a logo Vivarth e busca "O que você procura
  hoje?", navegação dourada por departamento, carrossel com fotos reais,
  Para Você (título centralizado) com a faixa de benefícios junto, Nossas
  Linhas com foto e "Conhecer a linha", Vivarth Gold da Vez!, Descontos
  Especiais, banner LANÇAMENTOS seguido da prateleira de lançamentos, cupom
  VIVARTH10 e Últimos Vistos (só aparece quando há produtos vistos nesta
  visita). Cada produto aparece uma só vez nas prateleiras da página
  inicial. A grade completa de Produtos só aparece quando o visitante abre
  um departamento no menu ou faz uma busca — no resto do tempo, a página
  inicial mostra só as prateleiras.
- Loja completa: abas por categoria (Perfumes, Body Splash, Cuidados com a
  Pele, Saúde, Cuidados com o Cabelo, Perfumes Premium, Kits e Presentes,
  Linhas e Outlet), busca, cards com selo -50%, preço antigo
  riscado, preço atual, parcelamento em até 3x e botão COMPRAR, detalhe do
  produto com fotos e miniaturas, sacola com barra de frete grátis
  ("Faltam R$ X para frete grátis") e finalização com Pix ou cartão.
  Preço de consultor e PV só aparecem dentro do Escritório Virtual, para
  consultores logados. Cupom VIVARTH10 dá 10% OFF na primeira compra e é
  aplicado na sacola antes de finalizar o pedido. Produtos sem preço ou sem foto aparecem como
  "Em breve", sem botão COMPRAR, até o dono preencher preço e foto.
- Fotos reais dos produtos: Body Splash N-00, Thermo Pro+ (2 fotos), Creatine
  Gummies (2 fotos) e Bumby (5 fotos), embutidas no `index.html` como data URI
  (base64) — o arquivo fica maior, mas as fotos são as reais e abrem em
  qualquer navegador. Vivarth Gold Nº 00, Nº 01 e Nº 02 usam as fotos reais
  `01.jpeg`, `02.jpeg` e `03.jpeg` do repositório. Os perfumes Vivarth Gold
  Nº 03–05 ainda não têm foto real enviada; usam um marcador uniforme "VIVARTH —
  FOTO EM BREVE" até a foto chegar. O mesmo vale para os perfumes Premium
  e os kits.
- Preços reais: Body Splash R$ 59,99 / R$ 29,99 consultor, 30 PV;
  Vivarth Gold Nº 00–99 R$ 119,99 / R$ 59,99 consultor, 60 PV. Thermo Pro+,
  Creatine Gummies e Bumby estão com preço a atualizar.
- Seja um Consultor: "O que você faria com R$ 1.000 a mais em uma semana?",
  2 vendas/dia (compra R$ 59,99, vende R$ 119,99, lucra R$ 60,00), cadastro
  completo (CPF, nome, data de nascimento, celular, e-mail, senha e código
  do indicador), 3 passos, simulador de lucro, kits Básico 150 PV /
  Intermediário 300 PV / Premium 600 PV, escada Iniciante 0, Revendedor 300,
  Líder 600, Líder Bronze 1.200, Líder Prata 2.500, Líder Ouro 5.000,
  Esmeralda 10.000, Rubi 20.000, Safira 40.000, Embaixador Vivarth 80.000 PV
  (PP+PG), fechamento dia 30, pagamento dias 5–15, FAQ. Prêmios no topo
  (cruzeiro, viagem internacional, carro) estão marcados como "a confirmar",
  sem nome de carro nem destino.
- Cadastro com código e ID: ao se cadastrar, cada consultor recebe um
  código Vivarth (ex.: VIV1001) e um link de indicação
  `?indicador=VIV1001`, que preenche o padrinho automaticamente para quem
  entra por ele.
- Escritório Virtual: login com código Vivarth (ID) + senha, mostrando
  pontos PP e PG, nível e progresso na escada, ganhos do mês (revenda 50%,
  indicação 10%, unilevel 5%/3%/2%), link de indicação, rede em 3 níveis,
  pedidos, dados de recebimento (banco/Pix no nome e CPF da pessoa) e
  verificação de documentos (foto do documento e do rosto).
- Seja um Divulgador: só um link pequeno e discreto no rodapé (como Trabalhe
  Conosco), sem banner, seção grande nem aba no topo. O formulário (nome,
  telefone, endereço, Facebook, Instagram, TikTok e Kwai) continua em
  `#/divulgador` e os cadastros vão para a tabela `promoters` (navegador e
  Supabase), de onde o dono seleciona os divulgadores.
- Trabalhe Conosco: só um link pequeno e discreto no rodapé, com formulário
  de nome completo, data de nascimento, telefone, e-mail e currículo.
- Feito no Brasil, com fragrâncias importadas, em sua maioria de Dubai
  (perfumes árabes).
- Rodapé bege completo com logo, FAQ, Política de Privacidade, Termos de Uso,
  Trocas e Devoluções, Rastrear Pedido, WhatsApp e redes sociais, e faixa
  legal com as condições das ofertas (preços, frete grátis, parcelamento,
  Pix/cartão). CNPJ e endereço estão como "a preencher" no rodapé — o dono
  precisa informar.

## O que é demonstração e o que NÃO é real aqui

- **Não há pagamento real.** O checkout é simulado (Pix ou cartão) e nenhum
  valor é cobrado. Para vender de verdade, ligue um gateway (Mercado Pago,
  PagBank, Stripe ou Asaas) e troque a função `checkout()` em `index.html`.
- **Sem o Supabase configurado, cadastros, pedidos, pontos e comissões são
  salvos só no navegador de cada visitante** (localStorage, tabelas
  `vivarth_consultants`, `vivarth_promoters`, `vivarth_job_applications`,
  `vivarth_orders`). Isso é demonstração, não um banco compartilhado: um
  consultor cadastrado num celular não aparece em outro aparelho até o
  Supabase ser ligado. Os códigos VIV são sequenciais por navegador até lá.
- **A senha do Escritório Virtual é guardada como um hash simples de
  demonstração.** Em produção, use Supabase Auth (ou outro provedor de
  autenticação) e nunca guarde senha em texto ou hash fraco.

## Backend gratuito — Supabase (como ligar)

O código já está pronto para o Supabase. Para ligar, de graça no início:

1. Crie uma conta em https://supabase.com e um projeto novo (plano Free).
2. No painel do projeto, vá em **SQL Editor** e rode o arquivo `supabase.sql`
   deste repositório. Ele cria as tabelas `consultants` (com código Vivarth,
   padrinho e hash de senha), `promoters`, `job_applications`, `orders`
   (com código do consultor) e `points_ledger`.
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
com políticas restritas, use Supabase Auth e valide os dados no servidor
antes de liberar pagamentos e comissões.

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
textos estão no array `PRODUCTS` no final do arquivo. Para trocar uma foto,
substitua o data URI correspondente no array `PRODUCTS` (ou no hero); os Vivarth Gold Nº 00–02
usam os arquivos `01.jpeg`, `02.jpeg` e `03.jpeg` do repositório.

## Arquivos

- `index.html` — site completo (loja, consultor, Escritório Virtual,
  divulgador, trabalhe conosco, sacola).
- `01.jpeg`, `02.jpeg`, `03.jpeg` — fotos reais dos perfumes Vivarth Gold Nº 00, Nº 01 e Nº 02.
- `supabase.sql` — tabelas do banco de dados gratuito.
- `README.md` — este documento.
