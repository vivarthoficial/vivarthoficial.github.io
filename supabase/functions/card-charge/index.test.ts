// Testes da função card-charge (Deno).
// Uso: deno test --allow-all index.test.ts  (a partir desta pasta)
// Unitários com banco e Cielo falsos + integração real no sandbox da
// Cielo (credenciais de TESTE da documentação oficial — sem dinheiro
// de verdade; o provedor do sandbox é simulado).
import { assertEquals } from "jsr:@std/assert@1";
import { loadConfig, type CieloConfig } from "./config.ts";
import {
  HttpCieloClient,
  type CieloClient,
  type CieloSaleResult,
  type SopTokenResult,
} from "./cielo.ts";
import {
  confirmCardPayment,
  confirmKitCardPayment,
  type CardChargeRow,
  type CardDb,
  type CardOrderRow,
} from "./db.ts";
import { makeHandler, validCpf, type CardDeps } from "./handler.ts";

const CPF_VALIDO = "12345678909";
const NOME = "Comprador Teste Cielo";

function sale(
  over: Partial<CieloSaleResult> = {},
): CieloSaleResult {
  return {
    paymentId: "pay-1",
    status: 2,
    statusLabel: "pagamento confirmado",
    returnCode: "6",
    returnMessage: "Operation Successful",
    amountCents: 10000,
    installments: 1,
    brand: "Master",
    cardLast4: "4444",
    ...over,
  };
}

// ---------- banco falso em memória ----------
function fakeDb(order: CardOrderRow, kit?: CardChargeRow): {
  db: CardDb;
  state: { confirmed: number; kitConfirmed: number; events: unknown[]; mails: number };
  getOrder: () => CardOrderRow | null;
  getKit: () => CardChargeRow | null;
} {
  const state = { confirmed: 0, kitConfirmed: 0, events: [] as unknown[], mails: 0 };
  let o: CardOrderRow | null = { ...order };
  let k: CardChargeRow | null = kit ? { ...kit } : null;
  const db: CardDb = {
    getOrderByNo: async (n) => (o && o.order_no === n ? { ...o } : null),
    getOrderByPaymentId: async (p) =>
      o && o.card_payment_id === p ? { ...o } : null,
    saveCharge: async (_n, c) => {
      if (o) {
        o = {
          ...o,
          card_payment_id: c.paymentId,
          card_status: String(c.status),
          card_brand: c.brand ?? null,
          card_last4: c.last4 ?? null,
          card_installments: c.installments ?? null,
        };
      }
    },
    confirmOrder: async () => {
      if (!o) return "already-paid";
      if (o.card_paid_at) return "already-paid";
      o = { ...o, card_status: "2", card_paid_at: new Date().toISOString() };
      state.confirmed++;
      return "confirmed";
    },
    insertEvent: async (e) => {
      state.events.push(e);
    },
    getKitChargeByPaymentId: async (p) =>
      k && k.payment_id === p ? { ...k } : null,
    getLatestKitChargeByConsultantId: async (id) =>
      k && k.consultant_id === id ? { ...k } : null,
    saveKitCharge: async (c) => {
      k = {
        payment_id: c.paymentId,
        consultant_id: c.consultantId,
        kit: c.kit,
        amount: c.amount,
        status: String(c.status),
        paid_at: null,
        brand: c.brand ?? null,
        last4: c.last4 ?? null,
        installments: c.installments ?? null,
      };
    },
    confirmKitCharge: async (paymentId) => {
      if (!k || k.payment_id !== paymentId) {
        return { result: "already-paid", code: null };
      }
      if (k.paid_at) return { result: "already-paid", code: null };
      k = { ...k, status: "2", paid_at: new Date().toISOString() };
      state.kitConfirmed++;
      return { result: "confirmed", code: "VIV123456" };
    },
  };
  return { db, state, getOrder: () => o, getKit: () => k };
}

