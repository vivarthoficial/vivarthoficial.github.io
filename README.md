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
  Gummies (2 fotos) e Bumby (5 fotos), em arquivos na pasta `img/` (antes
  ficavam embutidas em base64 no `index.html`, que tinha 3,4 MB; agora o HTML
  tem ~79 KB e as fotos carregam sob demanda). Vivarth Gold Nº 00, Nº 01 e Nº 02 usam as fotos reais
  `01.jpeg`, `02.jpeg` e `03.jpeg` do repositório. Os perfumes Vivarth Gold
  Nº 03–05 ainda não têm foto real enviada; usam um marcador uniforme "VIVARTH —
  FOTO EM BREVE" até a foto chegar. O mesmo vale para os perfumes Premium
  e os kits.
- Preços reais: Body Splash R$ 59,99 / R$ 29,99 consultor, 30 PV;
  Vivarth Gold Nº 00–99 R$ 119,99 / R$ 59,99 consultor, 60 PV. Thermo Pro+,
  Creatine Gummies e Bumby estão com preço a atualizar.
- Seja um Consultor: "O que você faria com R$ 1.000 a mais em uma semana?",
  2 vendas/dia (compra R$ 59,99, vende R$ 119,99, lucra R$ 60,00), cadastro
  básico (nome, endereço, e-mail, telefone, CPF, data de nascimento, senha
  criada na hora e código do indicador opcional) com foto do documento e do
  rosto, escolha do kit, pagamento do kit (Pix ou cartão, simulado),
  aprovação dos documentos pelo dono e liberação do ID e do Escritório
  Virtual. 4 passos, simulador de lucro, kits Básico 150 PV /
  Intermediário 300 PV / Premium 600 PV, escada Iniciante 0, Revendedor 300,
  Líder 600, Líder Bronze 1.200, Líder Prata 2.500, Líder Ouro 5.000,
  Esmeralda 10.000, Rubi 20.000, Safira 40.000, Embaixador Vivarth 80.000 PV
  (PP+PG), fechamento dia 30, pagamento dias 5–15, FAQ. Prêmios no topo
  (cruzeiro, viagem internacional, carro) estão marcados como "a confirmar",
  sem nome de carro nem destino. Exemplo — regra a confirmar: rede vendeu
  R$ 50.000, comissão R$ 5.000 (10%); o percentual ainda será confirmado no
  plano e não é uma regra definitiva.
- Código Vivarth (ID) e link de indicação: o ID (ex.: VIV1001) só é emitido
  depois da aprovação dos documentos pelo dono e da confirmação do pagamento
  do kit. Com o ID, a pessoa recebe o link de indicação
  `?indicador=VIV1001`, que preenche o padrinho automaticamente para quem
  entra por ele. Antes disso, não há ID nem link de indicação.
- Escritório Virtual: login com código Vivarth (ID) + senha, mostrando
  pontos PP e PG, nível e progresso na escada, ganhos do mês (revenda 50%,
  indicação 10%, unilevel 5%/3%/2%), vendas próprias, vendas do grupo,
  pessoas cadastradas, rede binária (braço esquerdo / braço direito), vendas
  de cada indicado e comissões, link de indicação, rede em 3 níveis,
  pedidos, dados de recebimento (banco/Pix no nome e CPF da pessoa) e
  verificação de documentos (foto do documento e do rosto). Exemplo — regra
  a confirmar: rede vendeu R$ 50.000, comissão R$ 5.000 (10%); o percentual
  ainda será confirmado no plano e não é uma regra definitiva.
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
  Pix/cartão). CNPJ e endereço ainda não aparecem no rodapé — o dono precisa informar
  para incluirmos.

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
- **O pagamento do kit é simulado.** O botão de pagar só registra "pagamento
  confirmado (simulado)": nenhum valor é cobrado e nenhum gateway está ligado.
- **O e-mail de confirmação com ID e login é simulado.** Depois da liberação,
  a mensagem com o ID e os dados de login aparece na tela. Nenhum e-mail ou
  WhatsApp real é enviado. O envio real depende de Supabase + gateway +
  serviço de e-mail ligados.
- **A senha do Escritório Virtual é guardada como um hash simples de
  demonstração.** Em produção, use Supabase Auth (ou outro provedor de
  autenticação) e nunca guarde senha em texto ou hash fraco.
- **A Área do Dono usa um código de demonstração** (em `OWNER_CODE` em
  `index.html`). Qualquer pessoa que leia o arquivo vê o código. Em produção,
  use login de verdade com papel de administrador.
- **As fotos dos documentos ficam só no navegador** (demonstração) até o
  Supabase Storage ser ligado; o dono as vê na Área do Dono neste mesmo
  navegador. Na versão com Supabase, as fotos vão para o Storage e o banco
  guarda só o link.

## Cadastro de consultor — fluxo com aprovação do dono

1. **Cadastro básico** (Seja um Consultor): nome, endereço, e-mail, telefone,
   CPF, data de nascimento, senha criada na hora pela própria pessoa, código
   do indicador (opcional) e fotos do documento e do rosto. O login e a senha
   do Escritório Virtual são criados neste cadastro — mas o acesso só é
   liberado no passo 5.
