import { assertEquals } from "jsr:@std/assert@1";
import { loadConfig } from "./config.ts";
import { EfiProvider, parseEfiWebhook } from "./efi.ts";
import { BbProvider, parseBbWebhook } from "./bb.ts";
import {
  confirmKitPayment,
  confirmPixPayment,
  type KitChargeRow,
  type OrderRow,
  type PixDb,
} from "./db.ts";
import { makeHandler, type PixDeps } from "./handler.ts";
import { newTxid } from "./provider.ts";

// ---------- loadConfig: lê os segredos certos por provedor ----------
// Prova o que o config.ts implantado no Supabase não fazia: com
// PIX_PROVIDER=bb, os nomes lidos têm que ser BB_* (e não EFI_*/INTER_*
// nem PIX_KEY), e o PEM guardado com `\n` literais tem que virar quebra
// de linha real antes de ir para o mTLS.
function withEnv(vars: Record<string, string>, fn: () => void): void {
  const prev = new Map<string, string | undefined>();
  for (const [k, v] of Object.entries(vars)) {
    prev.set(k, Deno.env.get(k));
    Deno.env.set(k, v);
  }
  try {
    fn();
  } finally {
    for (const [k, v] of prev) {
      if (v === undefined) Deno.env.delete(k);
      else Deno.env.set(k, v);
    }
  }
}

Deno.test("config BB: PIX_PROVIDER=bb lê BB_APP_KEY, BB_CLIENT_ID, BB_CLIENT_SECRET, BB_CERT_PEM, BB_KEY_PEM e BB_PIX_KEY", () => {
  withEnv({
    PIX_PROVIDER: "bb",
    BB_APP_KEY: "app-key",
    BB_CLIENT_ID: "bb-id",
    BB_CLIENT_SECRET: "bb-sec",
    BB_CERT_PEM: "-----BEGIN CERTIFICATE-----\nCERT\n-----END CERTIFICATE-----",
    BB_KEY_PEM: "-----BEGIN PRIVATE KEY-----\nKEY\n-----END PRIVATE KEY-----",
    BB_PIX_KEY: "chave-pix-pj@vivarth",
  }, () => {
    const c = loadConfig();
    assertEquals(c.provider, "bb");
    assertEquals(c.appKey, "app-key");
    assertEquals(c.clientId, "bb-id");
    assertEquals(c.clientSecret, "bb-sec");
    assertEquals(
      c.certPem,
      "-----BEGIN CERTIFICATE-----\nCERT\n-----END CERTIFICATE-----",
    );
    assertEquals(
      c.keyPem,
      "-----BEGIN PRIVATE KEY-----\nKEY\n-----END PRIVATE KEY-----",
    );
    assertEquals(c.pixKey, "chave-pix-pj@vivarth");
    assertEquals(c.baseUrl, "https://api-pix.bb.com.br");
    assertEquals(c.tokenUrl, "https://oauth.bb.com.br/oauth/token");
  });
});

Deno.test("config BB: PEM guardado com \\n literais vira quebra de linha real", () => {
  withEnv({
    PIX_PROVIDER: "bb",
    BB_CERT_PEM: "-----BEGIN CERTIFICATE-----\\nCERT\\n-----END CERTIFICATE-----",
    BB_KEY_PEM: "-----BEGIN PRIVATE KEY-----\\nKEY\\n-----END PRIVATE KEY-----",
  }, () => {
    const c = loadConfig();
    assertEquals(
      c.certPem,
      "-----BEGIN CERTIFICATE-----\nCERT\n-----END CERTIFICATE-----",
    );
    assertEquals(
      c.keyPem,
      "-----BEGIN PRIVATE KEY-----\nKEY\n-----END PRIVATE KEY-----",
    );
    assertEquals(c.certPem.includes("\\n"), false);
  });
});

Deno.test("config BB: BB_BASE_URL e BB_TOKEN_URL de homologação sobrescrevem os padrões", () => {
  withEnv({
    PIX_PROVIDER: "bb",
    BB_BASE_URL: "https://api-pix.hm.bb.com.br",
    BB_TOKEN_URL: "https://oauth.hm.bb.com.br/oauth/token",
  }, () => {
    const c = loadConfig();
    assertEquals(c.baseUrl, "https://api-pix.hm.bb.com.br");
    assertEquals(c.tokenUrl, "https://oauth.hm.bb.com.br/oauth/token");
  });
});

