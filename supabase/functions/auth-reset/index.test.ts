// Testes da função auth-reset (código, hash, limites e reset).
// Uso: deno test --allow-all --node-modules-dir=false index.test.ts
// (a partir desta pasta). Nada real é enviado ou alterado: o Auth, o
// banco e o envio de e-mail são falsos. Valores aqui são de teste.
import {
  assert,
  assertEquals,
  assertStringIncludes,
} from "jsr:@std/assert@1";
import {
  generateCode,
  hashCode,
  isValidPassword,
  makeResetHandler,
} from "./index.ts";

// Hora fixa dos testes: 11/12/2026 00:00 (America/Sao_Paulo) = 03:00Z.
const NOW = new Date("2026-12-11T03:00:00.000Z");
const USER = {
  id: "user-teste-1",
  email: "ana@exemplo.com",
  user_metadata: { nome: "Ana Cliente" },
};

// --- Banco + Auth falsos (em memória) ---
// deno-lint-ignore no-explicit-any
function fakeClient(opts: { users?: Record<string, any>; failUpdate?: boolean } = {}) {
  const users = opts.users ?? { "ana@exemplo.com": USER };
  // deno-lint-ignore no-explicit-any
  const rows: Array<Record<string, any>> = [];
  // deno-lint-ignore no-explicit-any
  const updated: Array<Record<string, any>> = [];
  // deno-lint-ignore no-explicit-any
  const sent: Array<Record<string, any>> = [];
  return {
    rows,
    updated,
    sent,
    auth: {
      admin: {
        getUserByEmail: async (email: string) => {
          const u = users[email.toLowerCase()] ?? null;
          return { data: { user: u }, error: null };
        },
        updateUserById: async (id: string, attrs: { password: string }) => {
          if (opts.failUpdate) {
            return { data: null, error: new Error("falha-teste") };
          }
          updated.push({ id, password: attrs.password });
          return { data: { user: { id } }, error: null };
        },
      },
    },
    from(_table: string) {
      // deno-lint-ignore no-explicit-any
      const filters: Array<(r: Record<string, any>) => boolean> = [];
      let sortDesc = false;
      let limitN: number | null = null;
      let countMode = false;
      // deno-lint-ignore no-explicit-any
      let pendingUpdate: Record<string, any> | null = null;
      // deno-lint-ignore no-explicit-any
      const q: any = {
        select(_cols: string, o?: { count?: string; head?: boolean }) {
          countMode = !!o?.head;
          return q;
        },
        eq(col: string, val: unknown) {
          filters.push((r) => r[col] === val);
          return q;
        },
        is(col: string, _v: null) {
          filters.push((r) => r[col] == null);
          return q;
        },
        gte(col: string, val: unknown) {
          filters.push((r) => String(r[col]) >= String(val));
          return q;
        },
        order(_col: string, o?: { ascending?: boolean }) {
          sortDesc = o?.ascending === false;
          return q;
        },
        limit(n: number) {
          limitN = n;
          return q;
        },
        async maybeSingle() {
          let found = rows.filter((r) => filters.every((f) => f(r)));
          if (sortDesc) {
            found = [...found].sort((a, b) =>
              String(b.created_at).localeCompare(String(a.created_at))
            );
          }
          if (limitN != null) found = found.slice(0, limitN);
          return { data: found[0] ?? null, error: null };
        },
        // deno-lint-ignore no-explicit-any
        insert(row: Record<string, any>) {
          rows.push({
            id: "id-" + (rows.length + 1),
            created_at: NOW.toISOString(),
            ...row,
          });
          return {
            then(res: (v: unknown) => unknown) {
              return Promise.resolve(res({ data: null, error: null }));
            },
          };
        },
        // deno-lint-ignore no-explicit-any
        update(patch: Record<string, any>) {
          pendingUpdate = patch;
          return q;
        },
        then(res: (v: unknown) => unknown) {
          const found = rows.filter((r) => filters.every((f) => f(r)));
          if (pendingUpdate) {
            for (const r of found) Object.assign(r, pendingUpdate);
          }
          return Promise.resolve(res({
            data: found,
            count: found.length,
            error: null,
          }));
        },
      };
      return q;
    },
  };
}

