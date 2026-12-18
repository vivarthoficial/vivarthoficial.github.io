# LiveLoja

Aplicativo brasileiro de vendas só por live. Abre no celular igual aplicativo, em padrão de verdade: sem seguidores ou cobranças inventadas, com lives de vitrine só no feed para mostrar como vai ficar.
Endereço: https://vivarthoficial.github.io/liveloja/

- **Logo nova (14/12/2026):** "LIVE LOJA" amarelo no preto, com play no i,
  na entrada, no ícone da aba e no ícone do aplicativo (`icon.svg` +
  manifest), a partir do arquivo original enviado, sem recompressão.

- **Página de vender (14/12/2026):** tocar em **Vender** abre a folha
  "Você quer vender?" (vantagens honestas, **Perguntas frequentes** e
  **Começar**). O cadastro de vendedor tem 8 passos com barra de progresso:
  regras com aceite (comissão **a definir**, comprador paga o frete e a
  etiqueta sai pronta, honrar vendas, integridade, maior de idade/CNPJ),
  categoria em grade de cartões amarelos, subcategoria em pílulas, pessoa
  física ou empresa, faturamento mensal, horas de live por semana e
  endereço de coleta/devolução. Ao concluir, abre a tela de **parabéns
  com confetes caindo** ("Prepare-se para entrar ao vivo", sem bônus ou
  prêmio inventado) com os próximos passos clicáveis — criar a live,
  adicionar produtos à loja, convidar compradores (compartilha/copia o
  link) e entrar ao vivo — e depois cai na página Vender com o cadastro
  da loja pré-preenchido (nome e categoria). Quem já concluiu vai
  direto para Vender; dá para refazer pelo botão **Cadastro de vendedor**.
  Tudo salvo só neste aparelho nesta versão de teste.

- **Verificação de vendedores (14/12/2026):** o cadastro de vendedor
  ganhou o passo de **documentos** (8 passos): pessoa física informa
  nome, CPF e nascimento e envia foto da frente e do verso do RG/CNH e
  foto do rosto; empresa informa CNPJ e razão social, mais documento e
  rosto do dono. **Modo de teste ligado (`SF_MODO_TESTE=true`): qualquer
  dado escrito e qualquer foto passam** — dado fictício, CPF/CNPJ
  inválido, idade fora da regra, foto em qualquer formato ou nenhuma
  foto — para ver o fluxo inteiro (documentos, confetes e **Painel do
  dono** na aba Conta, com aprovar/recusar). Campos vazios ganham valores
  de teste e fotos faltando/ilegíveis ganham imagem de teste; o envio de
  teste fica só no aparelho (IndexedDB, com reserva local) e nunca vai
  para o banco de verdade. As validações reais (dígito do CPF/CNPJ,
  maior de idade, fotos obrigatórias, consentimento LGPD e Supabase Free
  com bucket privado + RLS em `supabase/verificacao-vendedores.sql`,
  passo a passo em `verificacao-passo-a-passo.md`) continuam prontas no
  código: para ligar a validação/antifraude de verdade, trocar
  `SF_MODO_TESTE` para `false` e conectar o banco com URL + chave anon
  (pública); nunca service_role nem senha no chat. Depois, com volume,
  entra a verificação automática (prova de vida + comparação facial).

## Live de verdade (novo)

A live agora funciona entre aparelhos de verdade, sem conta paga:

- **Vendedor:** aba **Vender** → escolher a loja (já cadastrada, com os
  produtos) → marcar quais produtos quer vender nesta live (1, 3, 10, 50 ou
  todos) → escolher câmera da frente ou de trás → **Abrir minha live DE
  VERDADE (câmera)** → permitir câmera e microfone. A live aparece
  **sozinha na tela inicial** de quem entrar na LiveLoja, em **Ao vivo
  agora** — sem código. Durante a live, a **bandeja de produtos** fica na
  tela: passar o dedo nela, tocar num produto ou usar as setinhas troca o
  produto em destaque na hora na tela de quem assiste. Só o vendedor vê o
  **painel de vendas** (assistindo, curtidas, produtos vendidos, quem
  comprou e total). Ao encerrar, a live some da grade automaticamente.
- **Comprador:** entra na LiveLoja e toca na live em **Ao vivo agora** na
  tela inicial. Vê o vídeo ao vivo, conversa
  no chat real, manda coração e compra em um toque sem sair da live (teste,
  nenhum valor é cobrado; a loja recebe o aviso do pedido na hora).
- **Como funciona sem custo:** vídeo por WebRTC direto entre os aparelhos
  (criptografado), com STUN gratuito e TURN público de teste para redes
  diferentes. Sinalização, lista de lives, chat e avisos por broker MQTT
  público gratuito (EMQX/HiveMQ), sem cadastro.
- **Reconexão automática:** se o vídeo cair, quem assiste reconecta
  sozinho (com espera crescente), sem precisar tocar em Reconectar; a
  sinalização espera os candidatos ICE e vai com QoS 1 para não se perder.
  Quando a live acaba ou some de vez, quem assistia volta sozinho para a
  tela inicial ou entra em outra live ao vivo, se houver.
- **Novidades:** cupom que a loja cadastra e envia na live (quem assiste
  toca, copia e já compra com ele), produto anterior comprável por 1
  minuto depois da troca, moderação de comentários (filtro de palavrão e
  bloquear quem comenta) e alerta de vendedor parado/em silêncio (a live
  encerra sozinha no 5º aviso).
- **Painel pós-live:** ao encerrar, o vendedor cai no **Resumo da sua
  live** na tela inicial (total vendido, produtos vendidos, compradores,
  tempo de live, pico de espectadores, curtidas e lista das vendas).
- **Vender melhor na live (referência TikTok Shop/Shopee/Whatnot):**
  ⚡ **oferta relâmpago** que o vendedor inicia (desconto e duração à
  escolha dele, relógio na tela de quem assiste, preço volta sozinho ao
  zerar); **estoque “restam X”** com barra (só quando a loja define o
  estoque — nada inventado) e **vendidos nesta live**; **prova social
  real** (“fulano comprou agora” no chat de quem assiste, só de compra de
  verdade); **pergunta fixada** 📌 no topo (vendedor toca no comentário);
  produtos **numerados #01, #02…** com **“A seguir”** para segurar quem
  entrou no meio; feed com selo de loja seguida, “a partir de” e
  “⚡ Oferta agora” nas lives de verdade.