Deno.test("config Efí/Inter: cada provedor lê os próprios segredos; desconhecido cai para Efí", () => {
  withEnv({
    PIX_PROVIDER: "efi",
    EFI_CLIENT_ID: "efi-id",
    EFI_CLIENT_SECRET: "efi-sec",
    EFI_CERT_PEM: "CERT-EFI",
    EFI_KEY_PEM: "KEY-EFI",
    EFI_PIX_KEY: "chave-efi",
  }, () => {
    const c = loadConfig();
    assertEquals(c.provider, "efi");
    assertEquals(c.clientId, "efi-id");
    assertEquals(c.clientSecret, "efi-sec");
    assertEquals(c.pixKey, "chave-efi");
    assertEquals(c.appKey, undefined);
    assertEquals(c.tokenUrl, undefined);
    assertEquals(c.baseUrl, "https://api.efipay.com.br");
  });
  withEnv({
    PIX_PROVIDER: "inter",
    INTER_CLIENT_ID: "inter-id",
    INTER_CLIENT_SECRET: "inter-sec",
    INTER_CERT_PEM: "CERT-INTER",
    INTER_KEY_PEM: "KEY-INTER",
    INTER_PIX_KEY: "chave-inter",
  }, () => {
    const c = loadConfig();
    assertEquals(c.provider, "inter");
    assertEquals(c.clientId, "inter-id");
    assertEquals(c.pixKey, "chave-inter");
    assertEquals(c.baseUrl, "https://cdpj.partners.bancointer.com.br/pix/v2");
  });
  withEnv({ PIX_PROVIDER: "qualquer-coisa", EFI_CLIENT_ID: "efi-id" }, () => {
    assertEquals(loadConfig().provider, "efi");
  });
});

// ---------- banco falso em memória ----------
function fakeDb(order: OrderRow, kit?: KitChargeRow): {
  db: PixDb;
  state: {
    confirmed: number;
    kitConfirmed: number;
    kitCodes: string[];
    events: string[];
  };
  getOrder: () => OrderRow | null;
  getKit: () => KitChargeRow | null;
} {
  const state = {
    confirmed: 0,
    kitConfirmed: 0,
    kitCodes: [] as string[],
    events: [] as string[],
  };
  let o: OrderRow | null = { ...order };
  let k: KitChargeRow | null = kit ? { ...kit } : null;
  const db: PixDb = {
    getOrderByNo: async (n) => (o && o.order_no === n ? { ...o } : null),
    getOrderByTxid: async (t) =>
      o && o.pix_txid === t ? { ...o } : null,
    saveCharge: async (_n, txid, _c, _q, _e) => {
      if (o) o = { ...o, pix_txid: txid, pix_status: "ATIVA" };
    },
    confirmOrder: async () => {
      if (!o) return "already-paid";
      if (o.pix_paid_at) return "already-paid";
      o = { ...o, pix_status: "CONCLUIDA", pix_paid_at: new Date().toISOString() };
      state.confirmed++;
      return "confirmed";
    },
    insertEvent: async (e) => {
      state.events.push(e.endToEndId);
    },
    getKitChargeByTxid: async (t) =>
      k && k.txid === t ? { ...k } : null,
    saveKitCharge: async (c) => {
      k = {
        txid: c.txid,
        consultant_id: c.consultantId,
        kit: c.kit,
        amount: c.amount,
        status: "ATIVA",
        paid_at: null,
      };
    },
    confirmKitCharge: async (txid) => {
      if (!k || k.txid !== txid) return { result: "already-paid", code: null };
      if (k.paid_at) return { result: "already-paid", code: null };
      k = { ...k, status: "CONCLUIDA", paid_at: new Date().toISOString() };
      state.kitConfirmed++;
      const code = "VIV123456";
      state.kitCodes.push(code);
      return { result: "confirmed", code };
    },
  };
  return {
    db,
    state,
    getOrder: () => o,
    getKit: () => k,
  };
}

