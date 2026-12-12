// Vivarth — auth-reset: código de redefinição de senha por e-mail.
// Ações (?action=):
//   - request-code (POST {email}): gera um código de 6 dígitos, guarda
//     SÓ o hash SHA-256 na tabela password_reset_codes (nunca o código
//     em texto) e manda o código pelo send-mail (template
//     "redefinir-senha"). Validade: 15 minutos. Limite: no máximo
//     5 códigos por e-mail/hora e no máximo 5 tentativas por código.
//   - reset (POST {email, code, new_password}): valida o código e
//     redefine a senha com a Auth Admin API (updateUserById).
// Segurança: se o e-mail não existir no Auth, request-code responde
// como se tivesse enviado (não revela se o e-mail existe). Qualquer
// falha de validação do código devolve o erro genérico "código
// inválido ou expirado". A função é pública (não pede login — quem
// esqueceu a senha não tem como se autenticar); o CORS só libera o
// site. Só service_role acessa a tabela (RLS ligada sem políticas
// para anon/authenticated).
// servidor. Mesmo padrão da send-mail: sem serve(handler) a função
// sobe mas a chamada trava (erro 546 WORKER_RESOURCE_LIMIT).
import { createClient } from "jsr:@supabase/supabase-js@2";
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";

export const SITE_ORIGIN = "https://vivarthoficial.github.io";
export const CODE_TTL_MINUTES = 15;
export const MAX_CODES_PER_HOUR = 5;
export const MAX_ATTEMPTS_PER_CODE = 5;

// Regra única de senha da Vivarth (igual no site): de 8 a 20
// caracteres, com pelo menos 1 letra maiúscula, 1 número e 1
// caractere especial. Vale para o cadastro de compra, o cadastro de
// consultor e a redefinição de senha. Login com senha antiga não
// passa por esta validação e continua funcionando.
export const PASSWORD_RULE_MSG =
  "A senha precisa ter de 8 a 20 caracteres, com pelo menos 1 letra maiúscula, 1 número e 1 caractere especial (ex.: . @).";
export function isValidPassword(p: string): boolean {
  return p.length >= 8 && p.length <= 20 && /[A-Z]/.test(p) &&
    /[0-9]/.test(p) && /[^A-Za-z0-9]/.test(p);
}

const GENERIC_CODE_ERROR = "código inválido ou expirado";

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

export function isValidEmail(email: string): boolean {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(email || "").trim());
}

/** Código de 6 dígitos (100000–999999), gerado com crypto aleatório. */
export function generateCode(): string {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return String(100000 + (buf[0] % 900000));
}

