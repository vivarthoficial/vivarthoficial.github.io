// Testes da função send-mail (templates, validação, envio e handler).
// Uso: deno test --allow-all index.test.ts  (a partir desta pasta)
// Nenhum e-mail real é enviado: o transporte é injetado/falso.
import {
  assert,
  assertEquals,
  assertStringIncludes,
} from "jsr:@std/assert@1";
import {
  isValidEmail,
  renderTemplate,
  sendViaGmail,
  sendViaResend,
  type MailProviderConfig,
  type OrderMailData,
  type CadastroConfirmadoMailData,
  type ResetSenhaMailData,
  type WelcomeMailData,
} from "./email.ts";
import { makeMailHandler } from "./index.ts";

const ORDER: OrderMailData = {
  order_no: "VIV-1005",
  nome: "Teste da Silva",
  email: "teste@exemplo.com",
  address: "Rua Teste, 123 — CEP 89400-000",
  total: 119.99,
  items: [{ name: "Vivarth Gold Nº 00 — Masculino 100 ml", qty: 1, price: 119.99 }],
  payment: "Pix",
};

const WELCOME: WelcomeMailData = {
  nome: "Maria Consultora",
  email: "maria@exemplo.com",
  code: "VIV123456",
  kit: "Premium",
};

const CADASTRO: CadastroConfirmadoMailData = {
  nome: "Ana Cliente",
  email: "ana@exemplo.com",
};

const RESET: ResetSenhaMailData = {
  nome: "Ana Cliente",
  email: "ana@exemplo.com",
  codigo: "123456",
  expira_minutos: 15,
};

Deno.test("cadastro-confirmado traz assunto exato, nome e login por e-mail e senha", () => {
  const m = renderTemplate("cadastro-confirmado", CADASTRO);
  assertEquals(m.subject, "Cadastro confirmado — bem-vindo(a) à Vivarth");
  assertStringIncludes(m.html, "Ana Cliente");
  assertStringIncludes(m.html, "e-mail e sua senha");
  assertStringIncludes(m.text, "e-mail e sua senha");
  // Sem promessa de renda ou prêmio.
  assert(!/renda|ganh[oe]|prêmio|premio/i.test(m.html), "não pode prometer renda ou prêmio");
  assert(!/renda|ganh[oe]|prêmio|premio/i.test(m.text), "não pode prometer renda ou prêmio");
});

Deno.test("redefinir-senha traz assunto exato, código em destaque, validade e aviso", () => {
  const m = renderTemplate("redefinir-senha", RESET);
  assertEquals(m.subject, "Seu código para redefinir a senha — Vivarth");
  assertStringIncludes(m.html, "123456");
  assertStringIncludes(m.html, "15 minutos");
  assertStringIncludes(m.html, "Não compartilhe este código");
  assertStringIncludes(m.text, "123456");
  assertStringIncludes(m.text, "15 minutos");
  assertStringIncludes(m.text, "Não compartilhe este código");
});

Deno.test("bem-vindo traz nome, ID, kit e link do Escritório", () => {
  const m = renderTemplate("bem-vindo", WELCOME);
  assertStringIncludes(m.subject, "VIV123456");
  assertStringIncludes(m.html, "Maria Consultora");
  assertStringIncludes(m.html, "VIV123456");
  assertStringIncludes(m.html, "Premium");
  assertStringIncludes(m.html, "#/escritorio");
  assertStringIncludes(m.text, "VIV123456");
});

Deno.test("pagamento-aprovado traz pedido, total, itens e dados da nota fiscal", () => {
  const m = renderTemplate("pagamento-aprovado", ORDER);
  assertStringIncludes(m.subject, "VIV-1005");
  assertStringIncludes(m.html, "VIV-1005");
  assertStringIncludes(m.html, "119,99");
  assertStringIncludes(m.html, "Vivarth Gold");
  assertStringIncludes(m.html, "Nota fiscal");
  assertStringIncludes(m.html, "41.993.477/0001-00");
  assertStringIncludes(m.text, "41.993.477/0001-00");
  // Nenhum número de NF inventado.
  assert(!/NF-e n[ºo]\s*\d/i.test(m.html), "não pode inventar número de NF-e");
});

Deno.test("pedido-registrado traz pedido e total", () => {
  const m = renderTemplate("pedido-registrado", ORDER);
  assertStringIncludes(m.subject, "VIV-1005");
  assertStringIncludes(m.html, "Teste da Silva");
  assertStringIncludes(m.html, "119,99");
});

