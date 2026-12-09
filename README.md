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
  destaque de lançamento "A Arte de Viver" (teaser, sem preço) logo após o carrossel,
  Para Você (título centralizado) com a faixa de benefícios junto, Nossas
  Linhas com foto e "Conhecer a linha", Vivarth Gold com pesquisa por
  número, banner LANÇAMENTOS seguido da prateleira de lançamentos (só
  produtos compráveis, com preço), cupom
  VIVARTH10 e Últimos Vistos (só aparece quando há produtos vistos nesta
  visita). Cada produto aparece uma só vez nas prateleiras da página
  inicial. A grade completa de Produtos só aparece quando o visitante abre
  um departamento no menu ou faz uma busca — no resto do tempo, a página
  inicial mostra só as prateleiras. Categorias sem produto ("Cuidados com
  o Cabelo") e o Outlet (sem produto com preço antigo riscado) ficam
  escondidos do menu até haver produto.
- Loja completa: abas por categoria (Perfumes, Body Splash, Cuidados com a
  Pele, Saúde, Perfumes Premium, Kits e Presentes,
  Linhas e Lançamentos), busca, cards com preço atual, parcelamento em até 3x e botão COMPRAR (o selo
  (o selo "-30%/-40%/-50% consultor" e o preço público riscado só aparecem para consultor logado), detalhe do
  produto com fotos e miniaturas, breadcrumb, código, progresso de frete
  grátis, campo de CEP com estimativa honesta (frete/prazo confirmados na
  finalização), abas Descrição / Entrega e troca / Pagamento, similares e
  barra fixa de compra no celular. Com `?indicador=` válido, a faixa
  superior mostra o nome do consultor vinculado. Sacola em gaveta com
  barra de frete grátis e finalização com Pix ou cartão. Textos da loja,
  do cadastro e do Escritório foram enxugados no padrão da referência.
  Regra de preço: quem não é consultor paga o preço cheio do site; consultor
  cadastrado e logado compra com o desconto do kit que ele comprou — Básico 30%,
  Intermediário 40%, Premium 50% — na loja comum e no Escritório Virtual (o preço
  de consultor aparece com o público riscado e o selo "-30%/-40%/-50% consultor").
  O desconto fica salvo no perfil do consultor; consultor antigo sem kit definido
  mantém 50%. PV só aparece dentro do Escritório Virtual, para consultores logados. Cupom VIVARTH10 dá 10% OFF na primeira compra e é
  aplicado na sacola antes de finalizar o pedido. Produtos sem preço ou sem foto aparecem como
  "Em breve", sem botão COMPRAR, até o dono preencher preço e foto.
  Exceção: "A Arte de Viver — فن العيش" (perfume de nicho, frasco inspirado no
  Museu do Futuro de Dubai) é um teaser de lançamento sem preço, PV ou data:
  aparece no destaque da home com o botão
  "Avise-me quando lançar", que só grava o interesse neste aparelho — não cria
  pedido nem entra na sacola. Parcelas somam o preço exato: em até 3x sem
  juros, as duas primeiras iguais e a última com o centavo de diferença
  (ex.: R$ 119,99 = 2× R$ 39,99 + R$ 40,01).
- Fotos reais dos produtos: Body Splash N-00, Thermo Pro+ (2 fotos), Creatine
  Gummies (2 fotos) e Bumby (5 fotos), em arquivos na pasta `img/` (antes
  ficavam embutidas em base64 no `index.html`, que tinha 3,4 MB; agora o HTML
  tem ~79 KB e as fotos carregam sob demanda). Vivarth Gold Nº 00 usa as fotos reais
  `img/gold-00.jpg` (principal, fundo claro) e `img/gold-00-luxo.jpg` (segunda foto do detalhe, cenário dourado);
  Nº 01 e Nº 02 usam as fotos reais `02.jpeg` e `03.jpeg` do repositório. Os perfumes Vivarth Gold
  Nº 03–05 ainda não têm foto real enviada; usam um marcador uniforme "VIVARTH —
  FOTO EM BREVE" até a foto chegar. O mesmo vale para os perfumes Premium
  e os kits.
- Linha Vivarth Gold (definida pelo Maicon em 2026-12-09): perfumes numerados, inspirados no modelo
  Traduções Gold (cada número faz referência a um perfume importado/de grife, como contratipo), com
  nome e fragrâncias próprios da Vivarth. Preço único R$ 119,99 para todos os Gold, masculino ou
  feminino; consultor paga conforme o desconto do kit (20/30/50%). Alta fixação, com duração de
  até 8 horas na pele. Números 00 a 50 = masculino, 51 a 99 = feminino; frascos iguais, só mudam
  a fragrância e o número. A seção Gold na home é enxuta: apresentação curta, foto do Gold Nº 00
  e abas Masculino (Nº 00 a 50) e Feminino (Nº 51 a 99) com um campo para a pessoa digitar o
  número que quer e pesquisar — sem grade de números e sem rolar por todas as fotos. Ao pesquisar,
  ela vê a foto, o preço e o botão COMPRAR daquele número. Números ainda
  sem produto no catálogo aparecem como “em breve” (sem compra); hoje só existem os Nº 00–05
  (todos masculinos) — os demais números entram depois, conforme a tabelinha e as fotos que o
  Maicon vai enviar uma por uma. Nenhuma fragrância/referência foi inventada.
- Preços reais: Body Splash R$ 59,99 (consultor: R$ 41,99 com kit Básico, R$ 35,99 com Intermediário, R$ 29,99 com Premium), 30 PV;
  Vivarth Gold Nº 00–99 R$ 119,99 (consultor: R$ 83,99 / R$ 71,99 / R$ 59,99), 60 PV. Thermo Pro+,
  Creatine Gummies e Bumby estão com preço a atualizar.
- Seja um Consultor: página enxuta, nada travando a venda. Hero igual ao da
  referência: "O QUE VOCÊ FARIA COM MIL REAIS A MAIS EM SETE DIAS?" (MIL
  REAIS em destaque dourado) + "Vendendo dois perfumes por dia, mil reais
  no bolso", botão amarelo "Cadastre-se agora" e
  linha "Compre produtos com até 50% de desconto", sem nota de ressalva.
  Formulário "Comece seu cadastro / Preencha seus dados para continuarmos
  a validação." Primeiro o
  formulário curto (etapa 1: CPF, nome, nascimento, celular, e-mail, ID de
  quem indicou opcional e aceite de privacidade), depois a escolha de um dos
  3 kits (etapa 2: Básico 299 PV = 2× Gold + 1× Body Splash,
  R$ 299,99 (20% de desconto nas compras); Intermediário 799 PV, R$ 799,99
  (30%), "mais escolhido"; Premium 1.099 PV, R$ 1.099,99 (50%)
  — constante `KITS` no `index.html`, fácil de trocar; preço do kit é
  promocional fixo, NÃO é a soma dos produtos menos desconto; 1 ponto =
  R$ 1,00, então o PV do kit é igual ao preço. Bônus de indicação fixo:
  R$ 50 / R$ 200 / R$ 500. No Supabase, o preço do kit vive em
  `kit_price()`, o PV em `kit_pv()`, o bônus em `kit_bonus()` e o desconto
  em `kit_discount()` — ver `supabase-kit-discount.sql`,
  que precisa ser rodado no painel do Supabase depois do `supabase.sql` principal.
  Ao digitar o ID ou abrir pelo link, aparece "Você foi indicado por
  <nome completo>"; sem ID, cadastra sem patrocinador. No modo
  demonstração, um ID de patrocinador não encontrado neste aparelho não
  trava o cadastro: o ID fica registrado como "patrocinador não
  confirmado neste aparelho" (no Supabase, o patrocinador continua
  validado pela RPC `sponsor_by_code`). **Sem foto de
  documento/rosto e sem endereço no cadastro.** Pagou o kit (Pix ou
  cartão, hoje simulado), o ID e o Escritório são liberados na hora;
  documento, foto do rosto e endereço viram **pendência no Escritório**
  e só bloqueiam o saque das comissões. Sem plano de carreira/prêmios na
  página — isso será estudado depois. Simulador com seletor de kit
  (Básico 30%, Intermediário 40%, Premium 50% — o ganho estimado usa o
  desconto do kit escolhido), benefícios curtos e FAQ
  curto continuam. Sem depoimentos fictícios: os 3 cartões de vídeo são
  estáticos, marcados "Vídeo em breve", sem play nem navegação de
  carrossel. O bloco "Acompanhe seu cadastro" (CPF, e data de
  nascimento quando o Supabase está ligado) mostra o status e o
  progresso do cadastro. O checkout pede CEP e mostra o número do
  pedido em destaque, com o próximo passo; "Rastrear Pedido" consulta
  o pedido de verdade (neste aparelho e, com Supabase, na tabela de
  pedidos) e diz quando não encontra.
- Código Vivarth (ID) e link de indicação: ID único gerado
  aleatoriamente no servidor (`VIV` + 6 dígitos, ex.: `VIV483920`, com
  checagem de unicidade), emitido logo após o pagamento do kit. IDs
  antigos continuam válidos. Link próprio `?indicador=<ID>`.
- Escritório Virtual: com o Supabase ligado, login com e-mail + senha
  (o ID Vivarth aparece dentro); sem Supabase (demonstração), login com
  código Vivarth (ID) + senha. "Esqueci minha senha" na aba ID alterna
  para a aba E-mail e foca o campo de e-mail (a recuperação é por
  e-mail). Cards de Total ganho, Disponível para saque, Bloqueado
  (aguardando documento aprovado), pontos PP e PG,
  pedidos indicados e pessoas na rede; link de indicação (copiar/
  WhatsApp, preenchido também na aba Indicar); **Comprar com desconto** (produtos com preço definido, preço
  público riscado e preço de consultor, sacola e checkout pelo preço de
  consultor, pedido ligado ao consultor logado — Thermo Pro+, Creatine
  Gummies e Bumby entram quando tiverem preço); **Indicar produtos**
  (copiar link e WhatsApp por produto, no formato
  `?indicador=VIV1001#/produto/gold00`, que abre o produto já com o
  consultor vinculado e a compra rastreada); comissões registradas
  (revenda, indicação e unilevel dos dados existentes, sem regra nova de
  bônus/carreira — a revenda é calculada sobre o preço público ×
  desconto do kit, não sobre o total já descontado), vendas próprias e do grupo, genealogia sem limite de níveis
  (contagem por nível e árvore expansível), extrato de pontos/comissões,
  saldo disponível e bloqueado, pendências (rótulo próprio por item:
  documento, rosto e endereço), sem expor CPF/e-mail de indicados, vendas de cada indicado, pedidos, dados
  de recebimento e verificação de documentos. Aba Ganhos com botão
  "Solicitar saque" só quando os documentos estão aprovados e há saldo
  disponível maior que zero — o pedido fica registrado (neste aparelho,
  no modo demonstração; sem tabela nova no Supabase) e a confirmação
  deixa claro que o pagamento depende do dono, sem prometer prazo.
  Trilha de ativação Cadastro → Combo → Ativo (dados complementares são
  pendência suave em "Meu cadastro", não passo da ativação); com o
  cadastro ativo, os 3 combos ficam colapsados num cartão fino e "Seu
  resumo" vem primeiro. Sem seção de prêmios ou
  plano de carreira por enquanto.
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
  senha de administrador (tabela `admins`). Sem Supabase, a Área do
  Dono não funciona: não há código de demonstração — a tela avisa que
  ela exige o Supabase ligado.
- **Documentos:** com o Supabase ligado, as fotos vão para o bucket
  privado `documentos` do Storage e o dono as vê por link temporário.
  Sem Supabase, ficam só no navegador.

## Cadastro de consultor — fluxo sem travar a venda

A página **Seja Consultor** (`#/consultor`) é uma landing standalone,
no padrão da referência: sem cabeçalho de loja, menu, busca, sacola,
botão de WhatsApp ou faixa de cookies — só hero + formulário, 3 passos,
simulador, depoimentos, benefícios, FAQ e rodapé amarelo curto. A
primeira tela mostra só os 5 campos básicos; kit, senha e pagamento
aparecem depois da validação, na etapa 2 do mesmo fluxo.

1. **Dados básicos (etapa 1):** CPF, nome, nascimento, celular,
   e-mail e, se tiver, o ID de quem indicou (o nome do patrocinador
   aparece na tela). Sem documentos, sem endereço e sem senha nesta
   hora. Botão “Validar e continuar”.
2. **Kit + senha (etapa 2):** Básico, Intermediário ou Premium
   (composição e preço na etapa 2) e criação da senha do Escritório.
3. **Pagamento do kit** (Pix ou cartão; hoje simulado).
4. **ID + Escritório liberados na hora**, com link de indicação ativo.
5. **Pendências no Escritório:** foto do documento, foto do rosto e
   endereço de entrega. O dono aprova os documentos na Área do Dono;
   enquanto não aprovar, só o **saque das comissões** fica bloqueado —
   cadastro, compra com desconto e indicação funcionam normalmente.
   Cobrança das pendências por e-mail/WhatsApp entra depois.

Os 3 cartões de vídeo dos depoimentos são estáticos, marcados como
"Vídeo em breve" — nenhum depoimento foi inventado; os vídeos
reais do Maicon entram depois.

### Rede, pontos e saldo no Escritório

Genealogia sem limite de níveis: total de pessoas, contagem por nível
(1º, 2º, 3º... até onde houver) e árvore expansível com nome, ID,
nível, pontos e vendas de cada um. PP = compras próprias + kit próprio;
PG = kits + compras de toda a descendência. Toda compra/kit na rede gera
pontos para a linha ascendente e entra no extrato (origem, nível, PV e
comissão). Comissões atuais (a confirmar): revenda = desconto do kit do consultor
(20/30/50%), indicação com bônus fixo por kit
(R$ 50 / R$ 200 / R$ 500 por indicado direto), unilevel 5%/3%/2% nos
níveis 1–3 só sobre compras avulsas (nunca sobre o kit).
Carreira, premiações e bônus definitivos serão estudados depois; a
tabela `points_ledger` já está estruturada para isso.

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
   email" desligado** para testar (cadastro já entra logado e paga o
   kit na hora). O site também trata o caso ligado — a pessoa
   confirma o e-mail, faz login e conclui o cadastro — mas o fluxo
   fica mais simples desligado. Antes de divulgar para valer, avalie
   ligar: sem confirmação, alguém pode cadastrar com e-mail de outra
   pessoa (documento aprovado é o que libera o saque).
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
  (e-mail + senha) e grava o perfil (CPF único, patrocinador pelo ID,
  que precisa existir; nome do patrocinador via RPC `sponsor_by_code`,
  que devolve só nome + ID). Documentos sobem depois, pelas Pendências
  do Escritório, para o bucket privado na pasta do próprio usuário.
- **Kit e pagamento:** escolha do kit e confirmação de pagamento
  (ainda simulada) são registradas por RPC no servidor. O consultor
  não consegue se aprovar nem emitir o próprio ID.
- **ID e documentos:** pagou o kit, a RPC emite ID aleatório único
  (`VIV` + 6 dígitos) no servidor. O dono aprova/rejeita os documentos
  na Área do Dono (signed URL); isso só libera/bloqueia o saque.
- **Escritório Virtual:** login por ID Vivarth + senha ou por e-mail + senha
  (no Supabase, a aba ID usa o e-mail vinculado ao ID neste aparelho);
  na primeira entrada aparece o modal “Parabéns, seu cadastro foi
  concluído!” com a caixa do vídeo de boas-vindas (placeholder — o vídeo
  da Vivarth ainda será gravado). Boas-vindas com foto, abas (Visão geral,
  Loja com desconto, Ganhos, Minha rede, Indicar, Meu cadastro,
  Documentos), ID sempre visível no topo, dados complementares (RG,
  gênero, estado civil, profissão, endereço — não bloqueiam a venda;
  só o saque fica bloqueado até o dono aprovar o documento), ativação
  com os 3 combos (o kit já pago aparece como ativo; sem kit pago, a
  escolha leva ao pagamento simulado) e, dentro do Escritório, a loja
  embutida completa — busca, categorias, produto e sacola — já com o
  desconto do kit do consultor em tudo. Pontos PP/PG, genealogia sem
  limite de níveis, contagem por nível, extrato, saldo
  disponível/bloqueado, pendências, vendas, ganhos e pedidos vêm do
  banco (RPC `office_summary`), sem expor CPF/e-mail dos indicados.
  Dados complementares e foto no Supabase precisam do
  `supabase-office-dados.sql` rodado no painel (RPC
  `update_my_profile_extra`); sem ele, o site salva esses dados só
  neste aparelho e avisa na tela.
- **Correções do teste real (2026-12-09):** após o pagamento aparece a
  tela de sucesso com o ID grande, o link de indicação e o botão
  “Entrar no Escritório”; o aceite da privacidade persiste durante
  todo o fluxo; os dados digitados no cadastro ficam salvos
  (localStorage) e voltam ao recarregar a página; a data de
  nascimento aceita digitação direta com máscara DD/MM/AAAA; o login
  mostra o Escritório imediatamente, antes do resumo terminar de
  carregar; o kit pago aparece em “Seus pedidos” como linha de
  ativação, com valor e PV.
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

1. Abrir o site num celular, escolher um kit, cadastrar um consultor
   de teste (sem fotos) e "pagar" (simulado): o ID aleatório e o
   Escritório devem liberar na hora, com pendências de documento,
   rosto e endereço.
2. Enviar documento/rosto e endereço nas Pendências; num outro
   aparelho, entrar na Área do Dono e aprovar os documentos.
3. Conferir no Escritório o saldo liberado e o link de indicação.
4. Abrir o link numa janela anônima: deve aparecer "Você foi indicado
   por <nome>"; comprar um produto e conferir pedido/PV no Escritório.
5. Cadastrar um segundo consultor pelo link do primeiro, pagar o kit e
   conferir rede, contagem por nível, pontos e extrato.
6. Testar rejeição de documento com motivo (saque bloqueado, conta
   ativa) e a consulta de status com CPF + data de nascimento.
7. Tentar cadastrar o mesmo CPF/e-mail de novo: o site deve barrar
   com mensagem clara.

## Escritório Virtual — mensagens do dono, termômetro, cadastro rápido e cashback (2026-12-09, só no clone local, sem publicar)

Quatro novidades no Escritório Virtual (`#/escritorio`), testadas com
suíte jsdom (`/tmp/vivarth-test/test-new4.js`):

1. **Mensagens do dono por nível** — na Área do Dono, campo para escrever
   uma mensagem e escolher o público (Todos, Vendedor, Líder, Estrela,
   Safira, Diamante Vivarth, Lenda). A mensagem aparece numa caixa de
   avisos no topo da Visão geral do Escritório só dos consultores
   daquele nível. Em demonstração funciona de verdade (localStorage,
   `vivarth_owner_messages`). No Supabase ainda não há tabela — o envio
   em massa pelo banco está pendente (SQL proposto, comentado, no fim do
   `supabase.sql`). Não há envio por e-mail nem por WhatsApp.
2. **Termômetro de metas** — na Visão geral, dentro do painel de
   carreira, barra grande de progresso para o próximo nível mostrando
   os pontos atuais, a meta em pontos, a porcentagem, PP, PG, linhas
   ativas e exatamente o que falta para o próximo nível (e o prêmio).
3. **Cadastro rápido de indicado** — na aba Minha rede, formulário curto
   (nome, CPF, e-mail, telefone) que cria um pré-cadastro já com o ID do
   consultor como patrocinador e gera o link de indicação para a pessoa
   terminar o cadastro sozinha (kit, senha e pagamento). Em demonstração
   funciona (localStorage, `vivarth_precadastros`) e a lista mostra se a
   pessoa já concluiu o cadastro. No Supabase ainda não há tabela/RPC
   para pré-cadastro — fica só no aparelho, com aviso honesto no painel.
4. **Cashback por link (novo ganho)** — quem compra pelo link do
   consultor gera cashback para ele, em saldo para trocar por produtos
   (não entra no saldo de saque). Regra por kit do consultor que
   divulgou, só sobre compras avulsas pelo link, nunca sobre o kit:
   Básico 1%, Intermediário 20%, Premium 30%. O saldo aparece separado
   na aba Ganhos, com a regra explicada. Em demonstração é calculado
   sobre os pedidos pelo link já registrados; com o Supabase ligado é
   calculado no painel a partir do `office_summary` (vendas pelo link =
   vendas do resumo menos o kit) — o resumo do banco ainda não separa
   vendas pelo link das compras próprias, então a inclusão no banco está
   pendente.

Regras mantidas e cobertas por testes: kits R$ 299,99/799,99/1.099,99
(PV 299/799/1.099, desconto 20/30/50%), bônus fixo de indicação
R$ 50/200/500, unilevel 5/3/2% só sobre compras avulsas, liderança 1% a
partir de Líder, ativação mensal de 200 pontos e carreira
Iniciante/Vendedor/Líder/Estrela/Safira/Diamante Vivarth/Lenda.

## Tom persuasivo com números reais do plano (2026-12-09, só no clone local, sem publicar)

Sem copiar marca, textos, slogans, depoimentos ou imagens da Hinode —
só estrutura e ideias, com dados próprios da Vivarth. Tudo como
exemplo/estimativa a partir do plano, sem garantia de renda:

- **Seja Consultor — simulador de indicação**: no simulador, além da
  margem dos produtos, dá para escolher quantas pessoas indicar (padrão
  10) e com qual kit (padrão Premium): 10 diretos com kit Premium =
  10 × R$ 500,00 = **R$ 5.000,00 de bônus de indicação**. O bloco mostra
  ainda o exemplo de unilevel (5% no nível 1 sobre 1 Gold de R$ 119,99
  por direto/mês), de cashback por link (1%/20%/30% conforme o kit) e
  da liderança (1% a partir de Líder).
- **Escritório — “Seu potencial de ganhos”**: painel na Visão geral com
  os números reais do consultor (ganhos deste mês por revenda, indicação
  e unilevel; quantos diretos ele tem; cashback acumulado; liderança) e
  o exemplo do plano (10 diretos com Premium = R$ 5.000,00).
- **Próximo prêmio em destaque**: banner dourado no topo da Visão geral
  com o próximo nível, o prêmio e exatamente o que falta.
- **Selo do nível atual**: selo “★ Nível” bem visível no topo do
  Escritório, em todas as abas.
- **Ganhos deste mês**: novo cartão no resumo (“Ganhos deste mês”,
  somado do extrato do mês) — revenda, indicação e unilevel separados
  no painel de potencial.

Testes: `/tmp/vivarth-test/test-new5.js` (simulador de indicação,
painel de potencial, próximo prêmio, selo e ganhos do mês, com
regressão das 4 tarefas anteriores).

## Revisão geral (2026-12-09) — correções aplicadas (só no clone local, sem publicar)

Revisão geral do site com 25 correções, testadas com suíte jsdom
(`/tmp/vivarth-test/test.js`, 80 testes — sintaxe, status do cadastro,
simulador por kit, pesquisa Gold, âncora `#secGold`, rastreio, checkout
com CEP, combos colapsados, saque, revenda, categorias e regressão dos
fluxos de compra/cadastro/login/Escritório/Gold). Regras do Maicon
mantidas: hero da Seja Consultor intacto, cadastro sem travar a venda,
desconto por kit 20/30/50%, kits R$ 299,99/799,99/1.099,99, Gold
R$ 119,99 com pesquisa por número, perfume novo só em árabe (فن العيش),
link pequeno do Escritório Virtual no topo da loja e da Seja Consultor.
Comissão: bônus fixo de indicação (R$ 50/200/500) + unilevel 5/3/2%
só sobre compras avulsas + bônus de liderança de 1% das vendas da rede a
partir de Líder (calculado no painel do Escritório; o resumo do banco
ainda não inclui este bônus). Plano de carreira no modelo do plano
clássico de 2016, com nomes próprios da Vivarth: PP (pontos pessoais) e
PG (pontos de grupo) separados, 1 ponto = R$ 1,00. Níveis e requisitos
(PP/PG/linhas ativas): Iniciante 0; Vendedor 300 PP; Líder 1.099 PP;
Estrela 200 PP + 5.000 PG + 2 linhas; Safira 200 PP + 15.000 PG + 3
linhas; Diamante Vivarth 200 PP + 50.000 PG + 4 linhas; Lenda 600 PP +
100.000 PG + 6 linhas (corte do Lenda a confirmar). Ativação mensal
obrigatória: 200 PP no mês (R$ 200,00 em compras) para receber os bônus
daquele mês — o Escritório mostra “Ativação deste mês: X/200 pontos”
com barra de progresso e painel de metas (pontos e linhas que faltam,
próximo nível e prêmio). Premiações previstas por nível (plano inicial,
sem data/modelo garantido): Vendedor prêmio em dinheiro; Líder viagens;
Estrela iPhone; Safira relógio; Diamante Vivarth cruzeiro e relógios (Rolex);
Lenda carros (inclusive importado) e viagem de luxo.

1. Bloco "Acompanhe seu cadastro" recriado na `#/consultor`
   (`#statusBox`, `#statusCpf`, `#statusNasc`, `#statusNascWrap`,
   `#statusNote`, `onsubmit=checkStatus`), reutilizando
   `showStatus`/`checkStatus`/`progressHtml`.
2. "Fazer o cadastro grátis" virou "Fazer o cadastro", com a nota de
   que o kit é pago na etapa 2 (a partir de R$ 299,99).
3. Depoimentos: 3 cartões estáticos com "Vídeo em breve", sem play
   falso e sem navegação de carrossel. Nenhum vídeo inventado.
4. "Esqueci minha senha" na aba ID alterna para a aba E-mail e foca o
   campo de e-mail (recuperação por e-mail).
5. Área do Dono em demo: sem `OWNER_CODE` e sem ramo demo de
   `ownerLogin`/`renderOwner` — dono só via Supabase Auth +
   `my_is_admin`; em demo, mensagem honesta de que exige Supabase.
6. Link "Conhecer a linha →" do Gold (`#secGold`): `route()` não rola
   mais ao topo quando o hash é âncora de seção — usa `scrollIntoView`.
7. Busca não apaga mais a pesquisa Gold: `render()` não chama mais
   `goldTab()` sempre — só na troca de aba Masculino/Feminino.
8. Gold Nº 01/02: `goldShow()` aceita qualquer caminho de foto
   (fotos reais `02.jpeg`/`03.jpeg` do repositório); número sem foto
   continua "FOTO EM BREVE".
9. "Rastrear Pedido" consulta de verdade: localStorage
   (`vivarth_orders`, por `order_no`) e, com Supabase, tentativa
   honesta na tabela `orders` (o RLS só devolve pedidos do próprio
   comprador/consultor logado); se não achar, diz que não encontrou.
10. Checkout com campo CEP (obrigatório, 8 números), número do pedido
    em destaque na confirmação e próximo passo honesto (pagamento
    simulado). Frete continua "calculado na confirmação" — sem valor
    ou prazo inventado.
11. Simulador da Seja Consultor com seletor de kit (Básico 30% /
    Intermediário 40% / Premium 50%, padrão Intermediário) e nota de
    "estimativa".
12. Escritório: com o consultor ativo, os 3 combos ficam colapsados
    num cartão fino ("Combo X ativo — Y% de desconto · trocar
    combo ▾") e "Seu resumo" vem primeiro; os 3 cartões só aparecem
    para quem ainda não ativou.
13. Trilha de ativação sem "Dados": Cadastro → Combo → Ativo.
14. KPIs de saldo renomeados: "Total ganho", "Disponível para saque"
    e "Bloqueado (aguardando documento aprovado)", mesmos valores.
15. Pendências com rótulo independente por item (documento / rosto /
    endereço), usando `hasDoc`/`hasFace`.
16. Aba Ganhos com botão "Solicitar saque" só com documentos aprovados
    e saldo disponível > 0; o pedido fica registrado (localStorage no
    demo; sem tabela nova no Supabase) e a confirmação diz que o
    pagamento depende do dono, sem prometer prazo. Sem saldo ou sem
    documento aprovado, a tela explica por que o botão não aparece.
17. "Lucro de revenda" no demo calculado sobre o preço público ×
    desconto do kit (Gold Premium: margem R$ 60,00). O arredondamento
    de centavos em `br()` foi corrigido para meio-para-cima
    (R$ 119,99 × 50% = R$ 60,00, não R$ 59,99).
18. Loja: "Cuidados com o Cabelo" (sem produto) e "Outlet" (nenhum
    produto com preço antigo riscado) escondidos do menu; "Lançamentos"
    só com produtos compráveis; prateleira "Descontos Especiais"
    removida; "Para Você" só com produtos que têm foto e "VER TUDO →"
    levando a Todos; prateleira "LANÇAMENTOS" só com produtos
    compráveis.
19. Cupom VIVARTH10 bloqueia só se `vivarth_coupon_used` for
    verdadeiro (antes, qualquer pedido anterior no aparelho
    bloqueava).
20. Cadastro: patrocinador não encontrado neste aparelho (demo) não
    trava — aceita ID em formato válido, registra `sponsor_code` e
    marca "patrocinador não confirmado neste aparelho". No Supabase,
    continua valendo `sponsor_by_code`.
21. `payKitCurrent` sem cadastro mostra "Volte e conclua o cadastro
    antes de pagar" e leva a `#/consultor` (antes era retorno
    silencioso).
22. Links mortos de redes sociais (`href="#"`) removidos do rodapé da
    Seja Consultor — ficou só o WhatsApp, que existe.
23. Parcelas somam o preço exato: última parcela com o centavo de
    diferença (R$ 119,99 = 2× R$ 39,99 + R$ 40,01).
24. `renderOfficeSb()` preenche `#offLink` e `#offLink2` (aba Indicar
    não fica mais em branco no Supabase).
25. Limpezas: removido o `<h2>` duplicado em Ganhos ("Ganhos" +
    "Comissões") e o "Passo 1 de 2" fantasma em "Meu cadastro".

Pendente (fora desta etapa): login por ID no Supabase em outro
aparelho (precisa da RPC `email_by_code` — hoje o ID só resolve o
e-mail neste aparelho, via `vivarth_code_email`); gateway real de
pagamento; frete real; fotos/preços dos produtos sem foto/preço;
vídeos/depoimentos reais; CNPJ/endereço/redes sociais; regra de 50%
por indicação (decisão do Maicon).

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
