// Vivarth — pix-charge: configuração da integração Pix (Efí / Inter).
// As credenciais chegam por secrets do Supabase (nunca no código e
// nunca no chat). O dono cria a aplicação no app/site do provedor e
// entrega client_id, client_secret e o certificado (ver doc).
export interface PixConfig {
  provider: "efi" | "inter";
  baseUrl: string;
  tokenPath: string;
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

/** Secrets que o dono fornece (ver pagamento-efi-preparacao.md). */
export function loadConfig(): PixConfig {
  const provider = (env("PIX_PROVIDER", "efi") === "inter"
    ? "inter"
    : "efi") as PixConfig["provider"];
  const p = provider === "efi" ? "EFI" : "INTER";
  return {
    provider,
    baseUrl: env(
      `${p}_BASE_URL`,
      provider === "efi"
        ? "https://api.efipay.com.br"
        : "https://cdpj.partners.bancointer.com.br/pix/v2",
    ),
    // Efí usa /oauth/token; o Inter usa /oauth/v2/token.
    tokenPath: env(
      `${p}_TOKEN_PATH`,
      provider === "efi" ? "/oauth/token" : "/oauth/v2/token",
    ),
    clientId: env(`${p}_CLIENT_ID`),
    clientSecret: env(`${p}_CLIENT_SECRET`),
    certPem: env(`${p}_CERT_PEM`),
    keyPem: env(`${p}_KEY_PEM`),
    pixKey: env(`${p}_PIX_KEY`),
    supabaseUrl: env("SUPABASE_URL"),
    serviceRoleKey: env("SUPABASE_SERVICE_ROLE_KEY"),
  };
}