Deno.test("pagamento-falhou traz motivo e avisa que nada foi cobrado", () => {
  const m = renderTemplate("pagamento-falhou", { ...ORDER, motivo: "QR Code expirado" });
  assertStringIncludes(m.html, "QR Code expirado");
  assertStringIncludes(m.html, "nenhum valor foi cobrado");
  assertStringIncludes(m.text, "nenhum valor foi cobrado");
});

Deno.test("isValidEmail aceita e rejeita", () => {
  assert(isValidEmail("a@b.com"));
  assert(!isValidEmail("sem-arroba"));
  assert(!isValidEmail("a@b"));
  assert(!isValidEmail(""));
});

Deno.test("sendViaGmail com transporte falso devolve messageId", async () => {
  const cfg: MailProviderConfig = {
    provider: "gmail",
    gmailUser: "vivarthoficial@gmail.com",
    gmailAppPassword: "x",
    resendApiKey: "",
  };
  const { default: nodemailer } = await import("npm:nodemailer@6.9.14");
  const t = nodemailer.createTransport({ jsonTransport: true });
  const r = await sendViaGmail(cfg, {
    from: "Vivarth <vivarthoficial@gmail.com>",
    to: "teste@exemplo.com",
    subject: "oi",
    html: "<p>oi</p>",
    text: "oi",
  }, t);
  assert(r.messageId);
});

Deno.test("sendViaGmail sem senha de app falha com email-nao-configurado", async () => {
  const cfg: MailProviderConfig = {
    provider: "gmail",
    gmailUser: "",
    gmailAppPassword: "",
    resendApiKey: "",
  };
  let err = "";
  try {
    await sendViaGmail(cfg, {
      from: "x",
      to: "a@b.com",
      subject: "s",
      html: "h",
      text: "t",
    });
  } catch (e) {
    err = String((e as Error).message);
  }
  assertStringIncludes(err, "email-nao-configurado");
});

Deno.test("sendViaResend monta o payload certo", async () => {
  const cfg: MailProviderConfig = {
    provider: "resend",
    gmailUser: "",
    gmailAppPassword: "",
    resendApiKey: "re_teste",
  };
  let seen: { url: string; init: RequestInit } | null = null;
  const fakeFetch = async (url: string, init: RequestInit) => {
    seen = { url, init };
    return {
      ok: true,
      json: async () => ({ id: "re_abc123" }),
    } as Response;
  };
  const r = await sendViaResend(cfg, {
    from: "Vivarth <contato@vivarth.com.br>",
    to: "teste@exemplo.com",
    subject: "oi",
    html: "<p>oi</p>",
    text: "oi",
  }, fakeFetch as typeof fetch);
  assertEquals(r.messageId, "re_abc123");
  assert(seen);
  const s = seen as { url: string; init: RequestInit };
  assertEquals(s.url, "https://api.resend.com/emails");
  const headers = s.init.headers as Record<string, string>;
  assertEquals(headers.Authorization, "Bearer re_teste");
  const body = JSON.parse(String(s.init.body));
  assertEquals(body.to, ["teste@exemplo.com"]);
  assertEquals(body.from, "Vivarth <contato@vivarth.com.br>");
});

// --- Banco falso (em memória) para testar o handler ---
// deno-lint-ignore no-explicit-any
function fakeClient(tables: Record<string, Array<Record<string, any>>>) {
  return {
    from(table: string) {
      const rows: Array<Record<string, unknown>> = (tables[table] ??= []);
      const filters: Array<(r: Record<string, unknown>) => boolean> = [];
      // deno-lint-ignore no-explicit-any
      const q: any = {
        select(_cols: string, _opts?: unknown) {
          return q;
        },
        eq(col: string, val: unknown) {
          filters.push((r) => r[col] === val);
          return q;
        },
        is(col: string, _val: null) {
          filters.push((r) => r[col] == null);
          return q;
        },
        gte(_col: string, _val: unknown) {
          return q;
        },
        async maybeSingle() {
          const found = rows.find((r) => filters.every((f) => f(r)));
          return { data: found ?? null, error: null };
        },
        insert(row: Record<string, unknown>) {
          rows.push(row);
          return {
            then(res: (v: unknown) => unknown) {
              return Promise.resolve(res({ data: null, error: null }));
            },
          };
        },
        then(res: (v: unknown) => unknown) {
          const found = rows.filter((r) => filters.every((f) => f(r)));
          return Promise.resolve(res({ data: found, count: found.length, error: null }));
        },
      };
      return q;
    },
  };
}

