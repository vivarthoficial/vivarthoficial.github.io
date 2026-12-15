# LiveLoja — ligar o banco de verificação de vendedores (grátis)

O sistema já está pronto na LiveLoja: no cadastro de vendedor, o último
passo pede documento (RG ou CNH, frente e verso) e foto do rosto, e o
**Painel do dono** (aba Conta) mostra foto e documento de cada vendedor
para aprovar ou recusar manualmente.

Enquanto o banco não é ligado, os envios ficam guardados **só no aparelho**
de quem se cadastrou (serve para testar a tela). Para os documentos
chegarem de qualquer celular, falta ligar o banco gratuito — são ~10
minutos, uma vez só, com a conta do dono:

1. Criar conta grátis em supabase.com (plano Free, sem cartão) e criar um
   projeto novo chamado **liveloja** (região São Paulo, se aparecer).
   A senha do banco é criada e guardada pelo dono — nunca mandar no chat.
2. No projeto, abrir **SQL Editor**, colar o conteúdo de
   `supabase/verificacao-vendedores.sql`, trocar `SEU-EMAIL-AQUI` pelo
   e-mail do dono (tirando os `--` da frente da linha do insert) e rodar.
3. Em **Authentication → Users**, criar o usuário do dono com esse mesmo
   e-mail e uma senha forte (é a senha do Painel do dono; digitar só lá).
4. Em **Project Settings → API**, copiar dois valores públicos:
   **Project URL** e a chave **anon public**. Mandar esses dois aqui no
   chat para serem colocados no código (`LL_BACKEND`). A chave anon é
   pública por desenho e protegida pelas regras do banco.
   **Nunca** mandar a chave `service_role` nem senha nenhuma.
5. Testar: fazer um cadastro de vendedor de teste em outro celular,
   abrir Conta → Painel do dono, entrar e aprovar/recusar.

Regras de segurança já no SQL: bucket de fotos **privado**, quem se
cadastra só envia (não lê nada), só o e-mail do dono lê documento/foto e
decide. Depois, com volume, entra a verificação automática (documento +
prova de vida + comparação facial) por poucos reais por vendedor.