const baseOrder: OrderRow = {
  order_no: "VIV-9999",
  total: 119.99,
  consultant_code: "VIV111111",
  buyer_consultant_id: "00000000-0000-0000-0000-000000000001",
  items: [{ id: "gold00" }],
  pix_txid: "VIVTXID123456789012345678",
  pix_status: "ATIVA",
  pix_paid_at: null,
  pix_copia_cola: "000201...",
  pix_qr_image: null,
  pix_expires_at: null,
};

const baseKit: KitChargeRow = {
  txid: "VIVKIT12345678901234567890",
  consultant_id: "00000000-0000-0000-0000-000000000002",
  kit: "Premium",
  amount: 1099.99,
  status: "ATIVA",
  paid_at: null,
};

// ---------- provedor Efí (transporte mockado) ----------
function mockEfi() {
  const calls: string[] = [];
  const p = new EfiProvider(
    {
      baseUrl: "https://api.efipay.com.br",
      tokenPath: "/oauth/token",
      clientId: "id",
      clientSecret: "sec",
      certPem: "CERT",
      keyPem: "KEY",
      pixKey: "chave@vivarth",
    },
    async (opts) => {
      calls.push(`${opts.method} ${opts.url}`);
      if (opts.url.endsWith("/oauth/token")) {
        return {
          status: 200,
          text: "{}",
          json: { access_token: "tok", expires_in: 3600 },
        };
      }
      if (opts.url.includes("/v2/loc/")) {
        return {
          status: 200,
          text: "{}",
          json: { qrcode: "000201COPIA", imagemQrcode: "iVBOR==" },
        };
      }
      if (opts.method === "GET" && opts.url.includes("/v2/cob/")) {
        return {
          status: 200,
          text: "{}",
          json: { status: "CONCLUIDA", valor: { original: "119.99" } },
        };
      }
      return {
        status: 201,
        text: "{}",
        json: {
          txid: "VIVTXID123456789012345678",
          status: "ATIVA",
          loc: { id: 1 },
          calendario: { criacao: new Date().toISOString(), expiracao: 3600 },
        },
      };
    },
  );
  return { p, calls };
}

Deno.test("criar cobrança chama PUT /v2/cob com txid e devolve copia-e-cola", async () => {
  const { p, calls } = mockEfi();
  const r = await p.createCharge({
    txid: "VIVTXID123456789012345678",
    amount: 119.99,
    pixKey: "chave@vivarth",
    expiresInSeconds: 3600,
    description: "Vivarth — Pedido VIV-9999",
    orderNo: "VIV-9999",
  });
  assertEquals(r.copiaECola, "000201COPIA");
  assertEquals(r.qrImageBase64, "iVBOR==");
  assertEquals(
    calls.some((c) =>
      c.includes("PUT https://api.efipay.com.br/v2/cob/VIVTXID123456789012345678")
    ),
    true,
  );
});

Deno.test("webhook pago confirma o pedido uma vez; duplicado não confirma de novo", async () => {
  const { db, state } = fakeDb(baseOrder);
  const ev = {
    txid: baseOrder.pix_txid!,
    endToEndId: "E2E123",
    amount: 119.99,
    raw: {},
  };
  assertEquals((await confirmPixPayment(db, ev)).result, "confirmed");
  assertEquals((await confirmPixPayment(db, ev)).result, "already-paid");
  assertEquals(state.confirmed, 1);
});

Deno.test("webhook pago de kit confirma o kit e emite o ID", async () => {
  const { db, state } = fakeDb(baseOrder, baseKit);
  const r = await confirmKitPayment(db, {
    txid: baseKit.txid,
    endToEndId: "E2E124",
    amount: 1099.99,
    raw: {},
  });
  assertEquals(r.result, "confirmed");
  assertEquals(r.code, "VIV123456");
  assertEquals(state.kitConfirmed, 1);
  assertEquals(
    (await confirmKitPayment(db, {
      txid: baseKit.txid,
      endToEndId: "E2E124",
      amount: 1099.99,
      raw: {},
    })).result,
    "already-paid",
  );
});