// ---------- Cielo falsa ----------
function fakeCielo(next: CieloSaleResult, opts: {
  onCreate?: () => void;
  getSaleResult?: CieloSaleResult;
} = {}): { cielo: CieloClient; calls: { create: number; get: number; void: number } } {
  const calls = { create: 0, get: 0, void: 0 };
  const cielo: CieloClient = {
    createSale: async (_r) => {
      calls.create++;
      opts.onCreate?.();
      return { ...next };
    },
    getSale: async (_p) => {
      calls.get++;
      return { ...(opts.getSaleResult ?? next) };
    },
    voidSale: async (p) => {
      calls.void++;
      return { ...next, paymentId: p, status: 10, statusLabel: "estornado" };
    },
    sopAccessToken: async (): Promise<SopTokenResult> => ({
      merchantId: "sandbox-merchant",
      environment: "sandbox",
      accessToken: "sop-token-teste",
      scriptUrl: "https://example.invalid/sop.js",
      expiresIn: "2026-12-10T21:17:24",
    }),
  };
  return { cielo, calls };
}

const TEST_CONFIG: CieloConfig = {
  merchantId: "sandbox-merchant",
  merchantKey: "sandbox-key",
  sandbox: true,
  apiBase: "https://example.invalid",
  queryBase: "https://example.invalid",
  sopClientId: "sop-id",
  sopClientSecret: "sop-secret",
  sopAuthBase: "https://example.invalid",
  sopApiBase: "https://example.invalid",
  sopScriptUrl: "https://example.invalid/sop.js",
  supabaseUrl: "https://example.invalid",
  serviceRoleKey: "service-role-teste",
  supabaseAnonKey: "",
};

function testDeps(over: {
  order?: CardOrderRow;
  kit?: CardChargeRow;
  cieloResult?: CieloSaleResult;
  cieloOpts?: Parameters<typeof fakeCielo>[1];
  isAdminValue?: boolean;
  consultant?: { id: string; kit: string | null; payment_status: string | null; code: string | null } | null;
}): { handler: ReturnType<typeof makeHandler>; f: ReturnType<typeof fakeDb>; calls: { create: number; get: number; void: number }; mails: Array<Record<string, unknown>>; restore: () => void } {
  const order: CardOrderRow = over.order ?? {
    order_no: 'VIV-TEST-1',
    total: 100,
    customer_email: 'teste@exemplo.com',
    customer_name: NOME,
    card_payment_id: null,
    card_status: null,
    card_paid_at: null,
    card_brand: null,
    card_last4: null,
    card_installments: null,
  };
  const f = fakeDb(order, over.kit);
  const { cielo, calls } = fakeCielo(over.cieloResult ?? sale(), over.cieloOpts);
  const mails: Array<Record<string, unknown>> = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: unknown, init?: unknown) => {
    const url = String(input);
    if (url.includes('/functions/v1/send-mail')) {
      mails.push(
        JSON.parse(String((init as { body?: string }).body ?? '{}')),
      );
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    return origFetch(input as RequestInfo, init as RequestInit);
  }) as typeof fetch;
  const handler = makeHandler({
    config: TEST_CONFIG,
    cielo,
    db: f.db,
    getUserId: async () => 'user-1',
    isAdmin: async () => over.isAdminValue ?? false,
    getConsultantByUserId: async () => over.consultant ?? null,
  });
  return { handler, f, calls, mails, restore: () => { globalThis.fetch = origFetch; } };
}

async function req(
  handler: ReturnType<typeof makeHandler>,
  path: string,
  init?: RequestInit,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const r = await handler(new Request(`https://funcao.invalid${path}`, init));
  const body = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: r.status, body };
}

const CREATE_BODY = {
  order_no: "VIV-TEST-1",
  payment_token: "tok-uso-unico",
  brand: "Master",
  installments: 1,
  customer: { name: NOME, identity: CPF_VALIDO },
};

