# LiveLoja — plano do aplicativo (Whatnot como referência + Play Store)

Pesquisa de 18/12/2026. Referência de modelo: Whatnot (EUA), adaptado ao
Brasil com melhorias próprias (afiliado sem estoque aprovado pela loja,
alcance cidade/estado/Brasil, localização opcional). Sem copiar marca,
textos ou imagens de ninguém.

## O que o Whatnot faz (e o que já temos / falta)

- **Live vertical, produto embaixo, chat ao lado, corações ao tocar:**
  já temos (produto fixado embaixo, chat, corações amarelos, seguir loja,
  lembrete de live agendada).
- **Três formatos:** leilão rápido (lance estende o relógio; "sudden
  death" não estende), compra imediata (Buy It Now) e sorteio
  (giveaway). Já temos leilão de vitrine, comprar agora e oferta flash
  com contagem. Falta: leilão de verdade com saldo reservado na carteira
  (decisão do Maicon: atualização futura, análise mínima de 24h do
  produto, lance mínimo/máximo do vendedor, quem perde recebe de volta).
- **Pagamento automático ao ganhar/comprar, sem checkout depois:** depende
  do gateway (Pix + cartão, split, retenção até a entrega). Hoje o site
  registra só interesse, sem criar pedido nem cobrar — honesto até lá.
- **Envio:** comprador paga o frete por padrão, calculado por peso/tamanho
  do produto; etiqueta gerada pela plataforma; vendedor envia em até
  2 dias úteis; compras do mesmo vendedor na mesma live juntam num pacote
  só. Falta: parceiro de etiqueta no Brasil (ex.: Melhor Envio, a
  confirmar por escrito para marketplace) e quem paga a etiqueta antes.
- **Proteção ao comprador:** reembolso se não chegar/danificado/diferente,
  com prazo após a entrega. Nosso desenho: retenção, avaliação em 48h e
  liberação 7 dias após a entrega confirmada.
- **Taxas deles (EUA, só referência):** comissão a partir de 8% sobre o
  produto + processamento ~2,9% + US$ 0,30. **Nossa comissão continua
  a definir** — não copiar número sem decisão do Maicon.
- **Vendedor aprovado com documento, envio rápido vira reputação:**
  já temos cadastro com documento/rosto e painel do dono (protótipo);
  falta backend para valer de verdade.

## Play Store / Brasil — o que precisa (nada pago nem contratado)

### Conta de desenvolvedor
- Taxa única de **US$ 25**, maior de 18 anos, verificação de identidade.
- **Organização** (recomendado, no nome da empresa): pede **D-U-N-S**
  (grátis, pode levar até ~30 dias — pedir cedo), site e telefone da
  empresa. Sem o teste fechado obrigatório das contas pessoais novas.
- **Pessoal** (criada depois de 13/11/2023): teste fechado com **pelo
  menos 12 testadores por 14 dias seguidos** antes da produção, +
  verificação de aparelho Android.
- Decisão pendente do Maicon: organização ou pessoal.

### App e ficha da loja
- Formato **.aab** (Android App Bundle), alvo na API recente exigida
  (hoje Android 16 / API 36 para apps novos — reconferir no lançamento).
- Ícone, imagens da ficha, descrição, categoria, e-mail de contato.
- **Política de privacidade** com link público (obrigatória).
- Formulário **Segurança dos dados** preenchido (o que coleta, o que
  terceiros coletam: login, pagamento, analytics).
- **Público-alvo 18+** e classificação de conteúdo declaradas.
- Conta de teste para o revisor do Google (login que não expira).

### Apagar conta (obrigatório se cria conta no app)
- Caminho **dentro do app** para apagar conta e dados: já existe no
  painel (Configurações → Apagar minha conta; hoje limpa o aparelho —
  no backend, apaga de verdade de todos os sistemas).
- **Link na web** para pedir exclusão sem entrar no app: falta criar a
  página pública e informar no formulário de Segurança dos dados.

### Permissões (pedir só na hora de usar, explicando o porquê)
- Câmera + microfone: só ao abrir a live.
- Localização: **opcional** (sempre / só usando / desativada); sem ela,
  a pessoa vê o Brasil inteiro ou escreve a cidade na mão.
- Notificações: pedir com contexto (aviso de live de loja seguida).

### Brasil (operação)
- CNPJ com CNAE compatível (intermediação/comércio on-line), domínio
  próprio, gateway com split e retenção, parceiro de etiqueta/envio,
  termos de uso + privacidade (LGPD), suporte e moderação do chat/lives,
  verificação 18+ com documento e rosto para vender/afiliar.
- Testes em 2–3 celulares e no computador (câmera, painel, toque)
  antes de divulgar.

## Estado em 18/12/2026

Feito no protótipo: live real entre aparelhos (WebRTC), painel PC/TV com
login livre para teste, afiliados, alcance por região, localização
opcional, corações amarelos, oferta flash, leilão de vitrine, SQLs do
banco prontos (ver ordem no README), apagar conta no painel.
Falta (depende de decisão/infra): gateway, domínio, backend ligado
(Supabase), etiqueta/envio, conta Play Store + D-U-N-S, página pública
de exclusão de conta, política de privacidade final, comissão definida.