2. **Escolha do kit** (3 kits, a organizar): Básico (150 PV), Intermediário
   (300 PV) ou Premium (600 PV). Valores dos kits ainda serão atualizados.
3. **Pagamento do kit** (Pix ou cartão, sem boleto). O pagamento é
   **simulado** por enquanto: nenhum valor é cobrado e nenhum gateway está
   ligado.
4. **Pagamento confirmado → liberação automática.** Com o pagamento confirmado
   e os documentos aprovados, o Escritório Virtual é liberado automaticamente
   e a pessoa recebe o **ID Vivarth** (ex.: VIV1001) e os dados de login. A
   mensagem de confirmação com ID e login é **simulada por enquanto** — aparece
   na tela (e-mail de confirmação simulado). O envio real de e-mail só
   acontece quando Supabase + gateway + e-mail forem ligados.
5. **Aprovação de documentos pelo dono.** O cadastro fica **em análise** até o
   dono aprovar os documentos na Área do Dono, antes ou junto com o pagamento.
   Se o pagamento for confirmado antes da aprovação, o ID só é emitido quando
   o dono aprovar — e aí a liberação é automática. Se o dono reprovar, o motivo
   aparece no status do cadastro. O status é visível o tempo todo: em "Seja um
   Consultor → Acompanhe seu cadastro" (com o CPF) e no Escritório Virtual.
6. **Link de indicação.** Com o ID emitido, a pessoa tem o link
   `?indicador=VIV1001` e pode indicar outras pessoas.

Status do cadastro: `Em análise / Aguardando aprovação` → `Aprovado —
aguardando pagamento do kit` → `Pagamento confirmado — aguardando aprovação
dos documentos` (quando o pagamento vem antes) → `Ativo — ID emitido`. Ou
`Não aprovado`, com motivo.

### Como o dono aprova (Área do Dono)

1. No rodapé do site, clique no link pequeno **Área do Dono** (ou abra
   `https://vivarthoficial.github.io/#/area-do-dono`).
2. Digite o código do dono (constante `OWNER_CODE` no `<script>` de
   `index.html`; o valor não fica mais escrito neste README).
   **Troque-o antes de divulgar o site.** A proteção é só no navegador
   (demonstração); em produção a aprovação precisa de um painel com login de
   verdade.
3. A lista mostra os cadastros em análise primeiro, com nome, CPF, endereço,
   e-mail, telefone, indicador, kit, status, documentos (fotos) e pagamento.
4. Confira a foto do documento e a foto do rosto e clique em **Aprovar
   cadastro** ou **Rejeitar cadastro** (na rejeição, escreva o motivo — a
   pessoa vê o motivo ao consultar o status).
5. Se o pagamento do kit já estiver confirmado, o **ID Vivarth é emitido
   automaticamente na hora da aprovação** e o Escritório Virtual é liberado.
   Se ainda não houver pagamento, o cadastro fica "Aprovado — aguardando
   pagamento do kit" e o ID é emitido automaticamente quando o pagamento for
   confirmado.

### Rede binária no Escritório Virtual

Os indicados diretos aparecem divididos em **braço esquerdo** e **braço
direito**, com as vendas de cada indicado (pedidos, valor e PV), além das
vendas próprias e das vendas do grupo. Distribuição de demonstração: 1º, 3º
e 5º indicados no braço esquerdo; 2º, 4º e 6º no braço direito. A regra de
posicionamento será definida pelo dono.

## Backend gratuito — Supabase (como ligar)

O código já está pronto para o Supabase. Para ligar, de graça no início:

1. Crie uma conta em https://supabase.com e um projeto novo (plano Free).
2. No painel do projeto, vá em **SQL Editor** e rode o arquivo `supabase.sql`
   deste repositório. Ele cria as tabelas `consultants` (com código Vivarth,
   padrinho, hash de senha, endereço, kit, status de aprovação e status de
   pagamento), `promoters`, `job_applications`, `orders`
   (com código do consultor) e `points_ledger`. Se o banco já foi criado com
   a versão anterior do arquivo, rode o `supabase.sql` de novo: os comandos
   `alter table ... add column if not exists` no final acrescentam as colunas
   novas sem apagar os dados.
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
substitua o arquivo em `img/` ou o caminho no array `PRODUCTS` (ou no hero); os Vivarth Gold Nº 00–02
usam os arquivos `01.jpeg`, `02.jpeg` e `03.jpeg` do repositório.

## Arquivos

- `index.html` — site completo (loja, consultor, Escritório Virtual,
  divulgador, trabalhe conosco, sacola).
- `img/` — fotos reais dos produtos e logo.
- `01.jpeg`, `02.jpeg`, `03.jpeg` — fotos reais dos perfumes Vivarth Gold Nº 00, Nº 01 e Nº 02.
- `supabase.sql` — tabelas do banco de dados gratuito.
- `README.md` — este documento.
