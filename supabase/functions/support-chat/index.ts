// Vivarth — support-chat (entrypoint).
// A lógica fica em handler.ts + knowledge.ts (testáveis sem o runtime
// do Supabase). As chaves de IA vêm dos segredos do Supabase
// (GROQ_API_KEY ou GEMINI_API_KEY) — nunca do código nem do site.
// Sem serve(handler) a função sobe mas a chamada trava (erro 546),
// mesmo padrão da send-mail/auth-reset.
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { makeSupportHandler } from "./handler.ts";

export default function handler(req: Request): Promise<Response> {
  return makeSupportHandler({
    groqApiKey: Deno.env.get("GROQ_API_KEY") ?? undefined,
    geminiApiKey: Deno.env.get("GEMINI_API_KEY") ?? undefined,
  })(req);
}

serve(handler);