- **Limites do teste:** canal público — qualquer pessoa que entrar pode assistir
  e falar no chat; não mostrar documentos/dados pessoais. Cada espectador é
  uma conexão separada com o celular da loja, então o teste vai melhor com
  poucas pessoas e, se possível, os dois aparelhos no mesmo Wi-Fi. Produção
  pede servidor próprio (sinalização + TURN), login e moderação.

## Estrutura

Tela de entrada (Google/Facebook/e-mail, sem login real nesta versão), país e
interesses, início com busca, categorias, lives de verdade em **Ao vivo agora** (aparecem e somem sozinhas, sem código) e grade de lives de
demonstração, lives agendadas, sala da live com chat, seguir loja, produto
fixado, comprar agora em um toque voltando para a live, leilão ao vivo de
demonstração com lances e cronômetro, loja dentro da live, vender (abrir live
de verdade), atividade com pedidos e avisos, e conta com endereço
pré-cadastrado. Menu de baixo: Início, Categorias, Vender, Atividade e Conta.

- Primeira loja: **Vivarth** (Viva Art R$ 189,90 · Body Splash R$ 129,99 · Linha Gold R$ 119,99).
- **Loja Teste — 100 produtos** de exemplo, para testar a escolha de
  produtos da live com catálogo grande. **Minha loja**: cadastro uma vez
  (nome, categoria e produtos), salvo neste aparelho nesta versão; quem já
  cadastrou não preenche tabelinha de novo para abrir live.
- Demais lojas são de demonstração, marcadas "EXEMPLO".
- Pagamento ainda **sem gateway real**: a tela de Pix/cartão e o leilão são de
  teste e nenhum valor é cobrado.
- Próximos passos: servidor próprio de live, gateway com retenção/liberação
  após envio, cadastro de lojas com CNPJ, etiqueta de envio, brindes ao vivo
  e publicação na Play Store.

## Correções de câmera e rolagem (14/12/2026)

- **Câmera:** o pedido de permissão sai direto no toque e vai simplificando
  (vídeo+áudio → vídeo menor → só vídeo → só voz). Se não abrir, aparece uma
  tela explicando o motivo real (permissão bloqueada, nenhuma câmera,
  câmera ocupada por outro app) com o passo a passo para liberar no cadeado
  da barra de endereço e botão **Tentar de novo**. Enquanto abre, os botões
  ficam desabilitados e aparece o aviso "Abrindo a câmera… toque em Permitir".
- **Rolagem:** a página interna agora rola de verdade no computador e no
  celular (correção do layout flexível) e a **barra de rolagem fica visível**
  no computador. No desktop o aplicativo fica numa coluna central um pouco
  mais larga; no celular, tela cheia igual aplicativo.

## Qualidade e enquadramento da câmera (14/12/2026, noite)

- **Sem zoom:** a causa do rosto gigante/borrado era o vídeo deitado
  (ex.: 1920×1080 ou 640×480) sendo ampliado com `object-fit:cover` para
  preencher a tela em pé, cortando a maior parte da imagem. Agora, se
  preencher cortaria mais de ~14%, a live mostra a **pessoa inteira**
  (`contain`) com o fundo desfocado atrás; vídeo em pé 9:16 continua em
  tela cheia. Botão **🖼️ Ver inteiro / ⛶ Tela cheia** na live troca na mão.
- **Captura:** pede até 1440×2560 (depois 1080×1920 e 720×1280) com
  `resizeMode:'none'` para o navegador não recortar o sensor (recorte =
  zoom digital); se o aparelho só entrega vídeo largo em HD, aceita esse.
  Compara o que cada tentativa entregou e fica com a melhor. Liga foco,
  exposição e balanço de branco contínuos e volta o **zoom para o mínimo**
  quando o aparelho permite. A resolução real aparece no aviso da live
  (ex.: "📹 1920×1080 · 30fps").
- **Transmissão:** bitrate de vídeo até **8 Mbps** (conforme a resolução) a 30fps, sem reduzir a
  resolução (`maintain-resolution`), prioridade alta e codec moderno
  (H264/VP9) quando disponível — antes o WebRTC começava com bitrate
  baixo e a imagem chegava borrada para quem assiste.

## Compra na live: saldo, Pix e cartão (14/12/2026, noite)

- **Produto e comentários sempre visíveis:** o cartão do produto em destaque
  fica fixo embaixo e os comentários (com fundo escuro atrás do texto) ficam
  logo acima dele, acompanhando a altura do cartão — inclusive quando a
  bandeja de produtos está aberta.
- **Conta do comprador pronta:** nome, e-mail, WhatsApp e endereço
  pré-cadastrados na aba **Conta**, com **forma de pagamento preferida**
  (saldo, Pix ou cartão) e **saldo reservado LiveLoja** (de teste nesta
  versão: botões +R$ 50/100/200, sem dinheiro de verdade).
- **Pagamento em folha sobre a live:** ao tocar em Comprar, a folha sobe
  sobre a live, que continua rodando minimizada no topo, com os últimos
  comentários visíveis acima da folha. Formas de pagar: **saldo** (um toque,
  debita e mostra o restante; se faltar, dá para adicionar saldo de teste
  ali mesmo), **Pix copia e cola** (código de teste com botão Copiar, para
  pagar no app do banco e voltar) e **cartão** (digitado só na hora, com
  validação de formato; o número **nunca é guardado**, nem neste aparelho).
  Ao confirmar, a folha fecha e a pessoa volta para a live, com o aviso da
  compra no chat e o pedido em Atividade.

## Tela da live limpa (14/12/2026, noite)

