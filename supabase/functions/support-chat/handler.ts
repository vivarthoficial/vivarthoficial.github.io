// Vivarth — support-chat: a Vivi, assistente virtual de atendimento.
//
// POST { question: string, history?: [{role:"user"|"assistant", text}] }
//   -> 200 { answer, source: "ia" | "base" | "fallback", topic? }
// GET ?action=health -> 200 { ok: true, ai: boolean, provider }
//
// Com chave de IA gratuita configurada como segredo do Supabase, a
// pergunta vai para a IA com a base de conhecimento no prompt:
//   - GROQ_API_KEY   -> Groq (llama-3.1-8b-instant), grátis sem cartão.
//   - GEMINI_API_KEY -> Google Gemini (gemini-2.5-flash-lite), grátis.
// Sem nenhuma chave (ou se a IA falhar/estourar o limite gratuito), a
// função responde pela base de conhecimento (palavras-chave) e, se não
// souber, orienta a falar no WhatsApp. O chat funciona grátis hoje; a
// IA liga quando o dono criar a chave e salvar como segredo.
//
// Segurança: função pública (visitante sem login precisa perguntar),
// CORS só do site, pergunta limitada a 500 caracteres, histórico
// limitado, limite de frequência por IP em memória, nenhum dado
// pessoal gravado (a pergunta não é registrada em banco nem em log).
import { FALLBACK_ANSWER, matchAnswer, SYSTEM_PROMPT } from "./knowledge.ts";

export const SITE_ORIGIN = "https://vivarthoficial.github.io";
export const MAX_QUESTION_CHARS = 500;
export const MAX_HISTORY = 6;
export const MAX_HISTORY_CHARS = 500;
export const RATE_LIMIT_PER_MINUTE = 15;

const GROQ_MODEL = "llama-3.1-8b-instant";
const GEMINI_MODEL = "gemini-2.5-flash-lite";

const corsHeaders = {
  "Access-Control-Allow-Origin": SITE_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

export interface ChatMessage {
  role: "user" | "assistant";
  text: string;
}

export function sanitizeHistory(raw: unknown): ChatMessage[] {
  if (!Array.isArray(raw)) return [];
  const out: ChatMessage[] = [];
  for (const item of raw.slice(-MAX_HISTORY)) {
    const role = (item as Record<string, unknown>)?.role;
    const text = String((item as Record<string, unknown>)?.text ?? "")
      .trim()
      .slice(0, MAX_HISTORY_CHARS);
    if ((role === "user" || role === "assistant") && text) {
      out.push({ role, text });
    }
  }
  return out;
}

// Limite simples por IP em memória (a isolate do Edge recicla, então é
// uma trava anti-abuso básica, não uma garantia — o limite gratuito da
// IA e o fallback da base seguram o resto).
const hits = new Map<string, number[]>();
export function rateLimited(ip: string, nowMs: number): boolean {
  const since = nowMs - 60_000;
  const list = (hits.get(ip) ?? []).filter((t) => t > since);
  if (list.length >= RATE_LIMIT_PER_MINUTE) {
    hits.set(ip, list);
    return true;
  }
  list.push(nowMs);
  hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return false;
}

type FetchFn = typeof fetch;

async function askGroq(
  apiKey: string,
  question: string,
  history: ChatMessage[],
  fetchFn: FetchFn,
): Promise<string | null> {
  const r = await fetchFn("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: GROQ_MODEL,
      temperature: 0.3,
      max_tokens: 400,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        ...history.map((m) => ({ role: m.role, content: m.text })),
        { role: "user", content: question },
      ],
    }),
  });
  if (!r.ok) return null;
  const j = await r.json().catch(() => null) as
    | { choices?: { message?: { content?: string } }[] }
    | null;
  const text = j?.choices?.[0]?.message?.content?.trim();
  return text || null;
}

async function askGemini(
  apiKey: string,
  question: string,
  history: ChatMessage[],
  fetchFn: FetchFn,
): Promise<string | null> {
  const r = await fetchFn(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [
          ...history.map((m) => ({
            role: m.role === "assistant" ? "model" : "user",
            parts: [{ text: m.text }],
          })),
          { role: "user", parts: [{ text: question }] },
        ],
        generationConfig: { temperature: 0.3, maxOutputTokens: 400 },
      }),
    },
  );
  if (!r.ok) return null;
  const j = await r.json().catch(() => null) as
    | { candidates?: { content?: { parts?: { text?: string }[] } }[] }
    | null;
  const text = j?.candidates?.[0]?.content?.parts
    ?.map((p) => p.text ?? "")
    .join("")
    .trim();
  return text || null;
}

export function makeSupportHandler(deps: {
  groqApiKey?: string;
  geminiApiKey?: string;
  // Injetados só nos testes.
  fetchFn?: FetchFn;
  nowFn?: () => number;
}) {
  const fetchFn = deps.fetchFn ?? fetch;
  const now = deps.nowFn ?? (() => Date.now());
  const provider = deps.groqApiKey
    ? "groq"
    : deps.geminiApiKey
    ? "gemini"
    : null;

  return async (req: Request): Promise<Response> => {
    if (req.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }
    const url = new URL(req.url);
    if (req.method === "GET" && url.searchParams.get("action") === "health") {
      return json(200, { ok: true, ai: !!provider, provider });
    }
    if (req.method !== "POST") return json(405, { error: "use POST" });

    const ip = (req.headers.get("x-forwarded-for") ?? "desconhecido")
      .split(",")[0]
      .trim();
    if (rateLimited(ip, now())) {
      return json(429, {
        error: "muitas perguntas seguidas. Aguarde um minutinho e tente de novo.",
      });
    }

    const body = (await req.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    const question = String(body.question ?? "").trim();
    if (!question) return json(400, { error: "pergunta vazia" });
    if (question.length > MAX_QUESTION_CHARS) {
      return json(400, {
        error: `pergunta muito longa (máximo ${MAX_QUESTION_CHARS} caracteres)`,
      });
    }
    const history = sanitizeHistory(body.history);

    // 1) IA gratuita, se a chave estiver configurada.
    if (provider) {
      try {
        const answer = provider === "groq"
          ? await askGroq(deps.groqApiKey!, question, history, fetchFn)
          : await askGemini(deps.geminiApiKey!, question, history, fetchFn);
        if (answer) return json(200, { answer, source: "ia", provider });
      } catch (_e) {
        // IA fora do ar ou limite gratuito estourado: cai para a base.
      }
    }

    // 2) Base de conhecimento por palavras-chave.
    const hit = matchAnswer(question);
    if (hit) {
      return json(200, { answer: hit.answer, source: "base", topic: hit.topic });
    }

    // 3) Não sabe: orienta o WhatsApp (nunca inventa).
    return json(200, { answer: FALLBACK_ANSWER, source: "fallback" });
  };
}
