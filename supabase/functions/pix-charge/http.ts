// Transporte HTTPS com certificado de cliente (mTLS), exigido pela
// API Pix (padrão do Banco Central) em todas as chamadas.
//
// ⚠️ VERIFICAÇÃO PENDENTE: o `fetch` do Deno não aceita certificado
// de cliente; este arquivo usa `node:https` (compatibilidade Node do
// Deno 2). ANTES de prometer que funciona, implantar uma função de
// teste mínima que chama o token da Efí na homologação com o
// certificado. Se o `node:https` do Deno não aceitar o certificado,
// a saída é rodar o mesmo handler num runtime Node em vez de Edge
// Function (ver pagamento-efi-preparacao.md).
import https from "node:https";
import { Buffer } from "node:buffer";

export interface HttpResult {
  status: number;
  text: string;
  json: unknown;
}

export type HttpRequestFn = (opts: {
  method: string;
  url: string;
  headers?: Record<string, string>;
  body?: string;
}) => Promise<HttpResult>;

/** HTTPS com certificado de cliente (mTLS). */
export function makeMtlsRequest(
  certPem: string,
  keyPem: string,
  timeoutMs = 15000,
): HttpRequestFn {
  return (opts) =>
    new Promise((resolve, reject) => {
      const u = new URL(opts.url);
      const req = https.request(
        {
          method: opts.method,
          hostname: u.hostname,
          port: u.port ? Number(u.port) : 443,
          path: u.pathname + u.search,
          headers: opts.headers,
          cert: certPem,
          key: keyPem,
        },
        (res) => {
          const chunks: Uint8Array[] = [];
          res.on("data", (c) => chunks.push(c as Uint8Array));
          res.on("end", () => {
            const text = new TextDecoder().decode(Buffer.concat(chunks));
            let json: unknown = null;
            try {
              json = JSON.parse(text);
            } catch {
              /* corpo vazio ou texto */
            }
            resolve({ status: res.statusCode ?? 0, text, json });
          });
        },
      );
      req.on("error", reject);
      req.setTimeout(timeoutMs, () => req.destroy(new Error("timeout")));
      if (opts.body) req.write(opts.body);
      req.end();
    });
}