function mailReq(body: unknown, token = "service-role-teste"): Request {
  return new Request("https://x/functions/v1/send-mail", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
}

Deno.test("handler: template inválido e sem autorização são recusados", async () => {
  const h = makeMailHandler({
    supabaseUrl: "https://x.supabase.co",
    serviceRoleKey: "service-role-teste",
    anonKey: "anon-teste",
    client: fakeClient({}),
    sendFn: async () => ({ messageId: "m1", provider: "gmail" }),
  });
  const bad = await h(mailReq({ template: "inexistente" }));
  assertEquals(bad.status, 400);
  const noAuth = await h(
    new Request("https://x/functions/v1/send-mail", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ template: "pedido-registrado", order_no: "VIV-1005" }),
    }),
  );
  assertEquals(noAuth.status, 401);
});

Deno.test("handler: pedido do banco envia e a segunda vez é ja-enviado", async () => {
  const tables: Record<string, Array<Record<string, unknown>>> = {
    orders: [{
      order_no: "VIV-1005",
      customer_name: "Teste da Silva",
      customer_email: "teste@exemplo.com",
      address: "Rua Teste, 123",
      total: 119.99,
      items: [{ name: "Vivarth Gold Nº 00", qty: 1, price: 119.99 }],
      payment: "Pix",
    }],
    email_log: [],
  };
  const sent: Array<unknown> = [];
  const h = makeMailHandler({
    supabaseUrl: "https://x.supabase.co",
    serviceRoleKey: "service-role-teste",
    anonKey: "anon-teste",
    client: fakeClient(tables),
    sendFn: async (_cfg, mail) => {
      sent.push(mail);
      return { messageId: "m1", provider: "gmail" };
    },
  });
  const r1 = await h(mailReq({ template: "pagamento-aprovado", order_no: "VIV-1005" }));
  assertEquals(r1.status, 200);
  assertEquals((await r1.json()).sent, true);
  assertEquals(sent.length, 1);
  const r2 = await h(mailReq({ template: "pagamento-aprovado", order_no: "VIV-1005" }));
  assertEquals((await r2.json()).reason, "ja-enviado");
  assertEquals(sent.length, 1);
});

Deno.test("handler: chamada externa com destinatário diferente é recusada", async () => {
  const tables: Record<string, Array<Record<string, unknown>>> = {
    orders: [{
      order_no: "VIV-1005",
      customer_name: "Teste",
      customer_email: "teste@exemplo.com",
      total: 119.99,
      items: [],
      payment: "Pix",
    }],
    email_log: [],
  };
  const h = makeMailHandler({
    supabaseUrl: "https://x.supabase.co",
    serviceRoleKey: "service-role-teste",
    anonKey: "anon-teste",
    client: fakeClient(tables),
    sendFn: async () => ({ messageId: "m1", provider: "gmail" }),
  });
  const r = await h(mailReq(
    { template: "pagamento-aprovado", order_no: "VIV-1005", to: "outro@exemplo.com" },
    "anon-teste",
  ));
  assertEquals(r.status, 403);
});

Deno.test("handler: bem-vindo sem ID emitido é recusado", async () => {
  const tables: Record<string, Array<Record<string, unknown>>> = {
    consultants: [{ id: "c1", nome: "Maria", email: "maria@exemplo.com", code: null, kit: "Premium" }],
    email_log: [],
  };
  const h = makeMailHandler({
    supabaseUrl: "https://x.supabase.co",
    serviceRoleKey: "service-role-teste",
    anonKey: "anon-teste",
    client: fakeClient(tables),
    sendFn: async () => ({ messageId: "m1", provider: "gmail" }),
  });
  const r = await h(mailReq({ template: "bem-vindo", consultant_id: "c1" }));
  assertEquals(r.status, 400);
});

