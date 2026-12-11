# support-chat — Vivi, assistente virtual da Vivarth

Chat de atendimento do site: respostas prontas + pergunta livre.
Sem chave de IA, responde pela base de conhecimento
(`knowledge.ts`, só fatos reais do site). Com chave gratuita salva
como segredo, a pergunta livre vai para a IA com a mesma base no
prompt. Se não souber, orienta o WhatsApp — nunca inventa.

## Arquivos
- `index.ts` — entrypoint (serve(handler), mesmo padrão das outras).
- `handler.ts` — lógica: validação, limite por IP, Groq/Gemini, fallback.
- `knowledge.ts` — base de conhecimento + busca por palavras-chave.
- `index.test.ts` — testes Deno (`deno test --allow-all index.test.ts`).

## Deploy (painel do Supabase)
1. Edge Functions → Deploy a new function → nome: `support-chat`.
2. Colar o conteúdo dos 3 arquivos (`index.ts`, `handler.ts`,
   `knowledge.ts`) mantendo os nomes.
3. Deploy. Conferir: `GET .../functions/v1/support-chat?action=health`
   deve responder `{"ok":true,"ai":false,"provider":null}` sem chave.

## Ligar a IA gratuita (opcional, quando o dono quiser)
Salvar UMA das chaves como segredo do Supabase (Edge Functions →
Secrets), nunca no código nem no chat:
- `GROQ_API_KEY` (recomendado: console.groq.com, grátis sem cartão;
  modelo llama-3.1-8b-instant, limite gratuito generoso), ou
- `GEMINI_API_KEY` (aistudio.google.com, grátis com conta Google;
  modelo gemini-2.5-flash-lite).
Depois de salvar, o health passa a mostrar `"ai":true`. Se o limite
gratuito estourar, a função volta sozinha para a base de conhecimento.
