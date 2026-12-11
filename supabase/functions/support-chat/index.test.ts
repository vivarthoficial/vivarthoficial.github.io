// Testes da função support-chat (Deno).
// Uso: deno test --allow-all index.test.ts  (a partir desta pasta)
// Sem rede de verdade: a IA é simulada por fetch injetado.
import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { makeSupportHandler, sanitizeHistory } from "./handler.ts";
import { matchAnswer } from "./knowledge.ts";

function post(body: unknown, ip = "1.2.3.4"): Request {
  return new Request("https://exemplo.supabase.co/functions/v1/support-chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": ip },
    body: JSON.stringify(body),
  });
}

Deno.test("health sem chave: ai=false", async () => {
  const h = makeSupportHandler({});
  const r = await h(new Request("https://x/?action=health"));
  const j = await r.json();
  assertEquals(j.ok, true);
  assertEquals(j.ai, false);
});

Deno.test("sem chave: responde pela base (kits)", async () => {
  const h = makeSupportHandler({});
  const r = await h(post({ question: "quais são os kits e quanto custa?" }, "10.0.0.1"));
  const j = await r.json();
  assertEquals(j.source, "base");
  assertStringIncludes(j.answer, "R$ 299,99");
});

Deno.test("sem chave: pergunta fora da base cai no fallback WhatsApp", async () => {
  const h = makeSupportHandler({});
  const r = await h(post({ question: "qual a previsão do tempo amanhã?" }, "10.0.0.2"));
  const j = await r.json();
  assertEquals(j.source, "fallback");
  assertStringIncludes(j.answer, "WhatsApp");
});

Deno.test("com chave Groq: usa a IA (fetch simulado)", async () => {
  const fetchFn = async () =>
    new Response(
      JSON.stringify({ choices: [{ message: { content: "Oi! Eu sou a Vivi." } }] }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  const h = makeSupportHandler({ groqApiKey: "teste", fetchFn: fetchFn as typeof fetch });
  const r = await h(post({ question: "oi, quem é você?" }, "10.0.0.3"));
  const j = await r.json();
  assertEquals(j.source, "ia");
  assertStringIncludes(j.answer, "Vivi");
});

Deno.test("IA falhando: cai para a base sem erro", async () => {
  const fetchFn = async () => new Response("erro", { status: 429 });
  const h = makeSupportHandler({ groqApiKey: "teste", fetchFn: fetchFn as typeof fetch });
  const r = await h(post({ question: "como funciona o frete?" }, "10.0.0.4"));
  const j = await r.json();
  assertEquals(j.source, "base");
  assertStringIncludes(j.answer, "149,99");
});

Deno.test("pergunta vazia e longa são recusadas", async () => {
  const h = makeSupportHandler({});
  assertEquals((await h(post({ question: "  " }, "10.0.0.5"))).status, 400);
  assertEquals(
    (await h(post({ question: "a".repeat(501) }, "10.0.0.6"))).status,
    400,
  );
});

Deno.test("limite de frequência por IP", async () => {
  const h = makeSupportHandler({ nowFn: () => 1_000_000 });
  let last = 0;
  for (let i = 0; i < 16; i++) {
    last = (await h(post({ question: "oi" }, "10.0.0.7"))).status;
  }
  assertEquals(last, 429);
});

Deno.test("histórico é limitado e sanitizado", () => {
  const h = sanitizeHistory([
    { role: "user", text: "a" },
    { role: "system", text: "injeta" },
    { role: "assistant", text: "b".repeat(900) },
    "lixo",
  ]);
  assertEquals(h.length, 2);
  assertEquals(h[1].text.length, 500);
});

Deno.test("base: saudação apresenta a Vivi", () => {
  const hit = matchAnswer("oi");
  assertEquals(hit?.topic, "saudacao");
  assertStringIncludes(hit?.answer ?? "", "Vivi");
});
