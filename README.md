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
- Seja um Consultor: landing page de recrutamento em coluna central
  mobile-first (logo, hero escuro com margem de revenda de 50% e CTA,
  formulário logo no topo, 3 passos, simulador, benefícios, kits, plano de
  carreira, FAQ em acordeão e CTAs repetidos voltando ao formulário).
  Formulário na ordem CPF, nome, nascimento, celular/WhatsApp, e-mail,
  endereço, senha, código do indicador opcional (oculto quando vem pelo
  link, com bloco "Patrocinador • ID VIVxxxx"), fotos do documento e do
  rosto e aceite obrigatório da Política de Privacidade, com erros por
  campo. Depois: escolha do kit, pagamento do kit (Pix ou cartão,
  simulado), aprovação dos documentos pelo dono e liberação do ID e do
  Escritório Virtual. Simulador por produto (foto, preço de venda,
  quantidade −/+ e ganho estimado de 50% do total, com aviso de que é
  estimativa sem garantia; só produtos com preço conhecido). Sem
  depoimentos fictícios: fotos de pessoas com produto e vídeos próprios
  entram depois, nos espaços já marcados no código
  (`data-media-slot`). Kits Básico 150 PV /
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
- Escritório Virtual: com o Supabase ligado, login com e-mail + senha
  (o ID Vivarth aparece dentro); sem Supabase (demonstração), login com
  código Vivarth (ID) + senha. Mostra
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
- **Sem o Supabase configurado** (`SUPABASE_URL`/`SUPABASE_ANON_KEY`
  vazios no `index.html`), cadastros, pedidos, pontos e comissões são
  salvos só no navegador de cada visitante (localStorage). Isso é
  demonstração, não um banco compartilhado. **Com o Supabase ligado**
  (ver seção própria abaixo), o banco vira a fonte oficial: cadastro,
  aprovação, ID, pedidos, rede e pontos valem entre aparelhos.
- **O pagamento do kit é simulado.** O botão de pagar só registra "pagamento
  confirmado (simulado)": nenhum valor é cobrado e nenhum gateway está ligado.
- **E-mail de confirmação com o ID:** no modo demonstração ele é simulado
  na tela. Com o Supabase ligado, o ID aparece na tela de status e no
  Escritório Virtual; um e-mail automático com o ID ainda depende de
  ligar um serviço de e-mail (o Supabase Auth envia confirmação de
  cadastro e recuperação de senha, não o ID Vivarth).
- **Senha:** com o Supabase ligado, quem guarda a senha é o Supabase
  Auth (nunca o site). Sem Supabase, a senha do demo é um hash simples
  no navegador — só para testar.
- **Área do Dono:** com o Supabase ligado, o dono entra com e-mail +
  senha de administrador (tabela `admins`). Sem Supabase, vale o código
  de demonstração em `OWNER_CODE`, visível para quem lê o arquivo.
- **Documentos:** com o Supabase ligado, as fotos vão para o bucket
  privado `documentos` do Storage e o dono as vê por link temporário.
  Sem Supabase, ficam só no navegador.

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
   Consultor → Acompanhe seu cadastro" e no Escritório Virtual. Com o
   Supabase ligado, a consulta sem login exige CPF + data de nascimento.
6. **Link de indicação.** Com o ID emitido, a pessoa tem o link
   `?indicador=VIV1001` e pode indicar outras pessoas.

Status do cadastro: `Em análise / Aguardando aprovação` → `Aprovado —
aguardando pagamento do kit` → `Pagamento confirmado — aguardando aprovação
dos documentos` (quando o pagamento vem antes) → `Ativo — ID emitido`. Ou
`Não aprovado`, com motivo.

### Como o dono aprova (Área do Dono)

1. No rodapé do site, clique no link pequeno **Área do Dono** (ou abra
   `https://vivarthoficial.github.io/#/area-do-dono`).
2. Com o Supabase ligado, entre com o e-mail + senha de administrador
   (ver seção Supabase). Sem Supabase (demonstração), digite o código
   do dono da constante `OWNER_CODE` no `<script>` de `index.html` —
   proteção só no navegador, visível para quem lê o arquivo.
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

## Supabase de verdade (como ligar)

O código já está pronto: com `SUPABASE_URL` e `SUPABASE_ANON_KEY`
preenchidos no topo do `<script>` do `index.html`, o Supabase vira a
fonte oficial (Auth, banco com RLS, Storage privado). Com os dois
vazios, o site roda em modo demonstração, tudo no navegador.

Passo a passo (uma vez só):

1. Crie a conta em https://supabase.com e um projeto novo (plano
   Free), região **South America (São Paulo)**. Guarde a senha do
   banco que o Supabase pedir — ela não vai no site.
