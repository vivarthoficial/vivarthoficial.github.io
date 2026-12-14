// Vivarth — e-mails automáticos (templates + envio).
// Sem efeitos colaterais na importação: só funções puras e o envio
// por provedor. O provedor é escolhido por EMAIL_PROVIDER:
//   - "gmail" (padrão): SMTP do Gmail com senha de app, remetente
//     vivarthoficial@gmail.com — funciona sem domínio próprio e sem
//     pagar nada (limite do Gmail: ~500 envios/dia). Secrets:
//     GMAIL_USER e GMAIL_APP_PASSWORD.
//   - "resend": API HTTPS da Resend — só alcança clientes com domínio
//     verificado (vivarth.com.br, depois de comprado). Secret:
//     RESEND_API_KEY. Sem domínio verificado a Resend só envia para o
//     próprio e-mail da conta (onboarding@resend.dev), por isso o
//     padrão é o Gmail até o domínio existir.
// Nenhum segredo fica no código: tudo chega por secrets do Supabase.

export const SITE_URL = "https://vivarthoficial.github.io";
export const FROM_NAME = "Vivarth";
export const GMAIL_FROM = "vivarthoficial@gmail.com";
export const WHATSAPP = "(51) 92001-2441";
export const CNPJ = "41.993.477/0001-00";

export type MailTemplate =
  | "bem-vindo"
  | "pedido-registrado"
  | "pagamento-aprovado"
  | "pagamento-falhou"
  | "cadastro-confirmado"
  | "redefinir-senha";

export const MAIL_TEMPLATES: MailTemplate[] = [
  "bem-vindo",
  "pedido-registrado",
  "pagamento-aprovado",
  "pagamento-falhou",
  "cadastro-confirmado",
  "redefinir-senha",
];

export interface MailItem {
  name: string;
  qty: number;
  price: number;
}

export interface OrderMailData {
  order_no: string;
  nome: string;
  email: string;
  address?: string | null;
  total: number;
  items: MailItem[];
  discount?: number | null;
  coupon?: string | null;
  payment?: string | null;
  /** Motivo da falha (só em pagamento-falhou). */
  motivo?: string | null;
  /** "simulado" quando o pagamento foi só uma demonstração. */
  simulado?: boolean;
}

export interface WelcomeMailData {
  nome: string;
  email: string;
  code: string;
  kit: string;
}

/** Cadastro de cliente confirmado (sem ID de consultor). */
export interface CadastroConfirmadoMailData {
  nome: string;
  email: string;
}

/** Código de redefinição de senha (6 dígitos, validade em minutos). */
export interface ResetSenhaMailData {
  nome: string;
  email: string;
  codigo: string;
  expira_minutos: number;
}

export type MailData =
  | OrderMailData
  | WelcomeMailData
  | CadastroConfirmadoMailData
  | ResetSenhaMailData;

export interface RenderedMail {
  subject: string;
  html: string;
  text: string;
}

export function isValidEmail(email: string): boolean {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(email || "").trim());
}