- **Um produto só em destaque por vez**, com foto (ou símbolo) e valor, em
  cartão compacto no canto inferior. Ao trocar (setinhas ‹ › ou passar o
  dedo no cartão), o anterior sai e entra o próximo — sem bandeja de
  produtos enchendo a tela e sem avisos repetidos de "agora em destaque"
  no chat. Botão **↺** recomeça a lista do primeiro produto (para lives
  longas) e **＋ Produtos** adiciona ou tira produtos já cadastrados na
  loja durante a live, sem encerrar; quem assiste vê a troca na hora.
- **Comentários subindo** à esquerda, sem caixas, com os mais antigos
  desbotando — igual live de aplicativo, sem cobrir quem apresenta.
- **Tela limpa para o vendedor se ver:** controles da live viraram
  ícones redondos pequenos na lateral (câmera frente/trás, microfone,
  painel, enquadramento, enviar link, encerrar). O painel de vendas fica
  fechado; um selo discreto mostra assistindo · vendidos · total · tempo
  de live, e tocar nele abre o painel completo (compradores, curtidas,
  câmera).
- **Loja com nome, logo e produtos:** no cadastro da loja dá para enviar
  a **logo** (foto) ou escolher um símbolo, e cada produto pode ter
  **foto** — logo e foto aparecem na live e para quem assiste.
- **Câmera:** vídeo 3:4 (ex.: 1088×1440) agora preenche a tela em vez de
  ficar com faixas desfocadas lavadas; pede primeiro o formato 9:16,
  compensa a exposição e aplica contraste/saturação leves para a imagem
  não ficar lavada. Botão 🖼️/⛶ alterna ver inteiro / tela cheia.

## Interface parecida com a referência (14/12/2026, noite)

- **Tela inicial compacta e profissional:** busca arredondada pequena em
  cima ("Pesquisar", sem texto cortado), ícones desenhados de mensagens,
  avisos (com pontinho) e brindes (caixinha no círculo amarelo, no mesmo
  peso dos outros ícones); categorias em **pílulas pequenas só com texto**
  (sem emoji colorido) que deslizam para o lado (Para você, Seguindo,
  categorias e "Ver todas ›", selecionada em branco) — nada de cartões
  grandes ocupando a tela. Grade de lives em 2 colunas com loja acima da
  foto, selo vermelho de espectadores com barrinhas desenhadas, título em
  caixa alta alinhado em duas linhas, categoria e preço, e menu embaixo
  Início · Categorias · Vender · Atividade · Conta, com ícones de contorno
  uniformes (mesmo tamanho e traço).
- **Tela de quem assiste:** loja e botão **Seguir** amarelo em cima,
  espectadores em selo vermelho no canto superior, comentários subindo à
  esquerda com foto inicial e nome, campo "Diga alguma coisa…" acima do
  produto, produto embaixo sobre a live com foto, nome, preço à direita e
  botão grande amarelo **Comprar agora »**, e botões laterais
  (curtir, Compartilhar, Carteira e Loja). A **Carteira** abre o saldo
  reservado de teste sem sair da live. Cupom enviado aparece como cartão
  no canto superior direito.
- Logo LiveLoja e cores **preto/amarelo** mantidos; nenhuma marca, texto
  ou imagem do aplicativo de referência foi copiada.
- **Logo fixa na tela principal:** a logo nova (amarela no preto) fica
  pequenininha e fixa ao lado do campo de pesquisar, sempre visível
  (a barra do topo acompanha a rolagem). **Tocar na logo** volta ao
  início, limpa a busca e atualiza as lives, igual puxar para recarregar.

## Logo transparente e puxar que recarrega de verdade (14/12/2026, noite)

- **Logo do topo recortada, sem quadrado:** a logo que o Maicon mandou
  recortada (fundo transparente) fica menorzinha e fixa ao lado do
  pesquisar, sem quadrado nem redondinho em volta — só as letras
  amarelas sobre o preto. Tocar nela recarrega.
- **Puxar para baixo atualiza tudo:** na tela inicial, puxar e soltar
  recarrega a página de verdade, buscando a versão nova no servidor
  (marca de tempo no endereço fura o cache do celular), igual ao site
  da Vivarth — nada de tela antiga guardada. Ao voltar, avisa
  "Lives atualizadas".

## Afiliado, indicação, busca, favoritos e um toque (15/12/2026)

Visão fechada pelo Maicon, tudo em modo de teste sem travas:

- **Afiliado sem estoque e sem seguidores:** em Conta, em Vender ou na
  folha de vender, "Ser afiliado" abre o catálogo de produtos das lojas
  que aceitam afiliados, com a **comissão visível em % e em reais por
  venda**. Para cada produto a pessoa escolhe **"tenho o produto"**
  (selo "Produto na mão") ou **"não tenho"** (as imagens do produto
  passam na tela durante a live enquanto ela fala, selo "Apresentação
  pela loja", sem fingir que testou). Dá para abrir a live de afiliado
  de teste ou com câmera de verdade; quem assiste vê o selo de
  publicidade/comissão e "vendido e enviado por: loja". A comissão de
  teste acumula na área do afiliado.
- **Loja escolhe:** em Vender, "Afiliados da minha loja" liga/desliga
  afiliados e escolhe a taxa entre opções pré-programadas
  (5%, 10%, 15%, 20%, 25%, 30%). A maior parte da venda fica com a loja.
- **Link de indicação:** em Conta, "Indique e ganhe" gera o link
  pessoal (`?ref=CODIGO`); quem entra por ele e compra gera **5% de
  teste** para quem indicou, visível na compra e no card de ganhos.
  Compartilhar live já leva o código de indicação junto.
- **Busca/feed sem perder venda:** a busca acha por nome, tipo,
  tamanho/variações e palavras (relógio, roupa, tênis 34...). Na tela
  inicial, **"Lojas para comprar" mostra quem está em live primeiro** e
  depois as lojas fora de live, com acesso à loja para comprar fora da
  live. Cadastro de produto completo: tipo, tamanho/variações,
  descrição/palavras de busca e foto boa com **fundo branco** (a foto
  enviada é montada em fundo branco quadrado).
- **Favoritos:** coraçãozinho no produto da live, nos cards e na loja;
  salva em Atividade → "Meus favoritos" para comprar depois.
- **Compra em um toque:** endereço/dados pré-salvos (de teste, editáveis
  quando ainda não há cadastro), **Pix copia e cola + QR Code de
  teste**, **cartão salvo de teste** (só últimos 4 dígitos) para pagar
  sem digitar de novo, live continuando minimizada atrás durante o
  pagamento e **passar o dedo para cima/baixo pula de live**.
- Testes automatizados com o código real da página (jsdom): 33/33
  verificações passaram. Câmera, gesto no celular e conexão entre
  aparelhos reais só se confirmam no aparelho do Maicon.

## Modelo de afiliado detalhado (15/12/2026)

- **Live do afiliado igual à live de loja, mostrando o rosto:** com
  câmera, o rosto aparece na tela toda; sem o produto na mão, a
  **foto do produto passa numa janelinha visível** (sem ser grande) no
  canto da tela, com nome, preço e "vendido e enviado por: loja". Se a
  loja cadastrar **vídeo do produto** (link .mp4 no cadastro do
  produto), o vídeo passa na janelinha. Junto vão as **notas/pontos de
  fala** cadastrados pela loja (ex.: notas olfativas) para a pessoa
  falar do produto. Selo de afiliado/comissão (publicidade) visível.
  Live de exemplo "Ana apresenta" mostra o modelo pronto na grade.
- **Comissão baixa definida:** a loja escolhe 5/8/10/12/15%
  (pré-programada), a **maior parte fica com a loja** e a plataforma
  tira **5% de teste** para sobreviver. A divisão de cada venda aparece
  no catálogo do afiliado, na configuração da loja e na tela de
  compra. **Sem limite de horas de live** — fonte de renda por venda,
  sem promessa de ganho garantido. Percentuais são de teste, a fechar
  antes do lançamento.
- **Perfil/feed do afiliado:** foto, bio, seguidores (botão Seguir
  apresentador na live e no perfil), links de redes sociais
  (Instagram, TikTok, YouTube, WhatsApp), lojas e produtos que
  representa — pode ser afiliado de muitas lojas. Clicar numa loja
  abre o perfil da loja. Editar em Conta → "Meu perfil de afiliado".
- **Perfil/feed de cada loja:** logo, bio, seguidores, redes sociais,
  status em live/fora de live, afiliados que representam a loja
  (clicáveis), feed de produtos com comprar/favoritar e chamada para
  vender como afiliado.
- **Tudo rastreado:** cada compra gera registro visível em
  Atividade → "Registro rastreado de vendas": pedido, loja, afiliado,
  código de indicação, forma de pagamento e a divisão do dinheiro
  (loja/afiliado/plataforma/indicação), com status aguardando
  envio/entrega. Nesta fase fica **neste aparelho (teste)**; a
  estrutura pronta para o banco está em
  `supabase/rastreio-vendas.sql` (perfis de afiliado, seguidores,
  configurações e `sales_ledger` com RLS — escrita só pelo backend
  depois do pagamento confirmado, nunca pela página pública).
- Testes automatizados com o código real da página (jsdom): 31/31
  verificações do modelo de afiliado passaram (divisão, rosto+PiP,
  vídeo, seguir apresentador/loja, perfis, registro). Câmera real e
  conexão entre aparelhos só se confirmam no aparelho do Maicon.

## Três cadastros: comprador, loja e afiliado (15/12/2026)

Em **Conta → "Meus três cadastros"** ficam os três, lado a lado, com o
status de cada um. Modo de teste: qualquer dado/foto passa — ou nenhum.

1. **Comprador:** cadastro normal com nome, e-mail, WhatsApp, endereço
   de entrega, **foto do documento RG/CNH ou PDF do documento digital**
   (para quem só tem o digital) e **foto do rosto**. Aprovado, já pode
   comprar e ganha o selo "comprador verificado". Nesta fase o arquivo
   **não fica guardado no aparelho** — só o registro do envio; na versão
   final vai para o banco privado com conferência documento × rosto.
2. **Loja:** escolhe **pessoa física (CPF) ou empresa (CNPJ)**,
   informa o documento, **o que a loja vende**, logo/foto, descrição,
   categoria e cadastra **todos os produtos** uma vez.
3. **Afiliado:** cadastro **separado**, com feed/perfil próprio (foto,
   seguidores, redes, lojas que representa). Para vender um produto,
   ele **pede autorização à loja**; quem **aprova ou recusa é a loja**
   (em Vender → "Afiliados da minha loja" → Pedidos de afiliados), não
   a plataforma. A LiveLoja só mostra à loja o **selo de documentos
   conferidos** do afiliado. Produto pendente/recusado **não entra na
   live nem no feed**; aprovado, entra. Nesta versão de teste o pedido
   feito neste aparelho aparece na tela da loja para testar
   aprovar/recusar; no lançamento isso roda no banco, entre aparelhos.

### Pesquisa: existe aplicativo no mundo abrangendo tudo isso?

Pesquisado em 15/12/2026 (TikTok Shop, Shopee Live, Mercado Livre
Live, Kwai Shop, Amazon Live, YouTube Shopping, Whatnot, eBay
Live/Poshmark e Douyin/Taobao): **a combinação completa, exatamente
assim, não foi encontrada em nenhuma plataforma.** As peças existem
separadas — TikTok Shop tem afiliado sem estoque em live com controle
do lojista (colaborações abertas com aprovação e direcionadas), mas no
Brasil loja é só CNPJ e o comprador não verifica documento + selfie;
Shopee/Mercado Livre têm loja CPF/CNPJ e afiliado em live, mas sem
autorização por produto nem comprador verificado; Whatnot é app só de
live, mas vende estoque próprio, sem afiliado apresentador. O mais
próximo no mundo é Douyin/Taobao (China), dentro de ecossistemas
gigantes com identidade real regulada. **Conclusão:** a brecha é a
combinação — todos os lados verificados (inclusive o comprador), loja
PF e CNPJ, afiliado sem estoque como apresentador independente com
**autorização prévia da loja por produto**, selo visível de documentos
conferidos e app brasileiro pensado só para live. É brecha de
recombinação/confiança, copiável pelos grandes — o diferencial tem de
ser confiança verificada + autorização da loja + simplicidade, cuidando
para o cadastro do comprador não ficar pesado a ponto de travar a
compra (LGPD/biometria entram no desenho final).

## Regras de confiança: retenção, avaliação, prova de envio e punição (15/12/2026)

Regras fechadas pelo Maicon, visíveis no app em **Atividade → "Compra
protegida"** (comprador) e **Vender → "Envios, prova e recebimento"**
(loja/afiliado), com linha do tempo e prazos de cada pedido. Modo de
teste: nada trava, nenhum dinheiro de verdade, botões "passar 48h/7
dias" simulam os prazos e há um pedido **EXEMPLO** para testar tudo.

1. **Todo cadastro com documento + foto do rosto** — comprador, loja e
   afiliado; se for CNPJ, a foto é do **dono/representante**.
2. **Pagamento só no mesmo titular:** conta/Pix no nome da pessoa ou do
   CNPJ do cadastro, nunca de terceiro (em Vender → "Recebimento no seu
   nome"; no teste a chave fica só mascarada no aparelho).
3. **Dinheiro retido:** a LiveLoja guarda o valor. Loja posta em até
   **2 dias úteis**; cliente tem **48 horas** depois da entrega para
   avaliar com **foto, estrelinhas e descrição** (igual à Shopee); sem
   avaliação em 48h, conta como **entregue e tudo certo**, com aviso ao
   vendedor. **Vendedor e afiliado recebem 7 dias depois da entrega
   confirmada.**
4. **Loja obrigada a enviar** também o que o afiliado vendeu. Não
   enviou no prazo: **punição progressiva** — 1ª vez advertência, 2ª
   menor alcance nas buscas/lives, 3ª suspensão de 7 dias, repetindo
   suspensão de 30 dias e revisão. O afiliado não trabalha de graça: a
   comissão fica registrada/protegida e o cliente é reembolsado se o
   produto não for enviado.
5. **Prova de envio:** ao vender, a loja tira **foto** ou grava
   **vídeo curto (~30s)** embalando/enviando o produto. Fica salvo no
   banco da LiveLoja e no **histórico de envios da loja** (Vender), como
   prova contra "não recebi" ou produto trocado. Nesta fase as provas
   ficam no aparelho (IndexedDB, com prévia de foto/vídeo); a estrutura
   do banco está em `supabase/confianca-pedidos.sql` (pedidos com
   prazos, bucket **privado** `provas-envio`, avaliações, conta de
   recebimento do mesmo titular e punições, tudo com RLS e escrita só
   pelo backend depois do pagamento confirmado pelo gateway).


## Padrão de verdade e o que falta ligar (15/12/2026)

- Interface sem selos ou textos de "teste/exemplo/demonstração".
  Nas telas de verdade só aparecem a Vivarth (produtos e preços
  reais), a loja cadastrada pelo usuário, lives reais abertas no
  aparelho e lives agendadas pelo usuário. Nada de seguidor ou
  venda inventada. Exceção pedida pelo Maicon: lives de vitrine
  rolando no feed, isoladas do resto (ver seção própria abaixo).
- **Botão voltar do celular:** fecha folha/cadastro, sai da live,
  volta ao início e só sai do aplicativo na tela inicial. Quem está
  ao vivo recebe aviso antes de encerrar sem querer.
- **Agenda, lembretes e roteiro:** em Vender, agendar a próxima live
  (aparece em "Começando em breve", com lembrete salvo em Atividade)
  e roteiro em blocos — abertura, mostrar o produto, perguntas,
  oferta verdadeira e fechamento com próximo horário.
- **Cadastro com validação:** comprador precisa nome, e-mail, WhatsApp,
  endereço, CEP, documento (foto ou PDF) e foto do rosto; fica
  "em conferência". Vendedor com validação de CPF/CNPJ, maioridade,
  fotos e consentimento. Selo verificado só depois de aprovação.
- **Checkout honesto:** sem Pix, QR, cartão ou saldo fictício. O pedido
  é registrado como "aguardando ativação do pagamento" e nenhum valor
  é cobrado até o gateway oficial entrar.
- **Falta ligar para virar verdade completa:**
  1. Banco central (Supabase): contas, lojas, produtos, pedidos,
     documentos/fotos em bucket privado, aprovações, agenda,
     lembretes, seguidores, registro de vendas e provas de envio
     entre aparelhos. SQLs prontos em `supabase/`.
  2. Gateway com split/escrow: Pix e cartão, retenção, liberação
     7 dias após a entrega confirmada, reembolso, chargeback,
     comissão de afiliado/indicação e pagamento só no mesmo titular.
  3. Login real (e-mail/Google/Facebook) e verificação automática
     de identidade (prova de vida + comparação facial) quando houver
     volume; até lá, conferência manual no Painel do dono.
  4. Servidor próprio de live (sinalização/TURN), moderação e
     notificações; etiqueta de envio com parceiro; domínio próprio;
     Play Store e depois Apple.
  5. Percentuais finais (afiliado, plataforma, indicação) e termos
     jurídicos antes de abrir para o público.

## Abertura animada e categorias com imagens próprias (15/12/2026)

- Ao abrir, animação rápida: fundo amarelo, produtos voando/aparecendo
  ao redor e a logo LiveLoja surgindo no centro; depois entra no
  aplicativo. Toque pula a animação e ela não repete ao recarregar na
  mesma sessão, para não travar quem volta.
- Categorias em português (30), em grade de cartões claros com imagem
  do produto, nome da categoria e espectadores somente quando houver
  live de verdade naquela categoria (sem número inventado; sem live,
  mostra "Sem live agora").
- As imagens das categorias são ilustrações próprias da LiveLoja,
  desenhadas em SVG num padrão único (produto central, sombra suave,
  cores vivas) — sem emoji e sem copiar imagens de outro aplicativo.
  O mesmo padrão aparece na grade de categorias, no carrossel da folha
  "Você quer vender?", no cadastro de vendedor e nos interesses.

## Lives de vitrine no feed (15/12/2026)

- A pedido do Maicon, o feed volta a ter lives rolando, para sempre
  dar a ideia de como vai ficar de verdade: 8 lives de vitrine
  (beleza, tênis, casa, relógios, games, moda, pet e joias), com
  capas e produtos no padrão novo de imagens próprias, sem emoji.
- Tocar numa live de vitrine abre a sala da live com produto em
  destaque, chat de boas-vindas e perfil da loja de vitrine.
- Isolamento: as lojas de vitrine não entram em "Lojas para
  comprar", em Vender nem no catálogo de afiliados; não têm
  contagem inventada de espectadores (só o selo "AO VIVO") e não
  registram pedido — tocar em Comprar avisa que as vendas abrem
  junto com o pagamento oficial. O resto segue em padrão de
  verdade, sem "teste/exemplo" escrito nas outras telas.

## Imagens 3D quase realistas das categorias (15/12/2026)

- A pedido do Maicon (vídeo de referência), as ilustrações em SVG
  saíram e entraram **produtos 3D quase realistas**, gerados num
  padrão só: fundo transparente, produto central, luz de estúdio e
  sombra suave — sem emoji e sem copiar imagens de outro aplicativo.
- São as 30 categorias, em `catimg.js` (WebP embutido, ~550 KB),
  carregado antes do script principal. O mesmo padrão aparece nos
  quadradinhos amarelos do carrossel da folha "Você quer vender?",
  na grade de categorias, no cadastro de vendedor, nos interesses,
  na animação de abertura e nas capas/produtos das lives do feed.
- Fontes guardadas localmente em `catgrid-src/` (grades geradas) e
  `catimg/` (recortes individuais), para reaproveitar em categorias
  futuras (já há perfume e suplemento recortados de reserva).

## Conta no padrão dos prints (15/12/2026)

- A aba Conta ficou bem parecida com os prints de referência que o
  Maicon mandou, em português do Brasil e nas cores preto/amarelo da
  LiveLoja, sem copiar marca/textos e sem os dados pessoais do print:
  topo com foto/inicial, nome e botão "Ver perfil" (abre o perfil de
  afiliado); seção Conta com dois cartões — "Convites e crédito" com
  o total ganho de indicação e "Minhas recompensas / Ver cupões" — e
  lista com ícone em círculo e setinha: Estado da conta, Pagamentos
  e envios, Cartões-presente, Endereços, Notificações, Controles da
  conta, Alterar e-mail, Alterar número de telefone, Alterar senha,
  Chave de acesso e Preferências; seção "Ajuda e informações legais"
  (Fale conosco, Denúncias, Política de privacidade, Termos e
  condições, Perguntas frequentes) e botão Sair no fim.
- Cada item está ligado ao que já existe: convites levam à indicação,
  recompensas mostram os cupões cadastrados nas lojas, estado da
  conta e controles levam aos três cadastros/afiliado/lojas seguidas,
  endereços aos dados de entrega, notificações salvam as preferências
  de avisos (push chega com o aplicativo nas lojas), alterar
  e-mail/telefone e preferências salvam de verdade neste aparelho.
- Honesto o que ainda não funciona: cartões-presente, alterar senha
  e chave de acesso chegam com o pagamento/login oficiais; canal de
  suporte e denúncia formal abrem no lançamento; privacidade e
  termos mostram o resumo das regras, com texto jurídico final antes
  da abertura para o público.

## Loja e Afiliado: controle total e métricas (15/12/2026)

- Na Conta entraram os painéis "Minha loja — controle e métricas" e
  "Afiliado — controle e métricas" (o da loja também aparece no topo
  de Vender; o do afiliado também abre na aba Ser afiliado), cada um
  com botões de controle (abrir live, editar, produtos, afiliados,
  cupões, perfil, registro) e métricas dos últimos 30 dias: o que
  vendeu, o que ainda não vendeu, produto que mais vende e melhores
  horários/dia de venda (das vendas reais do registro rastreado, sem
  número inventado; sem venda, diz que aparece depois das primeiras).
- Horas de live registradas de verdade: ao abrir a live (loja ou
  afiliado, com câmera ou na live de afiliado) a sessão é gravada e
  ao encerrar é fechada com duração, vendas, pico e curtidas. O
  painel mostra horas da semana (zera toda segunda-feira) e o total
  de 30 dias, com a quantidade de lives. Nesta fase fica neste
  aparelho (`liveloja-live-sessoes`); no lançamento, no banco.
- Afiliado também tem o controle dos pedidos de afiliação: para
  quantas empresas pediu, quantas aprovaram, quantos aguardam e
  quantos foram recusados, empresa por empresa, além de comissões
  de 30 dias, produto que mais vende e melhores horários.

## Correções da conferência visual (15/12/2026)

- **Aba Conta refeita no layout**: a lista "Conta" e a seção "Ajuda e
  informações legais" tinham virado faixa horizontal fixa no rodapé,
  porque o CSS genérico do menu inferior (`nav`) pegava também as
  listas da Conta. O menu inferior foi escopado para `#nav` e as
  listas voltaram a ser verticais, na ordem dos prints, rolando com a
  página, com setinhas visíveis e botão Sair alcançável no fim.
- **Abertura animada em toda abertura**: antes ela só aparecia uma
  vez por sessão; agora aparece sempre que o aplicativo abre (fundo
  amarelo, produtos 3D voando, logo no centro), rápida e com toque
  para pular, sem travar quem volta.
- **Folha "Você quer vender?"** abre no topo, mostrando o carrossel
  de categorias inteiro (a rolagem da folha é zerada ao abrir).
- **Ícones desenhados** no lugar de emoji nos títulos de seção,
  linhas de menu (Favoritos, pedidos, afiliado etc.), botões
  laterais da live, benefícios da folha de vender e entrada por
  e-mail.
- **Live**: selo AO VIVO desceu para baixo do cabeçalho, sem cobrir
  a legenda/título (que agora mostra até duas linhas); título do
  cartão no feed também ganhou uma terceira linha.
- **Carteira**: texto "junto com o pagamento oficial" com espaço
  garantido; aviso temporário (toast) foi para o topo, longe do
  preço do produto em destaque.
- **Colar ponto de luz** ganhou imagem 3D própria de colar (antes
  usava a imagem do anel da categoria Joias), em `catimg.js`
  (chave `colar`, fonte em `catimg/colar.webp`).

## Patrocinado: loja na frente (15/12/2026)

- A loja pode pagar para ficar na frente, como nas outras
  plataformas: primeiro no feed de lives, na busca, nas
  categorias e em "Lojas para comprar", sempre com o selo claro
  **"Patrocinado"** no cartão (nunca escondido).
- Planos em estrutura editável, **valores a definir pelo dono**
  (nenhum preço inventado): Essencial (loja na frente na busca,
  categorias e lojas), Destaque (live na frente no feed, busca e
  categoria) e Topo total (loja e live na frente em tudo), por
  1, 3, 7 ou 30 dias. O valor de cada plano é editável na tela
  de impulsionamento e fica salvo neste aparelho.
- Controle no painel da loja (Conta e Vender): impulsionar
  loja/live, período, tempo restante, resultado (vezes visto,
  toques e vendas desde o início), pausar (tempo guardado),
  retomar, encerrar e histórico.
- Honesto: a cobrança entra junto com o pagamento oficial.
  Até lá, ativar mostra a loja na frente com o selo e nenhum
  valor é cobrado. Estrutura do banco pronta em
  `supabase/patrocinio.sql` (planos, campanhas, leitura pública
  só dos ativos para ordenar e mostrar o selo, escrita só pelo
  backend após pagamento confirmado).

## Revisão completa de todas as partes (15/12/2026)

- Conferência fluxo a fluxo (abertura, início/feed, categorias,
  vender, folha de vender, cadastro de vendedor, loja, afiliado,
  conta, atividade, live, compra, favoritos, busca, patrocinado,
  métricas e voltar/rolagem/puxar para atualizar) com simulação
  automatizada do código real da página.
- **Checklist antes de entrar ao vivo** em Vender, com progresso e
  itens salvos neste aparelho: luz de frente, celular firme,
  produtos e preço conferidos, oferta/cupom prontos, chat
  acompanhado (segundo aparelho ou ajudante) e roteiro de repetir
  produto, preço e próximo horário — práticas dos aplicativos de
  referência, sem copiar marca, textos ou imagens.
- **Busca** com botão de limpar e **buscas recentes** em chips
  (salvas neste aparelho), Enter guarda a busca.
- **Padrão profissional:** avisos (toast) sem emoji, botões e notas
  de Vender sem emoji decorativo, descrição do aplicativo
  (manifest) sem "versão de teste" e textos de prova de envio sem
  "(teste: ...)".
- **Acessibilidade e desempenho:** foco visível no teclado,
  `aria-live` nos avisos, folha como diálogo, aba atual do menu
  anunciada (`aria-current`), respeito a "reduzir movimento" e
  imagens de categoria com carregamento preguiçoso.

## Contagem de 1 minuto e aviso para seguidores (15/12/2026)

- Ao tocar para fazer a live (loja ou afiliado, com ou sem câmera),
  a sala já nasce pública em **contagem de 1 minuto**: aparece no
  feed, na busca e na categoria como **"começa em 1 minuto"**, com
  os segundos piscando no cartão (1:00, 0:50, 0:49... 0:10, 0:09,
  0:08) e quantas pessoas já estão esperando.
- O público já entra na sala durante a contagem, vê o apresentador
  se preparando, pode seguir a loja e conversar no chat. A compra
  só abre quando a contagem zera; o microfone do apresentador
  também só abre no zero. Dá para cancelar a contagem antes de abrir.
- Ao zerar, a live abre sozinha para todo mundo, o tempo de live e
  as métricas começam a contar dali (o minuto de preparação não
  conta como tempo ao vivo) e quem **segue ou favoritou a loja**
  (ou segue o apresentador afiliado) recebe o aviso **"a live
  começou"**: dentro do aplicativo, em Atividade com botão
  "Assistir agora", pontinho no sininho e notificação do navegador
  quando a pessoa permite. O aviso dispara uma vez só por live.
- Honesto: notificação com o aplicativo totalmente fechado (push)
  depende do backend e do aplicativo nas lojas; nesta versão web,
  o aviso chega com a LiveLoja aberta no navegador/aparelho.

## Corações por toque duplo e ranking das lives (15/12/2026)

- Quem assiste toca **duas vezes em qualquer lugar da tela da
  live** e envia corações subindo; pode tocar várias vezes
  seguidas, cada toque duplo conta 1 curtida e o botão de coração
  continua valendo. Corações de quem assiste aparecem também para
  o apresentador e para os outros espectadores. O apresentador não
  infla a própria live. Dica na tela na primeira entrada.
- **Ranking das lives** no feed, na busca e na categoria, feito
  para escalar com 10, 100 ou 1.000 lives ao mesmo tempo:
  1. **Patrocinadas primeiro**, sempre com o selo "Patrocinado";
     entre elas, quem investiu mais em publicidade fica no topo
     (R$ 10.000 na frente de R$ 1.000, que fica na frente de
     R$ 100; sem valor definido, vale o plano Topo > Destaque).
  2. Depois, as de **maior engajamento**: espectadores x10 +
     comentários x6 + corações x1.
  3. Desempate: **mais seguidores**; depois, live mais recente.
  As três primeiras ganham selo "1º/2º/3º no ranking" no cartão,
  e passar o dedo para pular de live segue a mesma ordem.
- A live anuncia comentários, seguidores e patrocinado junto do
  anúncio, para o ranking valer igual na tela de todo mundo.
  Honesto: no lançamento, o placar deve ser calculado no servidor
  (banco), com limite anti-spam de corações por pessoa; aqui ele
  já roda igual no aparelho, com os números anunciados pela live.

## Auditoria e melhorias (15/12/2026)

- Conferência parte por parte: entrada, início/feed, busca,
  categorias, live, contagem, corações/ranking, compra, vender,
  cadastros, afiliado, conta, atividade, favoritos, patrocinado e
  métricas. Sintaxe do JavaScript e das imagens conferida, lógica
  pura testada em Node e página servida localmente com resposta 200
  para página, imagens e manifest.
- **Entrada honesta:** saíram os botões que fingiam login com
  Google/Facebook antes das contas oficiais existirem; agora são
  "Criar conta grátis", "Conhecer as lives" e "Entrar com e-mail",
  com Termos e Privacidade clicáveis abrindo o resumo legal.
- **Mais rápido no celular:** imagens 3D das categorias otimizadas
  de 582 KB para 435 KB (`catimg.js` versionado para furar cache) e
  MQTT carregando sob demanda, com versão fixa e reserva, sem
  bloquear a primeira tela.
- **Não quebra fácil:** salvar no aparelho não derruba o fluxo se o
  armazenamento encher, preço inválido não quebra a tela, listas
  salvas corrompidas são descartadas com segurança e foto gigante
  ou que não é imagem é recusada com aviso.
- **Acessibilidade e toque:** campos com rótulo associado e
  autocomplete, foco visível na busca, Escape fecha camadas no
  computador, foco entra na folha e volta ao fechar, alvos de toque
  maiores, contraste do botão principal reforçado, respiro inferior
  com safe-area e fonte dos campos em 16 px para o iPhone não dar
  zoom sozinho.
- **Textos no padrão de verdade:** selos vazios não aparecem mais,
  chamada de afiliado diz "comissão por venda confirmada, sem ganho
  garantido" e a compra protegida é descrita como operação oficial,
  sem fingir pagamento já ativo. Pix fictício antigo foi neutralizado
  para nunca voltar a ser gerado.
- **PWA/compartilhamento:** manifest completo em pt-BR e metadados
  de compartilhamento; domínio canônico e imagem absoluta ficam para
  quando o domínio próprio existir. Sem service worker por enquanto,
  para ninguém ficar preso em versão velha.
- Continua pendente do dono/backend, sem fingir: ligar Supabase,
  gateway com split/escrow, login oficial, push com app fechado,
  servidor de live em escala e percentuais finais.

### Auditoria funcional — correções de segurança e confiança (15/12/2026)

Segunda auditoria (fluxos JavaScript) aplicada no mesmo dia:

- **XSS fechado:** imagens remotas (produto, logo, foto do afiliado) agora passam por escape em todo `src` e validação estrita de data URL (png/jpeg/webp/gif em base64). Payload com `onerror` é recusado.
- **Forja pelo diretório público:** live remota não pode usar os IDs reservados (`vivarth`, `minha-loja`, `vitrine-*`) — vira "live externa" e não substitui a loja local. Números remotos (espectadores, curtidas, comentários, seguidores) têm teto. Patrocinado anunciado pela própria live não é confiável sem backend e não entra mais no ranking de quem assiste.
- **Ninguém vende como outra loja:** abrir live, aprovar afiliado e impulsionar exigem a loja do próprio usuário cadastrada. A live da Vivarth abre com o login da loja oficial. Preço de plano patrocinado não é mais editável na tela pública e ativação grátis foi bloqueada (valores a definir + pagamento oficial).
- **Confiança honesta:** pedido aguardando pagamento não aparece mais como "pago e retido", não gera punição por atraso e não tem botão de simular tempo nem zerar punições na tela final.
- **Checkout:** cupom da live aparece no fechamento e fica gravado no pedido; estoque esgotado bloqueia a compra em qualquer caminho; trava contra clique duplo; número do pedido único (não repete).
- **Favoritos/live inválida:** favoritar produto de live real no feed funciona; favorito de produto removido avisa em vez de comprar outro; live de afiliado encerrada sai do feed; produto placeholder de live ainda não anunciada não é comprável.
- **Chat:** mensagem filtrada não é mais publicada para os outros aparelhos; nome "LiveLoja" é reservado ao sistema (vira "Visitante").
- **Cadastros:** nome da loja obrigatório e CPF/CNPJ conferidos com as validações existentes; arquivo do comprador conferido por tipo/tamanho (documento foto ou PDF, rosto só imagem, até 12 MB); afiliado precisa de nome, nascimento 18+ e CPF conferido (privado, não exibido) para abrir live.
- **Preço:** "99.90" não vira mais R$ 9.990; preço negativo/zero é recusado.
- **Busca recente e cupom:** sem código executável montado com texto do usuário (apóstrofo não quebra nem injeta); código de cupom só aceita letras, números e hífen.
- **Dados salvos:** tipo errado no armazenamento local não derruba mais pedaços do app; métricas fecham sessão aberta antiga e têm teto de 12h por sessão.

Limite que continua: sem backend com autenticação, o diretório de lives ainda é público — as travas acima são interinas. Antes de divulgar para todo mundo, ligar o Supabase (contas oficiais, conferência e patrocinado confirmado pelo servidor).

## Banco de dados (Supabase) — ordem de execução

Nada foi executado em conta real ainda. Quando o projeto Supabase da
LiveLoja for criado (login do dono), rodar no SQL Editor **nesta ordem**:

1. `supabase/00-base.sql` — usuários/papéis, lojas, produtos, lives,
   pedidos e métricas, com RLS (vitrine pública lê; dono escreve;
   pedido/métrica só o backend grava após pagamento confirmado).
2. `supabase/verificacao-vendedores.sql` — documento + foto do rosto
   (bucket privado; só o dono lê/aprova). Trocar o e-mail do dono na
   linha indicada dentro do arquivo.
3. `supabase/rastreio-vendas.sql` — afiliados, seguidores e registro de
   vendas/comissões (usa `is_liveloja_admin()` do passo 2).
4. `supabase/confianca-pedidos.sql` — conta de recebimento, pedidos com
   retenção, prova de envio, avaliação e punições.
5. `supabase/patrocinio.sql` — planos e patrocínios (Impulsionar).

Regras: nunca colocar chave `service_role` nem senha no site/chat; no
site só URL + chave anon (pública), com RLS ligado. Pedido de verdade só
nasce depois do webhook do gateway confirmar o pagamento — sem gateway,
o site registra só interesse, sem criar pedido nem cobrar nada.