Deno.test("webhook com valor diferente é ignorado e não confirma", async () => {
  const { db, state } = fakeDb(baseOrder);
  assertEquals(
    (await confirmPixPayment(db, {
      txid: baseOrder.pix_txid!,
      endToEndId: "E2E125",
      amount: 10,
      raw: {},
    })).result,
    "ignored",
  );
  assertEquals(state.confirmed, 0);
});

Deno.test("webhook inválido (sem txid / sem pix) é rejeitado no parse", () => {
  let falhou = 0;
  for (const ruim of [{}, { pix: [] }, { pix: [{ txid: "x" }] }, null]) {
    try {
      parseEfiWebhook(ruim);
    } catch {
      falhou++;
    }
  }
  assertEquals(falhou, 4);
});

Deno.test("txid gerado respeita o padrão do BCB", () => {
  const t = newTxid();
  assertEquals(/^[A-Za-z0-9]{26,35}$/.test(t), true);
});

// ---------- provedor BB (transporte mockado) — espelha mockEfi ----------
// O token do BB sai de host separado (oauth.bb.com.br), com corpo
// form-urlencoded e header gw-dev-app-key; a cobrança usa a mesma
// rota BCB /pix/v2/cob, na base https://api-pix.bb.com.br.
function mockBb() {
  const calls: string[] = [];
  const tokenCalls: Array<{ body?: string; headers?: Record<string, string> }> = [];
  const p = new BbProvider(
    {
      baseUrl: "https://api-pix.bb.com.br",
      tokenUrl: "https://oauth.bb.com.br/oauth/token",
      clientId: "bb-id",
      clientSecret: "bb-sec",
      appKey: "app-key-teste",
      certPem: "CERT",
      keyPem: "KEY",
      pixKey: "chave-pix-pj@vivarth",
    },
    async (opts) => {
      calls.push(`${opts.method} ${opts.url}`);
      if (opts.url === "https://oauth.bb.com.br/oauth/token") {
        tokenCalls.push({ body: opts.body, headers: opts.headers });
        return {
          status: 200,
          text: "{}",
          // Token do BB dura ~600 s (fontes de terceiros).
          json: { access_token: "tok-bb", expires_in: 600 },
        };
      }
      if (opts.url.includes("/pix/v2/loc/")) {
        return {
          status: 200,
          text: "{}",
          json: { qrcode: "000201COPIABB", imagemQrcode: "iVBORBB==" },
        };
      }
      if (opts.method === "GET" && opts.url.includes("/pix/v2/cob/")) {
        return {
          status: 200,
          text: "{}",
          json: { status: "CONCLUIDA", valor: { original: "119.99" } },
        };
      }
      return {
        status: 201,
        text: "{}",
        json: {
          txid: "VIVTXID123456789012345678",
          status: "ATIVA",
          loc: { id: 42 },
          calendario: { criacao: new Date().toISOString(), expiracao: 3600 },
        },
      };
    },
  );
  return { p, calls, tokenCalls };
}

Deno.test("BB: criar cobrança chama PUT /pix/v2/cob com txid e devolve copia-e-cola", async () => {
  const { p, calls } = mockBb();
  const r = await p.createCharge({
    txid: "VIVTXID123456789012345678",
    amount: 119.99,
    pixKey: "chave-pix-pj@vivarth",
    expiresInSeconds: 3600,
    description: "Vivarth — Pedido VIV-9999",
    orderNo: "VIV-9999",
  });
  assertEquals(r.copiaECola, "000201COPIABB");
  assertEquals(r.qrImageBase64, "iVBORBB==");
  assertEquals(
    calls.some((c) =>
      c.includes("PUT https://api-pix.bb.com.br/pix/v2/cob/VIVTXID123456789012345678")
    ),
    true,
  );
});

Deno.test("BB: token usa form-urlencoded, scope cob/pix e header gw-dev-app-key", async () => {
  const { p, tokenCalls } = mockBb();
  await p.getCharge("VIVTXID123456789012345678");
  assertEquals(tokenCalls.length, 1);
  const t = tokenCalls[0];
  assertEquals(t.body?.includes("grant_type=client_credentials"), true);
  assertEquals(t.body?.includes("scope="), true);
  assertEquals(t.body?.includes("cob.write"), true);
  assertEquals(t.headers?.["gw-dev-app-key"], "app-key-teste");
  assertEquals(
    t.headers?.["Content-Type"],
    "application/x-www-form-urlencoded",
  );
});

