// Vivarth — card-charge: avisa a função send-mail quando um pagamento
// com cartão é confirmado, para o cliente receber o e-mail na hora.
// Chamada interna com a chave service_role; nunca quebra a venda:
// qualquer erro aqui é só registrado no console e ignorado.
export async function notifyMail(
  supabaseUrl: string,
  serviceRoleKey: string,
  body: Record<string, unknown>,
): Promise<void> {
  try {
    await fetch(`${supabaseUrl}/functions/v1/send-mail`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "apikey": serviceRoleKey,
        "Authorization": `Bearer ${serviceRoleKey}`,
      },
      body: JSON.stringify(body),
    });
  } catch (e) {
    console.error("notifyMail falhou:", e);
  }
}