Deno.test("validCpf aceita CPF válido e recusa inválido", () => {
  assertEquals(validCpf("123.456.789-09"), true);
  assertEquals(validCpf("12345678909"), true);
  assertEquals(validCpf("11111111111"), false);
  assertEquals(validCpf("12345678900"), false);
  assertEquals(validCpf("123"), false);
});

Deno.test("create pedido confirmado marca pago e avisa por e-mail", async () => {
  const { handler, f, mails, restore } = testDeps({});
  try {
    const { status, body } = await req(handler, "?action=create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(CREATE_BODY),
    });
    assertEquals(status, 200);
    assertEquals(body.paid, true);
    assertEquals(body.status, 2);
    assertEquals(f.state.confirmed, 1);
    assertEquals(f.getOrder()?.card_paid_at !== null, true);
    assertEquals(mails.length, 1);
    assertEquals(mails[0].template, "pagamento-aprovado");
    assertEquals(mails[0].order_no, "VIV-TEST-1");
  } finally {
    restore();
  }
});

Deno.test("create pedido negado não marca pago nem avisa", async () => {
  const { handler, f, mails, restore } = testDeps({
    cieloResult: sale({ status: 3, statusLabel: "negado", returnCode: "05", returnMessage: "Not Authorized" }),
  });
  try {
    const { status, body } = await req(handler, "?action=create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(CREATE_BODY),
    });
    assertEquals(status, 200);
    assertEquals(body.paid, false);
    assertEquals(body.status, 3);
    assertEquals(body.return_code, "05");
    assertEquals(f.state.confirmed, 0);
    assertEquals(mails.length, 0);
  } finally {
    restore();
  }
});

Deno.test("create pedido pendente depois confirma no status", async () => {
  const { handler, f, mails, restore } = testDeps({
    cieloResult: sale({ status: 12, statusLabel: "pendente" }),
    cieloOpts: { getSaleResult: sale({ status: 2 }) },
  });
  try {
    const c = await req(handler, "?action=create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(CREATE_BODY),
    });
    assertEquals(c.body.paid, false);
    assertEquals(c.body.status, 12);
    assertEquals(f.state.confirmed, 0);
    const s = await req(handler, "?action=status&order_no=VIV-TEST-1");
    assertEquals(s.body.paid, true);
    assertEquals(s.body.status, 2);
    assertEquals(f.state.confirmed, 1);
    assertEquals(mails.length, 1);
    assertEquals(mails[0].template, "pagamento-aprovado");
  } finally {
    restore();
  }
});

Deno.test("create recusa CPF inválido, parcela 4x e token vazio", async () => {
  const { handler, restore } = testDeps({});
  try {
    const badCpf = await req(handler, "?action=create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...CREATE_BODY, customer: { name: NOME, identity: "11111111111" } }),
    });
    assertEquals(badCpf.status, 400);
    const badInst = await req(handler, "?action=create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...CREATE_BODY, installments: 4 }),
    });
    assertEquals(badInst.status, 400);
    const noToken = await req(handler, "?action=create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...CREATE_BODY, payment_token: "" }),
    });
    assertEquals(noToken.status, 400);
    const noOrder = await req(handler, "?action=create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...CREATE_BODY, order_no: "VIV-INEXISTENTE" }),
    });
    assertEquals(noOrder.status, 404);
  } finally {
    restore();
  }
});

Deno.test("create não cobra duas vezes com tentativa pendente", async () => {
  const { handler, calls, restore } = testDeps({
    order: {
      order_no: "VIV-TEST-1",
      total: 100,
      customer_email: "teste@exemplo.com",
      customer_name: NOME,
      card_payment_id: "pay-pendente",
      card_status: "12",
      card_paid_at: null,
      card_brand: "Master",
      card_last4: "4444",
      card_installments: 1,
    },
    cieloOpts: { getSaleResult: sale({ paymentId: "pay-pendente", status: 2 }) },
  });
  try {
    const { status, body } = await req(handler, "?action=create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(CREATE_BODY),
    });
    assertEquals(status, 200);
    assertEquals(body.paid, true);
    assertEquals(calls.create, 0);
    assertEquals(calls.get, 1);
  } finally {
    restore();
  }
});

