// Vivarth — card-charge: configuração da integração Cielo (cartão).
// As credenciais chegam por secrets do Supabase (nunca no código e
// nunca no chat). O dono entrega o MerchantId e o MerchantKey da conta
// Cielo dele (produção) e o ClientId/ClientSecret do Silent Order Post
// (portal Cielo/Braspag) na hora de ligar.
//
// Secrets: CIELO_MERCHANT_ID, CIELO_MERCHANT_KEY,
// CIELO_SOP_CLIENT_ID, CIELO_SOP_CLIENT_SECRET.
// Opcionais: CIELO_SANDBOX ("true" = sandbox, padrão; "false" =
// produção), CIELO_API_BASE, CIELO_QUERY_BASE, CIELO_SOP_AUTH_BASE,
// CIELO_SOP_API_BASE, CIELO_SOP_SCRIPT_URL.
//
// SANDBOX: com CIELO_SANDBOX=true, a função usa SEMPRE as credenciais
// de TESTE da documentação oficial da Cielo (docs.cielo.com.br) —
// são fixas, públicas e só valem no sandbox. As credenciais de
// produção, mesmo salvas nos secrets, nunca valem nos endpoints de
// sandbox (o OAuth2 do SOP devolve HTTP 400) e nunca vão para lá.
// Em produção (CIELO_SANDBOX=false) sem secrets, a função recusa
// qualquer cobrança. Nunca há secret de produção no código.
export interface CieloConfig {
  merchantId: string;
  merchantKey: string;
  sandbox: boolean;
  /** Base transacional (vendas). */
  apiBase: string;
  /** Base de consultas (por PaymentId). */
  queryBase: string;
  /** ClientId do Silent Order Post (OAuth2 Braspag). */
  sopClientId: string;
  /** ClientSecret do Silent Order Post (OAuth2 Braspag). */
  sopClientSecret: string;
  /** Base do OAuth2 do SOP. */
  sopAuthBase: string;
  /** Base da API pública do SOP (AccessToken). */
  sopApiBase: string;
  /** URL do script silentorderpost-1.0.min.js carregado no site. */
  sopScriptUrl: string;
  supabaseUrl: string;
  serviceRoleKey: string;
  /** Chave pública (anon) — só para checar admin com o JWT do usuário. */
  supabaseAnonKey: string;
}

// Credenciais de TESTE da documentação oficial da Cielo — públicas,
// fixas e válidas só no sandbox. Não são segredos de produção.
export const SANDBOX_MERCHANT_ID = "832ce400-9c97-4fe7-9d4f-0928675e36cd";
export const SANDBOX_MERCHANT_KEY =
  "IIHc5F35mO9BS1FQ64ZGaqqYPG9L1OvMh2ld8kYv";
export const SANDBOX_SOP_CLIENT_ID = "6631016d-72e6-4db1-a2d2-9cbe61464925";
export const SANDBOX_SOP_CLIENT_SECRET =
  "flY1vN/dDx/5A9g/shJoOlTEiZfb9bZrig/WtJojqMM=";

function env(name: string, fallback = ""): string {
  return Deno.env.get(name) ?? fallback;
}

export function loadConfig(): CieloConfig {
  const sandbox = env("CIELO_SANDBOX", "true").toLowerCase() !== "false";
  // Em sandbox, SEMPRE as credenciais de TESTE: as credenciais de
  // produção (salvas nos secrets) NÃO valem nos endpoints de sandbox
  // (o OAuth2 do SOP devolve HTTP 400) e nunca podem vazar para lá.
  // Em produção, só os secrets; sem eles a função recusa a cobrança.
  const merchantId = sandbox
    ? SANDBOX_MERCHANT_ID
    : env("CIELO_MERCHANT_ID");
  const merchantKey = sandbox
    ? SANDBOX_MERCHANT_KEY
    : env("CIELO_MERCHANT_KEY");
  const sopClientId = sandbox
    ? SANDBOX_SOP_CLIENT_ID
    : env("CIELO_SOP_CLIENT_ID");
  const sopClientSecret = sandbox
    ? SANDBOX_SOP_CLIENT_SECRET
    : env("CIELO_SOP_CLIENT_SECRET");
  return {
    merchantId,
    merchantKey,
    sandbox,
    apiBase: env(
      "CIELO_API_BASE",
      sandbox
        ? "https://apisandbox.cieloecommerce.cielo.com.br"
        : "https://api.cieloecommerce.cielo.com.br",
    ),
    queryBase: env(
      "CIELO_QUERY_BASE",
      sandbox
        ? "https://apiquerysandbox.cieloecommerce.cielo.com.br"
        : "https://apiquery.cieloecommerce.cielo.com.br",
    ),
    sopClientId,
    sopClientSecret,
    sopAuthBase: env(
      "CIELO_SOP_AUTH_BASE",
      sandbox
        ? "https://authsandbox.braspag.com.br"
        : "https://auth.braspag.com.br",
    ),
    sopApiBase: env(
      "CIELO_SOP_API_BASE",
      sandbox
        ? "https://transactionsandbox.pagador.com.br"
        : "https://transaction.pagador.com.br",
    ),
    sopScriptUrl: env(
      "CIELO_SOP_SCRIPT_URL",
      sandbox
        ? "https://transactionsandbox.pagador.com.br/post/Scripts/silentorderpost-1.0.min.js"
        : "https://www.pagador.com.br/post/Scripts/silentorderpost-1.0.min.js",
    ),
    supabaseUrl: env("SUPABASE_URL"),
    serviceRoleKey: env("SUPABASE_SERVICE_ROLE_KEY"),
    supabaseAnonKey: env("SUPABASE_ANON_KEY"),
  };
}

/** Preços dos kits (iguais aos publicados no site e na pix-charge).
 *  A cobrança do kit usa o preço do kit escolhido no cadastro. */
export const KIT_PRICES: Record<string, number> = {
  "Básico": 299.99,
  "Intermediário": 799.99,
  "Premium": 1099.99,
};

/** Parcelamento permitido no site: 1x a 3x sem juros. */
export const MAX_INSTALLMENTS = 3;
