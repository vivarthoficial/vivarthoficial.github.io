// Vivarth — pix-charge: configuração da integração Pix (Efí / Inter / BB).
// As credenciais chegam por secrets do Supabase (nunca no código e
// nunca no chat). O dono cria a aplicação no app/site do provedor e
// entrega client_id, client_secret e o certificado (ver doc).
//
// BB (novo): a aplicação é criada no Portal Developers BB
// (developers.bb.com.br) com a API Pix. Secrets: BB_CLIENT_ID,
// BB_CLIENT_SECRET, BB_APP_KEY (Developer Application Key, header
// gw-dev-app-key), BB_CERT_PEM, BB_KEY_PEM (certificado A1 da empresa,
// parte pública cadastrada no portal), BB_PIX_KEY (chave Pix da conta PJ).
// Opcionais: BB_BASE_URL (padrão produção https://api-pix.bb.com.br) e
// BB_TOKEN_URL (padrão produção https://oauth.bb.com.br/oauth/token).
// Para homologação, definir BB_BASE_URL e BB_TOKEN_URL com os hosts
// de homologação — TODO(BB): confirmar a base Pix de homologação no
// portal antes de usar; o token de homologação é
// https://oauth.hm.bb.com.br/oauth/token.
export interface PixConfig {
  provider: "efi" | "inter" | "bb";
  baseUrl: string;
  tokenPath: string;
  /** URL completa do token — usada pelo BB (host separado do da API). */
  tokenUrl?: string;
  /** Developer Application Key (gw-dev-app-key) — só o BB usa. */
  appKey?: string;
  clientId: string;
  clientSecret: string;
  certPem: string;
  keyPem: string;
  pixKey: string;
  supabaseUrl: string;
  serviceRoleKey: string;
}

function env(name: string, fallback = ""): string {
  return Deno.env.get(name) ?? fallback;
}

/**
 * Normaliza um certificado/chave em PEM vindo de secret: o checklist do
 * deploy prevê o PEM guardado com `\n` literais (uma linha só); o
 * `node:https` precisa de quebras de linha reais. O alfabeto base64 não
 * contém `\`, então a troca nunca altera um PEM válido.
 */
function normalizePem(value: string): string {
  return value.includes("\\n") ? value.replaceAll("\\n", "\n").trim() : value;
}

/** Secrets que o dono fornece (ver pagamento-efi-preparacao.md). */
export function loadConfig(): PixConfig {
  const raw = env("PIX_PROVIDER", "efi");
  const provider = (raw === "inter" || raw === "bb" ? raw : "efi") as
    PixConfig["provider"];
  const p = provider === "efi" ? "EFI" : provider === "inter" ? "INTER" : "BB";
  const defaults = {
    efi: {
      baseUrl: "https://api.efipay.com.br",
      tokenPath: "/oauth/token",
    },
    inter: {
      baseUrl: "https://cdpj.partners.bancointer.com.br/pix/v2",
      tokenPath: "/oauth/v2/token",
    },
    bb: {
      baseUrl: "https://api-pix.bb.com.br",
      tokenPath: "/oauth/token",
    },
  } as const;
  const d = defaults[provider];
  return {
    provider,
    baseUrl: env(`${p}_BASE_URL`, d.baseUrl),
    // Efí usa /oauth/token; o Inter usa /oauth/v2/token.
    // O BB usa host separado: BB_TOKEN_URL (padrão produção).
    tokenPath: env(`${p}_TOKEN_PATH`, d.tokenPath),
    tokenUrl: provider === "bb"
      ? env("BB_TOKEN_URL", "https://oauth.bb.com.br/oauth/token")
      : undefined,
    appKey: provider === "bb" ? env("BB_APP_KEY") : undefined,
    clientId: env(`${p}_CLIENT_ID`),
    clientSecret: env(`${p}_CLIENT_SECRET`),
    certPem: normalizePem(env(`${p}_CERT_PEM`)),
    keyPem: normalizePem(env(`${p}_KEY_PEM`)),
    pixKey: env(`${p}_PIX_KEY`),
    supabaseUrl: env("SUPABASE_URL"),
    serviceRoleKey: env("SUPABASE_SERVICE_ROLE_KEY"),
  };
}