function esc(s: string): string {
  return String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

export function brl(v: number): string {
  return Number(v || 0).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

function itemsRows(items: MailItem[]): string {
  return items.map((i) =>
    `<tr><td style="padding:6px 8px;border-bottom:1px solid #eee">${esc(i.name)}</td>` +
    `<td style="padding:6px 8px;border-bottom:1px solid #eee;text-align:center">${i.qty}</td>` +
    `<td style="padding:6px 8px;border-bottom:1px solid #eee;text-align:right">${brl(i.price)}</td></tr>`
  ).join("");
}

function itemsText(items: MailItem[]): string {
  return items.map((i) => `  - ${i.name} x${i.qty} — ${brl(i.price)}`).join("\n");
}

function layout(title: string, bodyHtml: string): string {
  return `<!DOCTYPE html><html lang="pt-BR"><body style="font-family:Arial,sans-serif;color:#222;max-width:560px;margin:0 auto;padding:16px">` +
    `<p style="font-size:12px;letter-spacing:2px;color:#8a6d00;font-weight:800;margin:0">VIVARTH</p>` +
    `<h2 style="margin:4px 0 12px">${esc(title)}</h2>` +
    bodyHtml +
    `<hr style="border:none;border-top:1px solid #eee;margin:20px 0 10px">` +
    `<p style="font-size:12px;color:#666">Vivarth — CNPJ ${CNPJ}<br>` +
    `Site: <a href="${SITE_URL}">${SITE_URL}</a> | WhatsApp: ${WHATSAPP}<br>` +
    `Este é um e-mail automático, não responda. Para falar com a gente, use o WhatsApp acima.</p>` +
    `</body></html>`;
}

/** Dados da nota fiscal: o que a Vivarth usa para emitir a NF desta
 *  compra. Não inventa número de NF: a nota é emitida com estes dados. */
function notaFiscalSection(o: OrderMailData): { html: string; text: string } {
  const html = `<h3 style="margin:16px 0 6px">Nota fiscal — dados da compra</h3>` +
    `<p style="margin:0 0 6px">A nota fiscal desta compra é emitida pela Vivarth (CNPJ ${CNPJ}) com os dados abaixo. Guarde este e-mail como comprovante.</p>` +
    `<table style="border-collapse:collapse;width:100%;font-size:14px">` +
    `<tr><td style="padding:6px 8px;border-bottom:1px solid #eee"><b>Pedido</b></td><td style="padding:6px 8px;border-bottom:1px solid #eee">${esc(o.order_no)}</td></tr>` +
    `<tr><td style="padding:6px 8px;border-bottom:1px solid #eee"><b>Comprador</b></td><td style="padding:6px 8px;border-bottom:1px solid #eee">${esc(o.nome)}</td></tr>` +
    (o.address ? `<tr><td style="padding:6px 8px;border-bottom:1px solid #eee"><b>Endereço de entrega</b></td><td style="padding:6px 8px;border-bottom:1px solid #eee">${esc(o.address)}</td></tr>` : "") +
    `<tr><td style="padding:6px 8px;border-bottom:1px solid #eee"><b>Pagamento</b></td><td style="padding:6px 8px;border-bottom:1px solid #eee">${esc(o.payment ?? "Pix")}</td></tr>` +
    `</table>` +
    `<table style="border-collapse:collapse;width:100%;font-size:14px;margin-top:8px">` +
    `<tr><th style="text-align:left;padding:6px 8px">Produto</th><th style="padding:6px 8px">Qtd.</th><th style="text-align:right;padding:6px 8px">Preço</th></tr>` +
    itemsRows(o.items) +
    `</table>` +
    (o.discount ? `<p style="margin:8px 0 0">Desconto${o.coupon ? " (" + esc(o.coupon) + ")" : ""}: -${brl(o.discount)}</p>` : "") +
    `<p style="font-size:18px"><b>Total: ${brl(o.total)}</b></p>`;
  const text = `\nNota fiscal — dados da compra\n` +
    `A nota fiscal desta compra é emitida pela Vivarth (CNPJ ${CNPJ}) com os dados abaixo. Guarde este e-mail como comprovante.\n` +
    `Pedido: ${o.order_no}\nComprador: ${o.nome}\n` +
    (o.address ? `Endereço de entrega: ${o.address}\n` : "") +
    `Pagamento: ${o.payment ?? "Pix"}\n` +
    itemsText(o.items) + "\n" +
    (o.discount ? `Desconto${o.coupon ? " (" + o.coupon + ")" : ""}: -${brl(o.discount)}\n` : "") +
    `Total: ${brl(o.total)}\n`;
  return { html, text };
}

function isOrder(d: MailData): d is OrderMailData {
  return (d as OrderMailData).order_no !== undefined;
}

/** Gera assunto + HTML + texto de um template. Não envia nada. */
export function renderTemplate(
  template: MailTemplate,
  data: MailData,
): RenderedMail {
  if (template === "bem-vindo") {
    const d = data as WelcomeMailData;
    const link = `${SITE_URL}/#/escritorio`;
    return {
      subject: `Bem-vindo(a) à Vivarth, ${d.nome}! Seu ID é ${d.code}`,
      html: layout("Bem-vindo(a) à Vivarth!", `<p>Olá, <b>${esc(d.nome)}</b>!</p>` +
        `<p>Seu cadastro de consultor foi concluído e o pagamento do kit <b>${esc(d.kit)}</b> foi confirmado.</p>` +
        `<p style="font-size:22px">Seu ID Vivarth: <b>${esc(d.code)}</b></p>` +
        `<p>Seu link de indicação: <br><span style="word-break:break-all">${esc(`${SITE_URL}/#/consultor?indicador=${d.code}`)}</span></p>` +
        `<p>Acesse seu Escritório Virtual com seu e-mail e senha: <a href="${link}">${link}</a></p>` +
        `<p>Envie documento, foto do rosto e endereço nas Pendências do Escritório para liberar tudo.</p>`),
      text: `Bem-vindo(a) à Vivarth, ${d.nome}!\n\nSeu cadastro de consultor foi concluído e o pagamento do kit ${d.kit} foi confirmado.\n\nSeu ID Vivarth: ${d.code}\n\nSeu link de indicação: ${SITE_URL}/#/consultor?indicador=${d.code}\n\nAcesse seu Escritório Virtual com seu e-mail e senha: ${link}\n\nEnvie documento, foto do rosto e endereço nas Pendências do Escritório para liberar tudo.\n`,
    };
  }

  if (template === "cadastro-confirmado") {
    const d = data as CadastroConfirmadoMailData;
    return {
      subject: "Cadastro confirmado — bem-vindo(a) à Vivarth",
      html: layout("Cadastro confirmado!", `<p>Olá, <b>${esc(d.nome)}</b>!</p>` +
        `<p>Seu cadastro na Vivarth foi confirmado. Obrigado por se cadastrar!</p>` +
        `<p>Você já pode comprar no site entrando com seu e-mail e sua senha. Nas próximas compras, seus dados já vão estar preenchidos.</p>` +
        `<p>Acesse a loja em <a href="${SITE_URL}">${SITE_URL}</a>.</p>` +
        `<p>Se não foi você que fez este cadastro, ignore este e-mail.</p>`),
      text: `Olá, ${d.nome}!\n\nSeu cadastro na Vivarth foi confirmado. Obrigado por se cadastrar!\n\nVocê já pode comprar no site entrando com seu e-mail e sua senha. Nas próximas compras, seus dados já vão estar preenchidos.\n\nAcesse a loja em ${SITE_URL}.\n\nSe não foi você que fez este cadastro, ignore este e-mail.\n`,
    };
  }

  if (template === "redefinir-senha") {
    const d = data as ResetSenhaMailData;
    const minutos = Number(d.expira_minutos) || 15;
    return {
      subject: "Seu código para redefinir a senha — Vivarth",
      html: layout("Redefinir sua senha", `<p>Olá, <b>${esc(d.nome)}</b>!</p>` +
        `<p>Você pediu para redefinir a senha da sua conta na Vivarth. Use o código abaixo:</p>` +
        `<p style="font-size:32px;letter-spacing:6px;text-align:center"><b>${esc(d.codigo)}</b></p>` +
        `<p>Este código vale por <b>${minutos} minutos</b>. Digite o código no site para criar uma nova senha.</p>` +
        `<p><b>Não compartilhe este código com ninguém.</b> A Vivarth nunca pede sua senha ou seu código por telefone, WhatsApp ou e-mail.</p>` +
        `<p>Se não foi você que pediu, ignore este e-mail — sua senha continua a mesma.</p>`),
      text: `Olá, ${d.nome}!\n\nVocê pediu para redefinir a senha da sua conta na Vivarth. Use o código abaixo:\n\n${d.codigo}\n\nEste código vale por ${minutos} minutos. Digite o código no site para criar uma nova senha.\n\nNão compartilhe este código com ninguém. A Vivarth nunca pede sua senha ou seu código por telefone, WhatsApp ou e-mail.\n\nSe não foi você que pediu, ignore este e-mail — sua senha continua a mesma.\n`,
    };
  }

  if (!isOrder(data)) throw new Error("template de pedido sem dados do pedido");
  const o = data;
  const nf = notaFiscalSection(o);

  if (template === "pedido-registrado") {
    return {
      subject: `Pedido ${o.order_no} registrado — Vivarth`,
      html: layout(`Pedido ${o.order_no} registrado`, `<p>Olá, <b>${esc(o.nome)}</b>!</p>` +
        `<p>Recebemos seu pedido <b>${esc(o.order_no)}</b> no valor de <b>${brl(o.total)}</b>.</p>` +
        `<p>Pagamento escolhido: <b>${esc(o.payment ?? "Pix")}</b>. Assim que o pagamento for confirmado, você recebe outro e-mail e o pedido segue para entrega.</p>` +
        `<p>Acompanhe seu pedido em <a href="${SITE_URL}/#/rastrear">Rastrear Pedido</a> com o número ${esc(o.order_no)}.</p>` +
        nf.html),
      text: `Olá, ${o.nome}!\n\nRecebemos seu pedido ${o.order_no} no valor de ${brl(o.total)}.\n\nPagamento escolhido: ${o.payment ?? "Pix"}. Assim que o pagamento for confirmado, você recebe outro e-mail e o pedido segue para entrega.\n\nAcompanhe seu pedido em ${SITE_URL}/#/rastrear com o número ${o.order_no}.\n${nf.text}`,
    };
  }

  if (template === "pagamento-aprovado") {
    return {
      subject: `Pagamento aprovado — pedido ${o.order_no} (Vivarth)`,
      html: layout("Pagamento aprovado!", `<p>Olá, <b>${esc(o.nome)}</b>!</p>` +
        `<p>O pagamento do pedido <b>${esc(o.order_no)}</b> (${brl(o.total)}) foi <b>aprovado</b>${o.simulado ? " (simulação — nenhum valor foi cobrado)" : ""} e o pedido segue para entrega.</p>` +
        `<p>Acompanhe seu pedido em <a href="${SITE_URL}/#/rastrear">Rastrear Pedido</a> com o número ${esc(o.order_no)}.</p>` +
        nf.html),
      text: `Olá, ${o.nome}!\n\nO pagamento do pedido ${o.order_no} (${brl(o.total)}) foi aprovado${o.simulado ? " (simulação — nenhum valor foi cobrado)" : ""} e o pedido segue para entrega.\n\nAcompanhe seu pedido em ${SITE_URL}/#/rastrear com o número ${o.order_no}.\n${nf.text}`,
    };
  }

  // pagamento-falhou
  return {
    subject: `Não conseguimos confirmar seu pagamento — pedido ${o.order_no} (Vivarth)`,
    html: layout("Pagamento não confirmado", `<p>Olá, <b>${esc(o.nome)}</b>!</p>` +
      `<p>Não conseguimos confirmar o pagamento do pedido <b>${esc(o.order_no)}</b> (${brl(o.total)}).` +
      (o.motivo ? ` Motivo: <b>${esc(o.motivo)}</b>.` : "") + `</p>` +
      `<p>Não se preocupe: <b>nenhum valor foi cobrado</b>. Para concluir a compra, faça um novo pedido no site <a href="${SITE_URL}">${SITE_URL}</a> e pague o Pix dentro do prazo, ou fale com a gente no WhatsApp ${WHATSAPP} que a gente ajuda.</p>` +
      `<p>Se você pagou e recebeu este e-mail, responda aqui ou chame no WhatsApp informando o número do pedido.</p>`),
    text: `Olá, ${o.nome}!\n\nNão conseguimos confirmar o pagamento do pedido ${o.order_no} (${brl(o.total)}).${o.motivo ? ` Motivo: ${o.motivo}.` : ""}\n\nNão se preocupe: nenhum valor foi cobrado. Para concluir a compra, faça um novo pedido no site ${SITE_URL} e pague o Pix dentro do prazo, ou fale com a gente no WhatsApp ${WHATSAPP} que a gente ajuda.\n\nSe você pagou e recebeu este e-mail, responda aqui ou chame no WhatsApp informando o número do pedido.\n`,
  };
}

export interface MailProviderConfig {
  provider: "gmail" | "resend";
  gmailUser: string;
  gmailAppPassword: string;
  resendApiKey: string;
}

export function loadMailConfig(): MailProviderConfig {
  const provider = Deno.env.get("EMAIL_PROVIDER") === "resend"
    ? "resend"
    : "gmail";
  return {
    provider,
    gmailUser: Deno.env.get("GMAIL_USER") ?? "",
    gmailAppPassword: Deno.env.get("GMAIL_APP_PASSWORD") ?? "",
    resendApiKey: Deno.env.get("RESEND_API_KEY") ?? "",
  };
}

export interface SendInput {
  from: string;
  to: string;
  subject: string;
  html: string;
  text: string;
}

/** Envia via Gmail SMTP (Nodemailer). `transport` só existe para testes. */
export async function sendViaGmail(
  cfg: MailProviderConfig,
  mail: SendInput,
  // deno-lint-ignore no-explicit-any
  transport?: any,
): Promise<{ messageId: string | null }> {
  if (!cfg.gmailUser || !cfg.gmailAppPassword) {
    throw new Error("email-nao-configurado: defina GMAIL_USER e GMAIL_APP_PASSWORD nos secrets do Supabase");
  }
  // Import dinâmico: o Nodemailer só é carregado quando o Gmail é usado.
  const { default: nodemailer } = await import("npm:nodemailer@6.9.14");
  const t = transport ?? nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: { user: cfg.gmailUser, pass: cfg.gmailAppPassword },
  });
  const info = await t.sendMail({
    from: `${FROM_NAME} <${cfg.gmailUser}>`,
    to: mail.to,
    subject: mail.subject,
    html: mail.html,
    text: mail.text,
  });
  return { messageId: info?.messageId ?? null };
}