/** Hash SHA-256 do código, em hexadecimal. Só o hash vai ao banco. */
export async function hashCode(code: string): Promise<string> {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(code),
  );
  return [...new Uint8Array(bytes)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

interface SendMailInput {
  nome: string;
  email: string;
  codigo: string;
  expira_minutos: number;
}

export function makeResetHandler(deps: {
  supabaseUrl: string;
  serviceRoleKey: string;
  // Cliente injetado (só nos testes); sem ele, cria o cliente real.
  // deno-lint-ignore no-explicit-any
  client?: any;
  // Envio injetado (só nos testes); sem ele, chama o send-mail por fetch.
  sendMailFn?: (input: SendMailInput) => Promise<{ ok: boolean; status: number }>;
  // Gerador de código injetado (só nos testes); sem ele, usa crypto.
  generateCodeFn?: () => string;
  // Relógio injetado (só nos testes); sem ele, usa a hora real.
  nowFn?: () => Date;
}) {
  const sb = deps.client ?? createClient(deps.supabaseUrl, deps.serviceRoleKey, {
    auth: { persistSession: false },
  });
  const now = deps.nowFn ?? (() => new Date());
  const genCode = deps.generateCodeFn ?? generateCode;
  const sendMail = deps.sendMailFn ?? (async (input: SendMailInput) => {
    const r = await fetch(`${deps.supabaseUrl}/functions/v1/send-mail`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${deps.serviceRoleKey}`,
        "apikey": deps.serviceRoleKey,
      },
      body: JSON.stringify({
        template: "redefinir-senha",
        data: {
          nome: input.nome,
          email: input.email,
          codigo: input.codigo,
          expira_minutos: input.expira_minutos,
        },
      }),
    });
    return { ok: r.ok, status: r.status };
  });

  return async (req: Request): Promise<Response> => {
    if (req.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }
    const url = new URL(req.url);
    if (req.method === "GET" && url.searchParams.get("action") === "health") {
      return json(200, { ok: true });
    }
    if (req.method !== "POST") return json(405, { error: "use POST" });

    const action = url.searchParams.get("action") ?? "";
    if (action !== "request-code" && action !== "reset") {
      return json(400, { error: "ação inválida" });
    }
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const email = String(body.email ?? "").trim().toLowerCase();
    if (!isValidEmail(email)) return json(400, { error: "e-mail inválido" });

    try {
      // --- localiza o usuário no Auth (sem revelar se existe) ---
      const { data: userData, error: userError } = await sb.auth.admin
        .getUserByEmail(email);
      const user = (userData as { user?: Record<string, unknown> } | null)
        ?.user ?? null;
      if (userError || !user) {
        // E-mail desconhecido: responde como se tivesse enviado.
        if (action === "reset") return json(400, { error: GENERIC_CODE_ERROR });
        return json(200, { ok: true });
      }
      const userId = String(user.id);

      if (action === "request-code") {
        // --- limite: 5 códigos por e-mail/hora ---
        const since = new Date(now().getTime() - 60 * 60 * 1000).toISOString();
        const { count } = await sb.from("password_reset_codes")
          .select("id", { count: "exact", head: true })
          .eq("user_id", userId)
          .gte("created_at", since);
        if ((count ?? 0) >= MAX_CODES_PER_HOUR) {
          return json(429, {
            error: "muitas solicitações. Tente novamente mais tarde.",
          });
        }

        const code = genCode();
        const codeHash = await hashCode(code);
        const expiresAt = new Date(
          now().getTime() + CODE_TTL_MINUTES * 60 * 1000,
        ).toISOString();
        const { error: insertError } = await sb.from("password_reset_codes")
          .insert({
            user_id: userId,
            code_hash: codeHash,
            expires_at: expiresAt,
            attempts: 0,
            used_at: null,
          });
        if (insertError) {
          console.error(insertError);
          return json(500, { error: "erro interno" });
        }

        const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
        const nome = String(
          meta.nome ?? meta.full_name ?? meta.name ?? "Cliente",
        );
        const sent = await sendMail({
          nome,
          email,
          codigo: code,
          expira_minutos: CODE_TTL_MINUTES,
        });
        if (!sent.ok) {
          return json(503, {
            error: "não foi possível enviar o código. Tente novamente mais tarde.",
          });
        }
        return json(200, { ok: true });
      }

      // --- reset: valida o código e redefine a senha ---
      const code = String(body.code ?? "").trim();
      const newPassword = String(body.new_password ?? "");
      if (!isValidPassword(newPassword)) {
        return json(400, { error: PASSWORD_RULE_MSG });
      }
      if (!/^\d{6}$/.test(code)) return json(400, { error: GENERIC_CODE_ERROR });

      const { data: row } = await sb.from("password_reset_codes")
        .select("*")
        .eq("user_id", userId)
        .is("used_at", null)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      const rec = row as Record<string, unknown> | null;
      if (!rec) return json(400, { error: GENERIC_CODE_ERROR });
      if (Number(rec.attempts ?? 0) >= MAX_ATTEMPTS_PER_CODE) {
        return json(400, { error: GENERIC_CODE_ERROR });
      }

      const triedHash = await hashCode(code);
      const expired = new Date(String(rec.expires_at)).getTime() <= now().getTime();
      if (triedHash !== rec.code_hash || expired) {
        await sb.from("password_reset_codes")
          .update({ attempts: Number(rec.attempts ?? 0) + 1 })
          .eq("id", rec.id);
        return json(400, { error: GENERIC_CODE_ERROR });
      }

      const { error: updateError } = await sb.auth.admin.updateUserById(
        userId,
        { password: newPassword },
      );
      if (updateError) {
        console.error(updateError);
        return json(500, { error: "erro interno" });
      }
      await sb.from("password_reset_codes")
        .update({ used_at: now().toISOString() })
        .eq("id", rec.id);
      return json(200, { ok: true });
    } catch (e) {
      console.error(e);
      return json(500, { error: "erro interno" });
    }
  };
}

export default function handler(req: Request): Promise<Response> {
  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  return makeResetHandler({ supabaseUrl, serviceRoleKey })(req);
}

// Entrypoint: sem isto a função sobe mas não responde (erro 546).
serve(handler);