Deno.test("create kit confirmado emite código e manda boas-vindas", async () => {
  const { handler, f, mails, restore } = testDeps({
    consultant: { id: "cons-1", kit: "Básico", payment_status: "aguardando", code: null },
  });
  try {
    const { status, body } = await req(handler, "?action=create", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer token-do-usuario",
      },
      body: JSON.stringify({ kind: "kit", ...CREATE_BODY, order_no: undefined }),
    });
    assertEquals(status, 200);
    assertEquals(body.paid, true);
    assertEquals(body.kind, "kit");
    assertEquals(body.code, "VIV123456");
    assertEquals(f.state.kitConfirmed, 1);
    assertEquals(mails.length, 1);
    assertEquals(mails[0].template, "bem-vindo");
  } finally {
    restore();
  }
});

Deno.test("webhook confirma pedido, ignora desconhecido e outros ChangeTypes", async () => {
  const { handler, f, mails, restore } = testDeps({
    order: {
      order_no: "VIV-TEST-1",
      total: 100,
      customer_email: "teste@exemplo.com",
      customer_name: NOME,
      card_payment_id: "pay-1",
      card_status: "12",
      card_paid_at: null,
      card_brand: "Master",
      card_last4: "4444",
      card_installments: 1,
    },
  });
  try {
    const ok = await req(handler, "?action=webhook", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ PaymentId: "pay-1", ChangeType: 1 }),
    });
    assertEquals(ok.status, 200);
    assertEquals(ok.body.result, "confirmed");
    assertEquals(f.state.confirmed, 1);
    assertEquals(mails.length, 1);
    // Repetir o webhook não confirma duas vezes nem manda outro e-mail.
    const again = await req(handler, "?action=webhook", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ PaymentId: "pay-1", ChangeType: 1 }),
    });
    assertEquals(again.status, 200);
    assertEquals(again.body.result, "already-paid");
    assertEquals(f.state.confirmed, 1);
    assertEquals(mails.length, 1);
    const unknown = await req(handler, "?action=webhook", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ PaymentId: "pay-desconhecido", ChangeType: 1 }),
    });
    assertEquals(unknown.status, 200);
    assertEquals(unknown.body.result, "ignored");
    const chargeback = await req(handler, "?action=webhook", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ PaymentId: "pay-1", ChangeType: 7 }),
    });
    assertEquals(chargeback.status, 200);
    assertEquals(chargeback.body.result, "ignored");
  } finally {
    restore();
  }
});

Deno.test("void: não-dono dá 403; dono cancela", async () => {
  const denied = testDeps({
    order: {
      order_no: "VIV-TEST-1",
      total: 100,
      customer_email: "teste@exemplo.com",
      customer_name: NOME,
      card_payment_id: "pay-1",
      card_status: "2",
      card_paid_at: new Date().toISOString(),
      card_brand: "Master",
      card_last4: "4444",
      card_installments: 1,
    },
  });
  try {
    const r403 = await req(denied.handler, "?action=void", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer token-usuario-comum",
      },
      body: JSON.stringify({ order_no: "VIV-TEST-1" }),
    });
    assertEquals(r403.status, 403);
    assertEquals(denied.calls.void, 0);
  } finally {
    denied.restore();
  }
  const allowed = testDeps({
    isAdminValue: true,
    order: {
      order_no: "VIV-TEST-1",
      total: 100,
      customer_email: "teste@exemplo.com",
      customer_name: NOME,
      card_payment_id: "pay-1",
      card_status: "2",
      card_paid_at: new Date().toISOString(),
      card_brand: "Master",
      card_last4: "4444",
      card_installments: 1,
    },
  });
  try {
    const r200 = await req(allowed.handler, "?action=void", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer token-do-dono",
      },
      body: JSON.stringify({ order_no: "VIV-TEST-1" }),
    });
    assertEquals(r200.status, 200);
    assertEquals(r200.body.status, 10);
    assertEquals(allowed.calls.void, 1);
  } finally {
    allowed.restore();
  }
});