async function call(
  action: string,
  // deno-lint-ignore no-explicit-any
  client: any,
  body: unknown,
  code = "123456",
) {
  const req = new Request(
    `https://x/functions/v1/auth-reset?action=${action}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  const h = makeResetHandler({
    supabaseUrl: "https://x.supabase.co",
    serviceRoleKey: "service-role-teste",
    client,
    sendMailFn: async (input) => {
      client.sent.push({ ...input });
      return { ok: true, status: 200 };
    },
    generateCodeFn: () => code,
    nowFn: () => NOW,
  });
  const r = await h(req);
  return { r, body: await r.json() as Record<string, unknown> };
}

Deno.test("generateCode devolve 6 dígitos", () => {
  for (let i = 0; i < 20; i++) {
    const c = generateCode();
    assert(/^\d{6}$/.test(c), c);
    assert(Number(c) >= 100000 && Number(c) <= 999999);
  }
});

Deno.test("hashCode é determinístico, hexadecimal e não guarda o código", async () => {
  const h1 = await hashCode("123456");
  const h2 = await hashCode("123456");
  const h3 = await hashCode("654321");
  assertEquals(h1, h2);
  assert(/^[0-9a-f]{64}$/.test(h1));
  assert(h1 !== "123456");
  assert(h1 !== h3);
});

Deno.test("request-code: usuário existente gera hash, validade de 15 min e envia o código", async () => {
  const client = fakeClient();
  const { r, body } = await call("request-code", client, { email: "ana@exemplo.com" });
  assertEquals(r.status, 200);
  assertEquals(body.ok, true);
  assertEquals(client.rows.length, 1);
  const row = client.rows[0];
  assertEquals(row.user_id, "user-teste-1");
  assertEquals(row.code_hash, await hashCode("123456"));
  assert(row.code_hash !== "123456");
  assertEquals(row.expires_at, "2026-12-11T03:15:00.000Z");
  assertEquals(row.attempts, 0);
  assertEquals(row.used_at, null);
  assertEquals(client.sent.length, 1);
  assertEquals(client.sent[0].codigo, "123456");
  assertEquals(client.sent[0].email, "ana@exemplo.com");
  assertEquals(client.sent[0].nome, "Ana Cliente");
  assertEquals(client.sent[0].expira_minutos, 15);
});

Deno.test("request-code: e-mail desconhecido responde ok sem revelar e sem enviar", async () => {
  const client = fakeClient();
  const { r, body } = await call("request-code", client, { email: "ninguem@exemplo.com" });
  assertEquals(r.status, 200);
  assertEquals(body.ok, true);
  assertEquals(client.rows.length, 0);
  assertEquals(client.sent.length, 0);
});

Deno.test("request-code: limite de 5 códigos por hora por e-mail", async () => {
  const client = fakeClient();
  for (let i = 0; i < 5; i++) {
    client.rows.push({
      id: "id-" + i,
      user_id: "user-teste-1",
      code_hash: "hash-teste",
      expires_at: "2026-12-11T03:15:00.000Z",
      attempts: 0,
      used_at: null,
      created_at: "2026-12-11T02:30:00.000Z",
    });
  }
  const { r, body } = await call("request-code", client, { email: "ana@exemplo.com" });
  assertEquals(r.status, 429);
  assertStringIncludes(String(body.error), "Tente novamente mais tarde");
  assertEquals(client.rows.length, 5);
  assertEquals(client.sent.length, 0);
});

Deno.test("request-code: e-mail inválido é recusado", async () => {
  const client = fakeClient();
  const { r } = await call("request-code", client, { email: "sem-arroba" });
  assertEquals(r.status, 400);
});

Deno.test("request-code: falha no envio do e-mail devolve 503", async () => {
  const client = fakeClient();
  const h = makeResetHandler({
    supabaseUrl: "https://x.supabase.co",
    serviceRoleKey: "service-role-teste",
    client,
    sendMailFn: async () => ({ ok: false, status: 503 }),
    generateCodeFn: () => "123456",
    nowFn: () => NOW,
  });
  const r = await h(new Request(
    "https://x/functions/v1/auth-reset?action=request-code",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "ana@exemplo.com" }),
    },
  ));
  assertEquals(r.status, 503);
});

async function seedValidCode(
  // deno-lint-ignore no-explicit-any
  client: any,
  overrides: Record<string, unknown> = {},
) {
  client.rows.push({
    id: "id-codigo",
    user_id: "user-teste-1",
    code_hash: await hashCode("123456"),
    expires_at: "2026-12-11T03:15:00.000Z",
    attempts: 0,
    used_at: null,
    created_at: "2026-12-11T03:00:00.000Z",
    ...overrides,
  });
}

Deno.test("reset: código certo redefine a senha e marca o código como usado", async () => {
  const client = fakeClient();
  await seedValidCode(client);
  const { r, body } = await call("reset", client, {
    email: "ana@exemplo.com",
    code: "123456",
    new_password: "Nova1234@",
  });
  assertEquals(r.status, 200);
  assertEquals(body.ok, true);
  assertEquals(client.updated.length, 1);
  assertEquals(client.updated[0].id, "user-teste-1");
  assertEquals(client.updated[0].password, "Nova1234@");
  assert(client.rows[0].used_at !== null);
});

Deno.test("reset: código errado devolve erro genérico e incrementa tentativas", async () => {
  const client = fakeClient();
  await seedValidCode(client);
  const { r, body } = await call("reset", client, {
    email: "ana@exemplo.com",
    code: "000000",
    new_password: "Nova1234@",
  });
  assertEquals(r.status, 400);
  assertEquals(body.error, "código inválido ou expirado");
  assertEquals(client.rows[0].attempts, 1);
  assertEquals(client.updated.length, 0);
  assertEquals(client.rows[0].used_at, null);
});

Deno.test("reset: código expirado devolve erro genérico e incrementa tentativas", async () => {
  const client = fakeClient();
  await seedValidCode(client, { expires_at: "2026-12-11T02:59:00.000Z" });
  const { r, body } = await call("reset", client, {
    email: "ana@exemplo.com",
    code: "123456",
    new_password: "Nova1234@",
  });
  assertEquals(r.status, 400);
  assertEquals(body.error, "código inválido ou expirado");
  assertEquals(client.rows[0].attempts, 1);
  assertEquals(client.updated.length, 0);
});

Deno.test("reset: 5 tentativas esgotadas bloqueiam o código", async () => {
  const client = fakeClient();
  await seedValidCode(client, { attempts: 5 });
  const { r, body } = await call("reset", client, {
    email: "ana@exemplo.com",
    code: "123456",
    new_password: "Nova1234@",
  });
  assertEquals(r.status, 400);
  assertEquals(body.error, "código inválido ou expirado");
  assertEquals(client.updated.length, 0);
});

Deno.test("reset: código já usado não vale de novo", async () => {
  const client = fakeClient();
  await seedValidCode(client, { used_at: "2026-12-11T03:05:00.000Z" });
  const { r, body } = await call("reset", client, {
    email: "ana@exemplo.com",
    code: "123456",
    new_password: "Nova1234@",
  });
  assertEquals(r.status, 400);
  assertEquals(body.error, "código inválido ou expirado");
  assertEquals(client.updated.length, 0);
});

Deno.test("isValidPassword: 8 a 20 caracteres, maiúscula, número e especial", () => {
  assert(isValidPassword("Abcd123@")); // 8 caracteres, vale
  assert(isValidPassword("Nova1234@"));
  assert(isValidPassword("SenhaLonga123@x")); // 15 caracteres, vale
  assert(isValidPassword("Abcd1234@efgh56789@x")); // 20 caracteres, vale
  assert(!isValidPassword("Abc123@")); // 7 caracteres, curta demais
  assert(!isValidPassword("Abcd1234@efgh56789@xy")); // 21, longa demais
  assert(!isValidPassword("abcd1234@")); // sem maiúscula
  assert(!isValidPassword("Abcdefgh@")); // sem número
  assert(!isValidPassword("Abcd1234")); // sem caractere especial
  assert(!isValidPassword(""));
});

Deno.test("reset: senha fora da regra é recusada com a mensagem padrão", async () => {
  const fracas = ["Abc123@", "abcd1234@", "Abcdefgh@", "Abcd1234", "Abcd1234@efgh56789@xy"];
  for (const fraca of fracas) {
    const client = fakeClient();
    await seedValidCode(client);
    const { r, body } = await call("reset", client, {
      email: "ana@exemplo.com",
      code: "123456",
      new_password: fraca,
    });
    assertEquals(r.status, 400, fraca);
    assertEquals(
      body.error,
      "A senha precisa ter de 8 a 20 caracteres, com pelo menos 1 letra maiúscula, 1 número e 1 caractere especial (ex.: . @).",
    );
    assertEquals(client.updated.length, 0, fraca);
  }
});

Deno.test("reset: senha válida (Abcd1234@) redefine com código certo", async () => {
  const client = fakeClient();
  await seedValidCode(client);
  const { r, body } = await call("reset", client, {
    email: "ana@exemplo.com",
    code: "123456",
    new_password: "Abcd1234@",
  });
  assertEquals(r.status, 200);
  assertEquals(body.ok, true);
  assertEquals(client.updated.length, 1);
  assertEquals(client.updated[0].password, "Abcd1234@");
  assert(client.rows[0].used_at !== null);
});

Deno.test("reset: e-mail desconhecido devolve o erro genérico", async () => {
  const client = fakeClient();
  const { r, body } = await call("reset", client, {
    email: "ninguem@exemplo.com",
    code: "123456",
    new_password: "Nova1234@",
  });
  assertEquals(r.status, 400);
  assertEquals(body.error, "código inválido ou expirado");
  assertEquals(client.updated.length, 0);
});

Deno.test("health responde ok e ação inválida é recusada", async () => {
  const client = fakeClient();
  const h = makeResetHandler({
    supabaseUrl: "https://x.supabase.co",
    serviceRoleKey: "service-role-teste",
    client,
    sendMailFn: async () => ({ ok: true, status: 200 }),
    nowFn: () => NOW,
  });
  const health = await h(
    new Request("https://x/functions/v1/auth-reset?action=health"),
  );
  assertEquals(health.status, 200);
  assertEquals((await health.json()).ok, true);
  const bad = await h(new Request(
    "https://x/functions/v1/auth-reset?action=inexistente",
    { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" },
  ));
  assertEquals(bad.status, 400);
});