Deno.test("BB: token é reutilizado dentro da validade (só 1 chamada de token)", async () => {
  const { p, tokenCalls } = mockBb();
  await p.createCharge({
    txid: "VIVTXID123456789012345678",
    amount: 119.99,
    pixKey: "chave-pix-pj@vivarth",
    expiresInSeconds: 3600,
    description: "Vivarth — Pedido VIV-9999",
    orderNo: "VIV-9999",
  });
  await p.getCharge("VIVTXID123456789012345678");
  assertEquals(tokenCalls.length, 1);
});

Deno.test("BB: webhook no padrão BCB é aceito; corpo inválido é rejeitado", () => {
  const ok = parseBbWebhook({
    pix: [{
      txid: "VIVTXID123456789012345678",
      endToEndId: "E2EBB1",
      valor: "119.99",
      horario: new Date().toISOString(),
    }],
  });
  assertEquals(ok[0].txid, "VIVTXID123456789012345678");
  assertEquals(ok[0].amount, 119.99);
  let falhou = 0;
  for (const ruim of [{}, { pix: [] }, { pix: [{ txid: "x" }] }, null]) {
    try {
      parseBbWebhook(ruim);
    } catch {
      falhou++;
    }
  }
  assertEquals(falhou, 4);
});

Deno.test("BB: registerWebhook chama PUT /pix/v2/webhook/{chave}", async () => {
  const { p, calls } = mockBb();
  await p.registerWebhook(
    "https://ayjhtartapdlsuynfqwm.supabase.co/functions/v1/pix-charge?action=webhook",
  );
  assertEquals(
    calls.some((c) =>
      c.includes(
        "PUT https://api-pix.bb.com.br/pix/v2/webhook/chave-pix-pj%40vivarth",
      )
    ),
    true,
  );
});

// ---------- handler (rotas) com deps falsas ----------
function fakeDeps(order: OrderRow, kit?: KitChargeRow): {
  deps: PixDeps;
  state: ReturnType<typeof fakeDb>["state"];
} {
  const f = fakeDb(order, kit);
  const { p } = mockEfi();
  const deps: PixDeps = {
    config: {
      provider: "efi",
      baseUrl: "https://api.efipay.com.br",
      tokenPath: "/oauth/token",
      clientId: "id",
      clientSecret: "sec",
      certPem: "CERT",
      keyPem: "KEY",
      pixKey: "chave@vivarth",
      supabaseUrl: "https://example.supabase.co",
      serviceRoleKey: "service",
    },
    provider: p,
    db: f.db,
    getUserId: async (t) => (t === "token-ok" ? "user-1" : null),
    getConsultantByUserId: async (u) =>
      u === "user-1"
        ? {
          id: "00000000-0000-0000-0000-000000000002",
          kit: "Premium",
          payment_status: null,
          code: null,
        }
        : null,
  };
  return { deps, state: f.state };
}

function fakeDepsBb(order: OrderRow, kit?: KitChargeRow): {
  deps: PixDeps;
  state: ReturnType<typeof fakeDb>["state"];
} {
  const f = fakeDb(order, kit);
  const { p } = mockBb();
  const deps: PixDeps = {
    config: {
      provider: "bb",
      baseUrl: "https://api-pix.bb.com.br",
      tokenPath: "/oauth/token",
      tokenUrl: "https://oauth.bb.com.br/oauth/token",
      appKey: "app-key-teste",
      clientId: "bb-id",
      clientSecret: "bb-sec",
      certPem: "CERT",
      keyPem: "KEY",
      pixKey: "chave-pix-pj@vivarth",
      supabaseUrl: "https://example.supabase.co",
      serviceRoleKey: "service",
    },
    provider: p,
    db: f.db,
    getUserId: async (t) => (t === "token-ok" ? "user-1" : null),
    getConsultantByUserId: async (u) =>
      u === "user-1"
        ? {
          id: "00000000-0000-0000-0000-000000000002",
          kit: "Premium",
          payment_status: null,
          code: null,
        }
        : null,
  };
  return { deps, state: f.state };
}