Deno.test("sop-token devolve ambiente, script e token", async () => {
  const { handler, restore } = testDeps({});
  try {
    const { status, body } = await req(handler, "?action=sop-token");
    assertEquals(status, 200);
    assertEquals(body.environment, "sandbox");
    assertEquals(body.access_token, "sop-token-teste");
    assertEquals(typeof body.script_url, "string");
  } finally {
    restore();
  }
});

Deno.test("confirmCardPayment é idempotente", async () => {
  const f = fakeDb({
    order_no: "VIV-TEST-1",
    total: 100,
    customer_email: "teste@exemplo.com",
    customer_name: NOME,
    card_payment_id: "pay-1",
    card_status: "12",
    card_paid_at: null,
    card_brand: null,
    card_last4: null,
    card_installments: null,
  });
  const ev = { paymentId: "pay-1", amount: 100, raw: {} };
  assertEquals((await confirmCardPayment(f.db, ev)).result, "confirmed");
  assertEquals((await confirmCardPayment(f.db, ev)).result, "already-paid");
  assertEquals(f.state.confirmed, 1);
  const kitF = fakeDb(
    {
      order_no: "VIV-TEST-1",
      total: 100,
      customer_email: null,
      customer_name: null,
      card_payment_id: null,
      card_status: null,
      card_paid_at: null,
      card_brand: null,
      card_last4: null,
      card_installments: null,
    },
    {
      payment_id: "pay-kit-1",
      consultant_id: "cons-1",
      kit: "Básico",
      amount: 299.99,
      status: "12",
      paid_at: null,
      brand: "Master",
      last4: "4444",
      installments: 1,
    },
  );
  const kev = { paymentId: "pay-kit-1", amount: 299.99, raw: {} };
  assertEquals((await confirmKitCardPayment(kitF.db, kev)).result, "confirmed");
  assertEquals(
    (await confirmKitCardPayment(kitF.db, kev)).result,
    "already-paid",
  );
});

// ---------- integração real com o sandbox da Cielo ----------
// Cartões de teste da documentação oficial. O provedor do sandbox é
// simulado: nenhum valor é cobrado de verdade.
const TEST_MASTER = "5555555555554444"; // aprova
const TEST_VISA_NEGADO = "4012001037141112"; // nega (status 3)

async function livePaymentToken(cardNumber: string): Promise<string> {
  const cfg = loadConfig();
  const client = new HttpCieloClient(cfg);
  const sop = await client.sopAccessToken();
  const params = new URLSearchParams({
    HolderName: NOME,
    RawNumber: cardNumber,
    Expiration: "12/2030",
    SecurityCode: "123",
    EnableBinQuery: "true",
    AccessToken: sop.accessToken,
  });
  const r = await fetch(
    `${cfg.sopApiBase}/post/api/public/v1/card`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "Accept": "application/json",
      },
      body: params.toString(),
    },
  );
  const j = (await r.json()) as Record<string, unknown>;
  const token = String(j.PaymentToken ?? "");
  if (!token) throw new Error("SOP sem PaymentToken: " + JSON.stringify(j));
  return token;
}

Deno.test("sandbox: SOP devolve AccessToken válido", async () => {
  const client = new HttpCieloClient(loadConfig());
  const t = await client.sopAccessToken();
  assertEquals(t.environment, "sandbox");
  assertEquals(t.accessToken.length > 20, true);
  assertEquals(t.scriptUrl.includes("silentorderpost"), true);
});

Deno.test("sandbox: venda com PaymentToken confirma (Master de teste)", async () => {
  const token = await livePaymentToken(TEST_MASTER);
  const client = new HttpCieloClient(loadConfig());
  const s = await client.createSale({
    orderNo: "VIV-TEST-LIVE-1",
    customerName: NOME,
    customerIdentity: CPF_VALIDO,
    identityType: "CPF",
    amountCents: 10000,
    installments: 1,
    paymentToken: token,
  });
  assertEquals(s.status, 2);
  assertEquals(s.returnCode, "6");
  assertEquals(s.paymentId.length, 36);
});