/** Envia via API HTTPS da Resend. `fetchFn` só existe para testes. */
export async function sendViaResend(
  cfg: MailProviderConfig,
  mail: SendInput,
  fetchFn: typeof fetch = fetch,
): Promise<{ messageId: string | null }> {
  if (!cfg.resendApiKey) {
    throw new Error("email-nao-configurado: defina RESEND_API_KEY nos secrets do Supabase");
  }
  const r = await fetchFn("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${cfg.resendApiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: mail.from,
      to: [mail.to],
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
    }),
  });
  const j = await r.json().catch(() => ({})) as Record<string, unknown>;
  if (!r.ok) {
    throw new Error("resend: " + String(j.message ?? j.error ?? r.status));
  }
  return { messageId: typeof j.id === "string" ? j.id : null };
}

/** Envia um e-mail já renderizado pelo provedor configurado. */
export async function sendMail(
  cfg: MailProviderConfig,
  mail: SendInput,
): Promise<{ messageId: string | null; provider: string }> {
  if (!isValidEmail(mail.to)) throw new Error("e-mail inválido");
  if (cfg.provider === "resend") {
    const r = await sendViaResend(cfg, mail);
    return { ...r, provider: "resend" };
  }
  const g = await sendViaGmail(cfg, mail);
  return { ...g, provider: "gmail" };
}