Deno.test("rota create (pedido) devolve copia-e-cola e salva a cobrança", async () => {
  const { deps } = fakeDeps(baseOrder);
  const h = makeHandler(deps);
  const res = await h(
    new Request("https://x/functions/v1/pix-charge?action=create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ order_no: "VIV-9999" }),
    }),
  );
  const j = await res.json() as Record<string, unknown>;
  assertEquals(res.status, 200);
  assertEquals(j.copia_e_cola, "000201COPIA");
  assertEquals(j.order_no, "VIV-9999");
});

Deno.test("rota webhook (pedido) confirma após reconsulta e ignora duplicado", async () => {
  const { deps, state } = fakeDeps(baseOrder);
  const h = makeHandler(deps);
  const body = {
    pix: [{
      txid: baseOrder.pix_txid,
      endToEndId: "E2E200",
      valor: "119.99",
      horario: new Date().toISOString(),
    }],
  };
  const call = () =>
    h(
      new Request("https://x/functions/v1/pix-charge?action=webhook", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    );
  const r1 = await (await call()).json() as {
    results: Array<{ result: string }>;
  };
  assertEquals(r1.results[0].result, "confirmed");
  const r2 = await (await call()).json() as {
    results: Array<{ result: string }>;
  };
  assertEquals(r2.results[0].result, "already-paid");
  assertEquals(state.confirmed, 1);
});

Deno.test("rota status (pedido) diz pago depois da confirmação", async () => {
  const { deps } = fakeDeps({ ...baseOrder, pix_status: "CONCLUIDA", pix_paid_at: new Date().toISOString() });
  const h = makeHandler(deps);
  const res = await h(
    new Request(
      "https://x/functions/v1/pix-charge?action=status&order_no=VIV-9999",
    ),
  );
  const j = await res.json() as Record<string, unknown>;
  assertEquals(j.paid, true);
});

Deno.test("rota create (kit) exige login e devolve QR", async () => {
  const { deps } = fakeDeps(baseOrder);
  const h = makeHandler(deps);
  const noAuth = await h(
    new Request("https://x/functions/v1/pix-charge?action=create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "kit" }),
    }),
  );
  assertEquals(noAuth.status, 401);
  const ok = await h(
    new Request("https://x/functions/v1/pix-charge?action=create", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer token-ok",
      },
      body: JSON.stringify({ kind: "kit" }),
    }),
  );
  const j = await ok.json() as Record<string, unknown>;
  assertEquals(ok.status, 200);
  assertEquals(j.kind, "kit");
  assertEquals(j.total, 1099.99);
  assertEquals(typeof j.copia_e_cola, "string");
});

Deno.test("BB: rota webhook (pedido) confirma após reconsulta e ignora duplicado", async () => {
  const { deps, state } = fakeDepsBb(baseOrder);
  const h = makeHandler(deps);
  const body = {
    pix: [{
      txid: baseOrder.pix_txid,
      endToEndId: "E2EBB200",
      valor: "119.99",
      horario: new Date().toISOString(),
    }],
  };
  const call = () =>
    h(
      new Request("https://x/functions/v1/pix-charge?action=webhook", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    );
  const r1 = await (await call()).json() as {
    results: Array<{ result: string }>;
  };
  assertEquals(r1.results[0].result, "confirmed");
  const r2 = await (await call()).json() as {
    results: Array<{ result: string }>;
  };
  assertEquals(r2.results[0].result, "already-paid");
  assertEquals(state.confirmed, 1);
});

Deno.test("BB: rota create (pedido) devolve copia-e-cola do BB", async () => {
  const { deps } = fakeDepsBb(baseOrder);
  const h = makeHandler(deps);
  const res = await h(
    new Request("https://x/functions/v1/pix-charge?action=create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ order_no: "VIV-9999" }),
    }),
  );
  const j = await res.json() as Record<string, unknown>;
  assertEquals(res.status, 200);
  assertEquals(j.copia_e_cola, "000201COPIABB");
  assertEquals(j.order_no, "VIV-9999");
});
