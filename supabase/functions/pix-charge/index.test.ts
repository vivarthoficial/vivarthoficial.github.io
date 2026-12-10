import { assertEquals } from "jsr:@std/assert@1";
import { EfiProvider, parseEfiWebhook } from "./efi.ts";
import {
  confirmKitPayment,
  confirmPixPayment,
  type KitChargeRow,
  type OrderRow,
  type PixDb,
} from "./db.ts";
import { makeHandler, type PixDeps } from "./handler.ts";
import { newTxid } from "./provider.ts";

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
        Authorization: "Bearer token-ok",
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