Deno.test("sandbox: venda parcelada 3x confirma", async () => {
  const token = await livePaymentToken(TEST_MASTER);
  const client = new HttpCieloClient(loadConfig());
  const s = await client.createSale({
    orderNo: "VIV-TEST-LIVE-3X",
    customerName: NOME,
    customerIdentity: CPF_VALIDO,
    identityType: "CPF",
    amountCents: 8489,
    installments: 3,
    paymentToken: token,
  });
  assertEquals(s.status, 2);
  assertEquals(s.installments, 3);
});

Deno.test("sandbox: cartão Visa de teste é negado (status 3)", async () => {
  const token = await livePaymentToken(TEST_VISA_NEGADO);
  const client = new HttpCieloClient(loadConfig());
  const s = await client.createSale({
    orderNo: "VIV-TEST-LIVE-NEGADO",
    customerName: NOME,
    customerIdentity: CPF_VALIDO,
    identityType: "CPF",
    amountCents: 10000,
    installments: 1,
    paymentToken: token,
  });
  assertEquals(s.status, 3);
  assertEquals(s.returnCode, "05");
});

Deno.test("sandbox: consulta por PaymentId devolve a venda", async () => {
  const token = await livePaymentToken(TEST_MASTER);
  const client = new HttpCieloClient(loadConfig());
  const created = await client.createSale({
    orderNo: "VIV-TEST-LIVE-CONSULTA",
    customerName: NOME,
    customerIdentity: CPF_VALIDO,
    identityType: "CPF",
    amountCents: 10000,
    installments: 1,
    paymentToken: token,
  });
  const found = await client.getSale(created.paymentId);
  assertEquals(found.paymentId, created.paymentId);
  assertEquals(found.status, 2);
  assertEquals(found.amountCents, 10000);
});

Deno.test("sandbox: estorno de venda capturada (void)", async () => {
  const token = await livePaymentToken(TEST_MASTER);
  const client = new HttpCieloClient(loadConfig());
  const created = await client.createSale({
    orderNo: "VIV-TEST-LIVE-VOID",
    customerName: NOME,
    customerIdentity: CPF_VALIDO,
    identityType: "CPF",
    amountCents: 10000,
    installments: 1,
    paymentToken: token,
  });
  assertEquals(created.status, 2);
  const voided = await client.voidSale(created.paymentId);
  assertEquals([10, 11].includes(voided.status), true);
});

Deno.test("sandbox: handler create fim-a-fim com PaymentToken real", async () => {
  const token = await livePaymentToken(TEST_MASTER);
  const cfg = loadConfig();
  const f = fakeDb({
    order_no: "VIV-TEST-LIVE-HANDLER",
    total: 100,
    customer_email: "teste@exemplo.com",
    customer_name: NOME,
    card_payment_id: null,
    card_status: null,
    card_paid_at: null,
    card_brand: null,
    card_last4: null,
    card_installments: null,
  });
  const handler = makeHandler({
    config: { ...cfg, supabaseUrl: "https://example.invalid", serviceRoleKey: "x" },
    cielo: new HttpCieloClient(cfg),
    db: f.db,
    getUserId: async () => null,
    isAdmin: async () => false,
    getConsultantByUserId: async () => null,
  });
  const { status, body } = await req(handler, "?action=create", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      order_no: "VIV-TEST-LIVE-HANDLER",
      payment_token: token,
      brand: "Master",
      installments: 2,
      customer: { name: NOME, identity: CPF_VALIDO },
    }),
  });
  assertEquals(status, 200);
  assertEquals(body.paid, true);
  assertEquals(body.status, 2);
  assertEquals(body.installments, 2);
  assertEquals(f.state.confirmed, 1);
});