2. Abra o arquivo `supabase.sql` deste repositório e confira o e-mail do dono
   `vivarthoficial@gmail.com` na tabela `admins`
   (é esse e-mail que terá permissão de administrador).
3. No painel do projeto, vá em **SQL Editor**, cole o `supabase.sql`
   inteiro e rode. Ele cria tabelas, RLS, RPCs e o bucket privado
   `documentos`. Rodar de novo não apaga dados.
4. Em **Authentication → Providers → Email**, deixe **"Confirm
   email" desligado** para testar (cadastro já entra logado e sobe os
   documentos na hora). O site também trata o caso ligado — a pessoa
   confirma o e-mail, faz login e conclui o cadastro — mas o fluxo
   fica mais simples desligado. Antes de divulgar para valer, avalie
   ligar: sem confirmação, alguém pode cadastrar com e-mail de outra
   pessoa (a aprovação do dono continua barrando o ID).
5. Em **Authentication → URL Configuration**:
   - Site URL: `https://vivarthoficial.github.io/`
   - Redirect URLs: `https://vivarthoficial.github.io/**`
6. Crie o login do dono em **Authentication → Users → Add user**:
   mesmo e-mail do passo 2, uma senha forte, e marque para confirmar
   automaticamente ("Auto Confirm User"). É com esse e-mail + senha
   que o dono entra na Área do Dono do site.
7. Em **Project Settings → API**, copie a **Project URL** e a chave
   **pública** (publishable / anon). Preencha `SUPABASE_URL` e
   `SUPABASE_ANON_KEY` no `index.html` e publique. **Nunca** coloque
   a chave `service_role`/secret no site — ela ignora toda a
   segurança do banco.
8. Teste o fluxo completo (abaixo) antes de divulgar o link.

Como fica cada fluxo com o Supabase ligado:

- **Cadastro de consultor:** cria usuário no Supabase Auth
  (e-mail + senha), grava o perfil no banco (CPF único, padrinho pelo
  código do indicador, que precisa existir) e sobe documento/rosto
  para o bucket privado, na pasta do próprio usuário.
- **Kit e pagamento:** escolha do kit e confirmação de pagamento
  (ainda simulada) são registradas por RPC no servidor. O consultor
  não consegue se aprovar nem emitir o próprio ID.
- **Aprovação do dono:** Área do Dono com login de administrador;
  lista os cadastros do banco, mostra os documentos por link
  temporário (signed URL) e aprova/rejeita via RPC. Com documentos
  aprovados + pagamento confirmado, o ID `VIV1001`, `VIV1002`, ...
  é emitido por uma sequência no servidor.
- **Escritório Virtual:** login por e-mail + senha; pontos PP/PG,
  rede em 3 níveis, vendas, ganhos e pedidos vêm do banco
  (RPC `office_summary`), sem expor CPF/e-mail dos indicados.
- **Compra:** pedido gravado no banco com número sequencial
  (`VIV-1001`...), itens, total, PV e o código do consultor do link
  `?indicador=` (ou do comprador logado). Subtotal, desconto do
  cupom e PV são recalculados no servidor a partir dos itens — mas
  preço/PV de cada item ainda vêm do catálogo no `index.html`.
  Antes de cobrar de verdade, catálogo e pagamento precisam ir para
  o servidor (gateway + webhook).
- **Status do cadastro:** logado, a pessoa vê o status completo.
  Sem login, a consulta exige CPF **e** data de nascimento e devolve
  só o status.
- **Divulgador / Trabalhe Conosco:** qualquer um envia; só o admin
  lê (pelo Table Editor do Supabase, por enquanto).

Segurança: RLS ligado em todas as tabelas; anônimo não lê CPF,
e-mail nem documentos; consultor só lê o próprio perfil e não muda
status, padrinho, código nem comissões. A chave pública no site é
normal — quem protege os dados são as políticas do banco.

Testes manuais depois de ligar (nessa ordem):

1. Abrir o site num celular, cadastrar um consultor de teste com
   fotos reais de documento/rosto, escolher kit e "pagar" (simulado).
2. Num outro aparelho/navegador, entrar na Área do Dono com o login
   de administrador, ver o cadastro e as fotos, e aprovar.
3. Voltar ao primeiro aparelho: o ID deve ter sido emitido; entrar
   no Escritório Virtual com e-mail + senha e conferir o link de
   indicação.
4. Abrir o link de indicação numa janela anônima, comprar um produto
   e conferir se o pedido aparece no Escritório do consultor
   somando PV.
5. Cadastrar um segundo consultor pelo link do primeiro, aprovar, e
   conferir se ele aparece na rede (braço esquerdo/direito).
6. Testar rejeição com motivo e a consulta de status com CPF + data
   de nascimento numa janela anônima.
7. Tentar cadastrar o mesmo CPF/e-mail de novo: o site deve barrar
   com mensagem clara.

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