Deno.test("handler: limite de 5 por hora por destinatário", async () => {
  const tables: Record<string, Array<Record<string, unknown>>> = {
    orders: [{
      order_no: "VIV-1005",
      customer_name: "Teste",
      customer_email: "teste@exemplo.com",
      total: 10,
      items: [],
      payment: "Pix",
    }],
    email_log: Array.from({ length: 5 }, (_, i) => ({
      template: "pedido-registrado",
      recipient: "teste@exemplo.com",
      order_no: "VIV-000" + i,
      status: "enviado",
      created_at: new Date().toISOString(),
    })),
  };
  const h = makeMailHandler({
    supabaseUrl: "https://x.supabase.co",
    serviceRoleKey: "service-role-teste",
    anonKey: "anon-teste",
    client: fakeClient(tables),
    sendFn: async () => ({ messageId: "m1", provider: "gmail" }),
  });
  const r = await h(mailReq({ template: "pedido-registrado", order_no: "VIV-1005" }));
  assertEquals(r.status, 429);
});

Deno.test("handler: cadastro-confirmado envia pelo site (anon) e a segunda vez é ja-enviado", async () => {
  const tables: Record<string, Array<Record<string, unknown>>> = { email_log: [] };
  const sent: Array<unknown> = [];
  const h = makeMailHandler({
    supabaseUrl: "https://x.supabase.co",
    serviceRoleKey: "service-role-teste",
    anonKey: "anon-teste",
    client: fakeClient(tables),
    sendFn: async (_cfg, mail) => {
      sent.push(mail);
      return { messageId: "m1", provider: "gmail" };
    },
  });
  const body = {
    template: "cadastro-confirmado",
    data: { nome: "Ana Cliente", email: "ana@exemplo.com" },
  };
  const r1 = await h(mailReq(body, "anon-teste"));
  assertEquals(r1.status, 200);
  assertEquals((await r1.json()).sent, true);
  assertEquals(sent.length, 1);
  const r2 = await h(mailReq(body, "anon-teste"));
  assertEquals((await r2.json()).reason, "ja-enviado");
  assertEquals(sent.length, 1);
});

Deno.test("handler: redefinir-senha envia um código novo mesmo após outro código enviado", async () => {
  const tables: Record<string, Array<Record<string, unknown>>> = {
    email_log: [{
      template: "redefinir-senha",
      recipient: "ana@exemplo.com",
      order_no: null,
      consultant_id: null,
      status: "enviado",
      created_at: new Date().toISOString(),
    }],
  };
  const sent: Array<{ subject: string; html: string }> = [];
  const h = makeMailHandler({
    supabaseUrl: "https://x.supabase.co",
    serviceRoleKey: "service-role-teste",
    anonKey: "anon-teste",
    client: fakeClient(tables),
    sendFn: async (_cfg, mail) => {
      sent.push(mail);
      return { messageId: "m1", provider: "gmail" };
    },
  });
  const r = await h(mailReq({
    template: "redefinir-senha",
    data: { nome: "Ana Cliente", email: "ana@exemplo.com", codigo: "654321", expira_minutos: 15 },
  }));
  assertEquals(r.status, 200);
  assertEquals((await r.json()).sent, true);
  assertEquals(sent.length, 1);
  assertStringIncludes(sent[0].html, "654321");
});

Deno.test("handler: redefinir-senha com código fora do formato é recusado", async () => {
  const h = makeMailHandler({
    supabaseUrl: "https://x.supabase.co",
    serviceRoleKey: "service-role-teste",
    anonKey: "anon-teste",
    client: fakeClient({ email_log: [] }),
    sendFn: async () => ({ messageId: "m1", provider: "gmail" }),
  });
  const r = await h(mailReq({
    template: "redefinir-senha",
    data: { nome: "Ana", email: "ana@exemplo.com", codigo: "abc", expira_minutos: 15 },
  }));
  assertEquals(r.status, 400);
});

Deno.test("handler: redefinir-senha via service_role funciona", async () => {
  const sent: Array<unknown> = [];
  const h = makeMailHandler({
    supabaseUrl: "https://x.supabase.co",
    serviceRoleKey: "service-role-teste",
    anonKey: "anon-teste",
    client: fakeClient({ email_log: [] }),
    sendFn: async (_cfg, mail) => {
      sent.push(mail);
      return { messageId: "m1", provider: "gmail" };
    },
  });
  const r = await h(mailReq({
    template: "redefinir-senha",
    data: { nome: "Ana", email: "ana@exemplo.com", codigo: "123456", expira_minutos: 15 },
  }, "service-role-teste"));
  assertEquals(r.status, 200);
  assertEquals((await r.json()).sent, true);
  assertEquals(sent.length, 1);
});
