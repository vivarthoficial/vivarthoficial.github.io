// Teste do Pix da Cielo na Vivarth (jsdom, DOM real).
// Uso: node test.js
// Cobre: seletor de pagamento (Pix padrão, cartão 1x-3x, CPF exigido
// só com Pix), Pix manual do BB totalmente ausente, Pix da Cielo
// (pix-create mockado devolve QR + código; tela renderiza; polling
// chama pix-status; "Já paguei"; expiração; erro da função sem
// fallback; kit com Pix), formulário do cartão com classes do Silent
// Order Post, CPF inválido bloqueia, cartão de débito é recusado,
// checkout com cartão confirmado mostra "Pagamento confirmado!", sem
// opção de boleto em lugar nenhum, frete no create_order (valor,
// origem e destino), volta ao create_order original quando o SQL do
// frete ainda não foi rodado, frete zero acima de R$ 149,99, e
// preços/produtos/frete sem mudança.
const fs = require('fs');
const { JSDOM, VirtualConsole } = require('jsdom');

const HTML = fs.readFileSync(__dirname + '/index.html', 'utf-8');
// QR 1x1 (PNG) usado como qr_code_base64 falso da Cielo.
const QR_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const PIX_CODE = '00020101021226810014br.gov.bcb.pix2568pix.cielo.exemplo/qr-teste5204000053039865406119.995802BR5909VIVARTH6008BRASILIA62070503VIV6304ABCD';

const sleep = ms => new Promise(r => setTimeout(r, ms));

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fail++; console.log('  FAIL', name, extra || ''); }
}

function sbQueryStub(table) {
  const q = {};
  q.select = function() { return q; };
  q.eq = function() { return q; };
  q.order = function() { return q; };
  q.limit = function() { return q; };
  q.insert = function() { return Promise.resolve({ data: null, error: null }); };
  q.delete = function() { return q; };
  q.update = function() { return q; };
  q.maybeSingle = async () => ({ data: null, error: null });
  q.single = async () => ({ data: null, error: null });
  q.then = function(res) { return Promise.resolve({ data: [], error: null }).then(res); };
  return q;
}

function makeDom(opts) {
  opts = opts || {};
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errors.push(String(e && e.message || e)));
  const fetchCalls = [];
  const sopCalls = [];
  const sbRpcCalls = [];
  const authCalls = [];
  // Chamadas à tabela favorites (insert/delete/eq) para os testes de favorito.
  const favCalls = [];
  // Sessão padrão do teste: conta logada (o checkout exige login).
  // Para testar SEM login, passe sbSession: null explicitamente.
  const DEFAULT_SESSION = { access_token: 'tok-teste', user: { id: 'user-1', email: 'teste@exemplo.com' } };
  const pixStatusQueue = Array.isArray(opts.pixStatusQueue) ? [...opts.pixStatusQueue] : null;
  const dom = new JSDOM(HTML, {
    url: opts.url || 'https://vivarthoficial.github.io/',
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    virtualConsole: vc,
    beforeParse(window) {
      window.alert = () => {};
      window.scrollTo = () => {};
      // Supabase falso (só quando o teste pede): o script do site cria
      // o cliente a partir de window.supabase no carregamento.
      if (opts.fakeSb) {
        const fakeSb = {
          auth: {
            getSession: async () => ({ data: { session: ('sbSession' in opts) ? opts.sbSession : DEFAULT_SESSION } }),
            onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
            signOut: async () => ({}),
            signUp: async (args) => {
              authCalls.push({ method: 'signUp', email: args.email });
              if (opts.signUpError) return { data: null, error: opts.signUpError };
              if (opts.signUpExisting) return { data: { session: null, user: { id: 'user-2', email: args.email, identities: [] } }, error: null };
              if (opts.signUpNoSession) return { data: { session: null, user: { id: 'user-2', email: args.email, identities: [{ id: 'id-1' }] } }, error: null };
              return { data: { session: { access_token: 'tok-novo', user: { id: 'user-2', email: args.email } }, user: { id: 'user-2', email: args.email } }, error: null };
            },
            signInWithPassword: async (args) => {
              authCalls.push({ method: 'signInWithPassword', email: args.email });
              if (opts.signInFailTimes > 0) { opts.signInFailTimes--; return { data: null, error: { message: 'Invalid login credentials' } }; }
              if (opts.signInError) return { data: null, error: opts.signInError };
              return { data: { session: { access_token: 'tok-login', user: { id: 'user-1', email: args.email } }, user: { id: 'user-1', email: args.email } }, error: null };
            },
            resetPasswordForEmail: async () => ({}),
            updateUser: async (args) => { authCalls.push({ method: 'updateUser', password: args && args.password }); if (opts.updateUserError) return { data: null, error: opts.updateUserError }; return { data: {}, error: null }; },
          },
          rpc: async (name, args) => {
            sbRpcCalls.push({ name: name, args: args });
            if (opts.rpcErrors && name in opts.rpcErrors) return { data: null, error: opts.rpcErrors[name] };
            if (opts.rpcData && name in opts.rpcData) return { data: opts.rpcData[name], error: null };
            if (name === 'create_order') {
              // Simula o banco sem o SQL do frete rodado: a sobrecarga
              // com p_freight não existe (PGRST202) e o site tem que
              // voltar ao create_order original sem travar a venda.
              if (opts.createOrderFreightMissing && args && 'p_freight' in args) {
                return { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.create_order(p_customer_name, p_address, p_payment, p_items, p_coupon, p_consultant_code, p_customer_email, p_customer_phone, p_freight, p_freight_origin_cep, p_freight_dest_cep, p_freight_uf) in the schema cache' } };
              }
              return { data: { order_no: 'VIV-TESTE-PIX' } };
            }
            if (name === 'my_profile') return { data: opts.sbProfile || { nome: 'Teste Consultor', cpf: '12345678909', kit: 'Básico', code: 'VIV1001', payment_status: 'confirmado', status: 'aprovado', docs_status: 'pendente' } };
            if (name === 'my_is_admin') return { data: !!opts.isAdmin };
            if (name === 'choose_kit') return { data: opts.sbProfile || { nome: 'Teste Consultor', cpf: '12345678909', kit: 'Básico', payment_status: 'aguardando pagamento' } };
            if (name === 'my_customer_profile') return { data: opts.sbCustomer || null };
            if (name === 'create_customer_profile') {
              if (opts.createCustomerError) return { data: null, error: opts.createCustomerError };
              return { data: { id: 'cust-1', user_id: 'user-2', nome: args.p_nome, email: args.p_email, cpf: args.p_cpf, telefone: args.p_telefone, endereco: args.p_endereco, cep: args.p_cep, cidade: args.p_cidade || null } };
            }
            if (name === 'link_order_to_me') return { data: true };
            return { data: null };
          },
          from: (table) => {
            const q = sbQueryStub(table);
            if (table === 'orders' && opts.trackOrderRow) {
              q.maybeSingle = async () => ({ data: opts.trackOrderRow, error: null });
            }
            if (table === 'favorites') {
              // Favoritos da conta (opts.sbFavorites) + registro das
              // gravações, para os testes de coração.
              const origEq = q.eq;
              q.eq = function(col, val) { favCalls.push({ method: 'eq', col: col, val: val }); return origEq(col, val); };
              const origInsert = q.insert;
              q.insert = function(row) { favCalls.push({ method: 'insert', row: row }); return origInsert(row); };
              q.delete = function() { favCalls.push({ method: 'delete' }); return q; };
              q.then = function(res) { return Promise.resolve({ data: (opts.sbFavorites || []).map(function(id) { return { product_id: id }; }), error: null }).then(res); };
            }
            return q;
          },
          storage: { from: () => ({ upload: async () => ({ error: null }), createSignedUrl: async () => ({ data: null }) }) },
        };
        window.supabase = { createClient: function() { return fakeSb; } };
      }
      // Silent Order Post da Cielo (falso): devolve PaymentToken sem
      // sair do navegador, como o script real faz.
      window.bpSop_silentOrderPost = function(o) {
        sopCalls.push(o);
        const type = opts.sopCardType || 'Crédito';
        setTimeout(() => o.onSuccess({
          PaymentToken: 'tok-fake-123',
          Brand: 'Master',
          CardBin: '555555',
          CardLast4Digits: '4444',
          CardType: type,
        }), 10);
      };
      window.fetch = async (url, init) => {
        const u = String(url);
        const body = (init && init.body) || '';
        fetchCalls.push({ url: u, body: body, headers: (init && init.headers) || {} });
        if (u.includes('viacep.com.br')) {
          return { ok: true, status: 200, json: async () => ({ localidade: 'Porto Alegre', uf: 'RS' }) };
        }
        if (u.includes('card-charge') && u.includes('action=pix-create')) {
          if (opts.pixCreateError) {
            return { ok: false, status: opts.pixCreateError.status || 500, json: async () => ({ error: opts.pixCreateError.error || 'Falha na Cielo' }) };
          }
          const reqBody = JSON.parse(body || '{}');
          const r = Object.assign({
            paid: false, payment_id: 'pix-fake-1', status: 1, status_label: 'aguardando pagamento',
            qr_code_base64: QR_B64, qr_code_string: PIX_CODE, txid: 'VIVTESTEPIX',
            expires_at: new Date(Date.now() + 30 * 60000).toISOString(),
            amount_cents: 11999, order_no: reqBody.order_no || 'VIV-TESTE-PIX',
          }, opts.pixCreate || {});
          if (reqBody.kind === 'kit') { r.kind = 'kit'; delete r.order_no; }
          return { ok: true, status: 200, json: async () => r };
        }
        if (u.includes('card-charge') && u.includes('action=pix-status')) {
          let paid;
          if (pixStatusQueue && pixStatusQueue.length) paid = pixStatusQueue.shift();
          else paid = !!opts.pixStatusPaid;
          const isKit = u.includes('kind=kit');
          return { ok: true, status: 200, json: async () => (isKit ? { kind: 'kit', paid: paid, code: paid ? 'VIV1001' : null } : { paid: paid, payment_id: 'pix-fake-1', status: paid ? 2 : 1 }) };
        }
        if (u.includes('card-charge') && u.includes('sop-token')) {
          return { ok: true, status: 200, json: async () => ({ merchant_id: 'sandbox-merchant', environment: 'sandbox', access_token: 'sop-at-fake', script_url: 'https://example.invalid/sop.js' }) };
        }
        if (u.includes('card-charge') && u.includes('action=create')) {
          const reqBody = JSON.parse(body || '{}');
          return { ok: true, status: 200, json: async () => (opts.cardCreate || { paid: true, payment_id: 'pay-fake-1', status: 2, status_label: 'pagamento confirmado', return_code: '6', return_message: 'Operation Successful', amount_cents: 10000, installments: reqBody.installments || 1, brand: 'Master', last4: '4444' }) };
        }
        if (u.includes('card-charge') && u.includes('action=status')) {
          return { ok: true, status: 200, json: async () => ({ paid: true, payment_id: 'pay-fake-1', status: 2 }) };
        }
        if (u.includes('send-mail')) {
          return { ok: true, status: 200, json: async () => ({ ok: true }) };
        }
        if (u.includes('auth-reset') && u.includes('action=request-code')) {
          return { ok: true, status: 200, json: async () => ({ ok: true }) };
        }
        if (u.includes('auth-reset') && u.includes('action=reset')) {
          if (opts.resetError) return { ok: false, status: 400, json: async () => ({ error: opts.resetError }) };
          return { ok: true, status: 200, json: async () => ({ ok: true }) };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      };
    }
  });
  return { dom, errors, fetchCalls, sopCalls, sbRpcCalls, authCalls, favCalls };
}

function setVal(dom, id, v) {
  const el = dom.window.document.getElementById(id);
  if (!el) throw new Error('campo ausente: ' + id);
  el.value = v;
  el.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
}

// Coloca um produto na sacola pela interface (modal do produto).
async function addProduct(dom, id) {
  dom.window.openModal(id);
  await sleep(50);
  dom.window.document.getElementById('mBuy').click();
  await sleep(50);
}

async function fillCheckout(dom, pay, cpf) {
  setVal(dom, 'ckNome', 'Teste Comprador');
  setVal(dom, 'ckEnd', 'Rua Teste');
  setVal(dom, 'ckNumero', '123');
  setVal(dom, 'ckBairro', 'Centro');
  setVal(dom, 'ckCidade', 'Porto Alegre');
  setVal(dom, 'ckUf', 'RS');
  setVal(dom, 'ckCep', '90010000');
  setVal(dom, 'ckEmail', 'teste@exemplo.com');
  setVal(dom, 'ckFone', '(11) 99999-9999');
  setVal(dom, 'ckCpf', cpf === undefined ? '12345678909' : cpf);
  if (pay) {
    const radio = dom.window.document.querySelector('input[name="ckPayRadio"][value="' + pay + '"]');
    if (!radio) throw new Error('radio de pagamento ausente: ' + pay);
    radio.click();
    await sleep(30);
  }
}

(async () => {
  console.log('== seletor de pagamento ==');
  {
    const { dom } = makeDom();
    await sleep(200);
    const doc = dom.window.document;
    const radios = [...doc.querySelectorAll('input[name="ckPayRadio"]')].map(r => r.value);
    check('seletor tem Pix e Cartão de crédito', radios.length === 2 && radios.includes('Pix') && radios.includes('Cartão de crédito'), radios.join(','));
    check('Pix é o padrão', doc.getElementById('ckPay').value === 'Pix');
    check('nota fala dos dois meios', (doc.getElementById('ckPayNote').textContent || '').includes('Pix') && (doc.getElementById('ckPayNote').textContent || '').includes('QR Code'));
    check('nota do Pix sem citar operadora', /Pix/.test(doc.getElementById('ckPayNote').textContent || '') && !/Cielo/.test(doc.getElementById('ckPayNote').textContent || ''));
    const cpfWrap = doc.getElementById('ckCpfWrap');
    check('campo CPF existe no checkout', !!doc.getElementById('ckCpf'));
    check('campo CPF visível com Pix (padrão)', !!cpfWrap && cpfWrap.style.display !== 'none');
    const cardRadio = doc.querySelector('input[name="ckPayRadio"][value="Cartão de crédito"]');
    cardRadio.click();
    await sleep(30);
    check('escolher cartão muda ckPay', doc.getElementById('ckPay').value === 'Cartão de crédito');
    check('nota do cartão fala de 3x sem juros', (doc.getElementById('ckPayNote').textContent || '').includes('3x sem juros'));
    check('campo CPF continua com cartão (CPF é obrigatório para a nota fiscal)', cpfWrap.style.display !== 'none');
    const pixRadio = doc.querySelector('input[name="ckPayRadio"][value="Pix"]');
    pixRadio.click();
    await sleep(30);
    check('voltar para Pix restaura ckPay', doc.getElementById('ckPay').value === 'Pix');
    check('campo CPF volta com Pix', cpfWrap.style.display !== 'none');
    dom.window.close();
  }

  console.log('== sem boleto em lugar nenhum ==');
  {
    const { dom } = makeDom();
    await sleep(200);
    const doc = dom.window.document;
    const text = doc.body.innerText || doc.body.textContent;
    check('nenhum "Pagar com boleto"', !/pagar com boleto/i.test(text));
    check('nenhum botão de boleto', ![...doc.querySelectorAll('button')].some(b => /boleto/i.test(b.textContent || '') && !/sem boleto/i.test(b.textContent || '')));
    const payValues = [...doc.querySelectorAll('input[name="ckPayRadio"]')].map(r => r.value);
    check('só Pix e cartão como meios de pagamento', payValues.length === 2);
    dom.window.close();
  }

  console.log('== Pix manual do BB totalmente ausente ==');
  {
    const banned = ['MANUAL_PIX_KEY', 'manualPix', 'pixEmv', 'pixDemoCode', 'pixManualCode',
      'manualPixCharge', 'simulatedPixCharge', 'vivarth-demo', 'DEMONSTRAÇÃO',
      'Banco do Brasil', 'REAL_PIX_ENABLED', 'pix-charge', 'qrserver.com',
      'confirm_kit_payment_simulated', 'Pagar com Pix (simulado)', 'Pagamento simulado'];
    for (const t of banned) {
      check('sem "' + t + '" no index.html', !HTML.includes(t));
    }
    check('sem "simulado" no index.html', !/simulado/i.test(HTML));
    check('sem "demonstração" em contexto de Pix', !HTML.includes('DEMONSTRAÇÃO') && !HTML.includes('QR Code de demonstração') && !HTML.includes('demonstração — não pague'));
    check('sem confirmação de Pix pelo WhatsApp', !/confirme .* pelo WhatsApp|pague com Pix pelo WhatsApp/i.test(HTML));
  }

  console.log('== Pix da Cielo — checkout completo (Supabase simulado) ==');
  {
    const { dom, errors, fetchCalls } = makeDom({ fakeSb: true, pixStatusQueue: [true] });
    await sleep(200);
    await addProduct(dom, 'gold00');
    await fillCheckout(dom, 'Pix', '12345678909');
    dom.window.document.getElementById('ckConfirmBtn').click();
    await sleep(800);
    const doc = dom.window.document;
    const modal = doc.getElementById('pixQrModal');
    check('tela de Pix aparece', !!modal, 'sem pixQrModal');
    check('sem erros de JS na página', errors.length === 0, errors.join(' | ').slice(0, 300));
    const create = fetchCalls.find(c => c.url.includes('action=pix-create'));
    check('chamou card-charge pix-create', !!create);
    if (create) {
      const b = JSON.parse(create.body);
      check('pix-create usa order_no da loja', b.order_no === 'VIV-TESTE-PIX', create.body.slice(0, 160));
      check('pix-create envia nome + CPF do cliente', b.customer && b.customer.name === 'Teste Comprador' && b.customer.identity === '12345678909', create.body.slice(0, 160));
      check('pix-create vai para card-charge (não pix-charge)', create.url.includes('/functions/v1/card-charge'));
    }
    if (modal) {
      const txt = modal.textContent || '';
      check('selo é só Pix, sem operadora', /Pix/.test(txt) && !/Cielo/.test(txt));
      check('sem banner de demonstração', !/DEMONSTRAÇÃO/i.test(txt));
      check('sem menção ao Banco do Brasil', !/Banco do Brasil/.test(txt));
      const img = doc.querySelector('#pixQrModal img[alt="QR Code Pix"]');
      check('QR Code é a imagem base64 da Cielo', !!img && (img.getAttribute('src') || '').startsWith('data:image/png;base64,' + QR_B64));
      const code = (doc.getElementById('pixCopiaCola') || {}).textContent || '';
      check('código copia-e-cola é o da Cielo', code === PIX_CODE, code.slice(0, 60));
      check('mostra total do Pix (amount_cents)', /R\$ 119,99/.test(txt), txt.slice(0, 200));
      check('status é Aguardando pagamento…', /Aguardando pagamento/.test(txt));
      check('validade com contagem regressiva', /expira em \d\d:\d\d/.test(txt), (doc.getElementById('pixQrValidity') || {}).textContent || '');
      check('botão Já paguei existe', !!doc.getElementById('pixQrCheckBtn'));
      check('botão Copiar existe', !!doc.getElementById('pixQrCopyBtn'));
    }
    await sleep(7000);
    const ok = (doc.getElementById('ckOk') || {}).textContent || '';
    check('polling aprovou: Pagamento confirmado!', /Pagamento confirmado/i.test(ok), ok.slice(0, 120));
    check('polling chamou pix-status', fetchCalls.some(c => c.url.includes('action=pix-status') && c.url.includes('order_no=VIV-TESTE-PIX')));
    check('modal fechou após aprovar', !doc.getElementById('pixQrModal'));
    dom.window.close();
  }

  console.log('== Pix da Cielo — polling consulta até aprovar ==');
  {
    const { dom, fetchCalls } = makeDom({ fakeSb: true, pixStatusQueue: [false, true] });
    await sleep(200);
    await addProduct(dom, 'gold00');
    await fillCheckout(dom, 'Pix', '12345678909');
    dom.window.document.getElementById('ckConfirmBtn').click();
    await sleep(800);
    check('tela de Pix aparece', !!dom.window.document.getElementById('pixQrModal'));
    await sleep(11500);
    const ok = (dom.window.document.getElementById('ckOk') || {}).textContent || '';
    check('aprovou após 2ª consulta', /Pagamento confirmado/i.test(ok), ok.slice(0, 120));
    const polls = fetchCalls.filter(c => c.url.includes('action=pix-status'));
    check('pix-status chamado 2 vezes', polls.length === 2, 'chamadas=' + polls.length);
    dom.window.close();
  }

  console.log('== Pix da Cielo — Já paguei verifica agora ==');
  {
    const { dom } = makeDom({ fakeSb: true, pixStatusPaid: true });
    await sleep(200);
    await addProduct(dom, 'gold00');
    await fillCheckout(dom, 'Pix', '12345678909');
    dom.window.document.getElementById('ckConfirmBtn').click();
    await sleep(800);
    const btn = dom.window.document.getElementById('pixQrCheckBtn');
    check('botão Já paguei existe', !!btn);
    if (btn) btn.click();
    await sleep(2500);
    const ok = (dom.window.document.getElementById('ckOk') || {}).textContent || '';
    check('Já paguei aprovou o pedido', /Pagamento confirmado/i.test(ok), ok.slice(0, 120));
    dom.window.close();
  }

  console.log('== Pix da Cielo — pix-create já pago aprova direto ==');
  {
    const { dom } = makeDom({ fakeSb: true, pixCreate: { paid: true, payment_id: 'pix-fake-9', status: 2, status_label: 'pagamento confirmado', qr_code_base64: null, qr_code_string: null, expires_at: null, amount_cents: 11999, order_no: 'VIV-TESTE-PIX' } });
    await sleep(200);
    await addProduct(dom, 'gold00');
    await fillCheckout(dom, 'Pix', '12345678909');
    dom.window.document.getElementById('ckConfirmBtn').click();
    await sleep(800);
    const ok = (dom.window.document.getElementById('ckOk') || {}).textContent || '';
    check('mostra Pagamento confirmado!', /Pagamento confirmado/i.test(ok), ok.slice(0, 120));
    check('não abre a tela de Pix', !dom.window.document.getElementById('pixQrModal'));
    dom.window.close();
  }

  console.log('== Pix da Cielo — erro da função sem QR nem fallback ==');
  {
    const { dom, fetchCalls } = makeDom({ fakeSb: true, pixCreateError: { status: 500, error: 'Cielo indisponível' } });
    await sleep(200);
    await addProduct(dom, 'gold00');
    await fillCheckout(dom, 'Pix', '12345678909');
    dom.window.document.getElementById('ckConfirmBtn').click();
    await sleep(800);
    const doc = dom.window.document;
    const ok = (doc.getElementById('ckOk') || {}).textContent || '';
    check('pedido continua registrado', /Pedido registrado/i.test(ok), ok.slice(0, 160));
    check('mensagem de erro clara', /Não foi possível gerar o Pix/i.test(ok) && /Cielo indisponível/.test(ok), ok.slice(0, 160));
    check('não abre tela de Pix', !doc.getElementById('pixQrModal'));
    check('não há QR nem código na página', !doc.querySelector('#pixQrModal img') && !doc.getElementById('pixCopiaCola'));
    check('não oferece WhatsApp nem fallback manual', !/WhatsApp|DEMONSTRAÇÃO|simulado/i.test(ok));
    check('pix-create foi tentado', fetchCalls.some(c => c.url.includes('action=pix-create')));
    dom.window.close();
  }

  console.log('== Pix da Cielo — expiração do QR ==');
  {
    const { dom } = makeDom({ fakeSb: true, pixCreate: { expires_at: new Date(Date.now() + 2000).toISOString() } });
    await sleep(200);
    await addProduct(dom, 'gold00');
    await fillCheckout(dom, 'Pix', '12345678909');
    dom.window.document.getElementById('ckConfirmBtn').click();
    await sleep(800);
    check('tela de Pix aparece', !!dom.window.document.getElementById('pixQrModal'));
    await sleep(3500);
    const doc = dom.window.document;
    const st = (doc.getElementById('pixQrStatus') || {}).textContent || '';
    const va = (doc.getElementById('pixQrValidity') || {}).textContent || '';
    check('status avisa QR expirado', /QR Code expirado/i.test(st), st);
    check('validade marca Expirado', /Expirado/.test(va), va);
    dom.window.close();
  }

  console.log('== Pix da Cielo — CPF inválido bloqueia o checkout ==');
  {
    const { dom, fetchCalls } = makeDom({ fakeSb: true });
    await sleep(200);
    await addProduct(dom, 'gold00');
    await fillCheckout(dom, 'Pix', '11111111111');
    dom.window.document.getElementById('ckConfirmBtn').click();
    await sleep(500);
    const ok = (dom.window.document.getElementById('ckOk') || {}).textContent || '';
    check('pede CPF válido', /Informe um CPF válido/i.test(ok), ok.slice(0, 120));
    check('não chamou pix-create com CPF inválido', !fetchCalls.some(c => c.url.includes('action=pix-create')));
    check('não abre tela de Pix', !dom.window.document.getElementById('pixQrModal'));
    dom.window.close();
  }

  console.log('== Pix da Cielo — checkout sem Supabase avisa sem quebrar ==');
  {
    const { dom, fetchCalls } = makeDom();
    await sleep(200);
    await addProduct(dom, 'gold00');
    await fillCheckout(dom, 'Pix', '12345678909');
    dom.window.document.getElementById('ckConfirmBtn').click();
    await sleep(800);
    const doc = dom.window.document;
    const ok = (doc.getElementById('ckOk') || {}).textContent || '';
    check('pedido registrado com Pix', /Pedido registrado/i.test(ok));
    check('avisa que Pix precisa de conexão', /precisa da conexão/i.test(ok), ok.slice(0, 160));
    check('não chamou pix-create sem Supabase', !fetchCalls.some(c => c.url.includes('pix-create')));
    check('não abre tela de Pix', !doc.getElementById('pixQrModal'));
    dom.window.close();
  }

  console.log('== Pix da Cielo — kit com Pix ==');
  {
    const { dom, errors, fetchCalls } = makeDom({
      fakeSb: true,
      sbSession: { access_token: 'tok-kit', user: { id: 'user-1', email: 'teste@exemplo.com' } },
      sbProfile: { nome: 'Teste Consultor', cpf: '12345678909', kit: 'Básico', code: 'VIV1001', payment_status: 'confirmado', status: 'aprovado', docs_status: 'pendente' },
      pixStatusQueue: [true],
    });
    await sleep(300);
    dom.window.selectKit('Básico');
    await sleep(50);
    dom.window.payKitCurrent('Pix');
    await sleep(800);
    const doc = dom.window.document;
    const modal = doc.getElementById('pixQrModal');
    check('tela de Pix do kit aparece', !!modal, 'sem pixQrModal');
    check('sem erros de JS na página', errors.length === 0, errors.join(' | ').slice(0, 300));
    const create = fetchCalls.find(c => c.url.includes('action=pix-create'));
    check('kit chamou pix-create', !!create);
    if (create) {
      const b = JSON.parse(create.body);
      check('kit envia kind=kit', b.kind === 'kit', create.body.slice(0, 160));
      check('kit envia CPF do cadastro', b.customer && b.customer.identity === '12345678909', create.body.slice(0, 160));
      const auth = (create.headers && create.headers.Authorization) || '';
      check('kit usa Bearer do usuário logado', auth === 'Bearer tok-kit', auth);
    }
    await sleep(7000);
    const payOk = (doc.getElementById('payOk') || {}).textContent || '';
    check('kit pago: ID emitido', /Pagamento confirmado/.test(payOk) && /VIV1001/.test(payOk), payOk.slice(0, 160));
    check('kit não diz simulado', !/simulado/i.test(payOk));
    check('modal fechou após aprovar', !doc.getElementById('pixQrModal'));
    dom.window.close();
  }

  console.log('== Pix da Cielo — kit com Pix falha sem fallback ==');
  {
    const { dom } = makeDom({
      fakeSb: true,
      sbSession: { access_token: 'tok-kit', user: { id: 'user-1', email: 'teste@exemplo.com' } },
      pixCreateError: { status: 500, error: 'Cielo indisponível' },
    });
    await sleep(300);
    dom.window.selectKit('Básico');
    await sleep(50);
    dom.window.payKitCurrent('Pix');
    await sleep(800);
    const payOk = (dom.window.document.getElementById('payOk') || {}).textContent || '';
    check('kit avisa que não gerou o Pix', /Não foi possível gerar o Pix/i.test(payOk), payOk.slice(0, 160));
    check('kit não abre tela de Pix', !dom.window.document.getElementById('pixQrModal'));
    dom.window.close();
  }

  console.log('== Pix da Cielo — kit sem conexão avisa ==');
  {
    const { dom } = makeDom();
    await sleep(200);
    dom.window.payKitCurrent('Pix');
    await sleep(200);
    const payOk = (dom.window.document.getElementById('payOk') || {}).textContent || '';
    check('kit sem Supabase avisa que precisa de conexão', /precisa da conexão/i.test(payOk), payOk.slice(0, 120));
    dom.window.close();
  }

  console.log('== checkout com cartão (local, sem Supabase) avisa sem quebrar ==');
  {
    const { dom, fetchCalls } = makeDom();
    await sleep(200);
    await addProduct(dom, 'gold00');
    await fillCheckout(dom, 'Cartão de crédito');
    dom.window.document.getElementById('ckConfirmBtn').click();
    await sleep(800);
    const doc = dom.window.document;
    const ok = (doc.getElementById('ckOk') || {}).textContent || '';
    check('pedido registrado com cartão', /Pedido registrado/i.test(ok));
    check('avisa que cartão precisa de conexão', /precisa da conexão/i.test(ok));
    check('não chamou card-charge sem Supabase', !fetchCalls.some(c => c.url.includes('card-charge')));
    dom.window.close();
  }

  console.log('== formulário do cartão (SOP) ==');
  {
    const { dom, fetchCalls, sopCalls } = makeDom();
    await sleep(200);
    const w = dom.window;
    let token = null;
    w.showCardForm({ label: 'Pedido VIV-TESTE', total: 100, onToken: t => { token = t; } });
    await sleep(50);
    const doc = w.document;
    check('modal do cartão abre', !!doc.getElementById('cardModal'));
    const inst = [...doc.querySelectorAll('#cardInst option')].map(o => o.value);
    check('parcelas 1x a 3x', inst.join(',') === '1,2,3', inst.join(','));
    check('3x mostra valor sem juros', /3x de R\$ 33,33 sem juros/.test(doc.getElementById('cardInst').textContent));
    check('campos têm classes do SOP', !!doc.querySelector('.bp-sop-cardholdername') && !!doc.querySelector('.bp-sop-cardnumber') && !!doc.querySelector('.bp-sop-cardexpirationdate') && !!doc.querySelector('.bp-sop-cardcvv'));
    setVal(dom, 'cardHolder', 'Comprador Teste Cielo');
    setVal(dom, 'cardNumber', '5555555555554444');
    setVal(dom, 'cardExp', '122030');
    check('validade vira MM/AAAA', doc.getElementById('cardExp').value === '12/2030', doc.getElementById('cardExp').value);
    setVal(dom, 'cardCvv', '123');
    setVal(dom, 'cardCpf', '12345678909');
    doc.getElementById('cardPayBtn').click();
    await sleep(300);
    check('SOP chamado com o token', sopCalls.length === 1 && sopCalls[0].accessToken === 'sop-at-fake', 'sopCalls=' + sopCalls.length);
    check('SOP em sandbox, sem tokenizar no servidor', sopCalls[0] && sopCalls[0].environment === 'sandbox' && sopCalls[0].enableTokenize === false);
    check('onToken recebe PaymentToken + CPF + parcelas', !!token && token.paymentToken === 'tok-fake-123' && token.cpf === '12345678909' && token.installments === 1, JSON.stringify(token));
    check('modal fecha após tokenizar', !doc.getElementById('cardModal'));

    // Home espelhando o modelo: benefícios, atalhos e prateleiras (2026-12-11)
    check('topo: faixa só com frete grátis', /Frete grátis a partir de/.test(w.document.querySelector('.topBenefits').textContent) && !/3x sem juros|Pix/.test(w.document.querySelector('.topBenefits').textContent));
    check('sem faixa de linhas com imagens depois do letreiro (pedido do dono)', !w.document.querySelector('.catShortcuts') && !w.document.querySelector('.catShort') && !!w.document.querySelector('nav a[href="#/perfumes-autorais"]'));
    w.render(); await sleep(30);
    check('prateleira Lançamentos Viva Art com os 10', w.document.querySelectorAll('#shelfVivaArt .card').length === 10);
    // Linha Gold numerada 00-99 (dono, 12/12/2026)
    w.location.hash = '#/linha-gold'; w.route(); await sleep(30);
    check('Linha Gold: seletor masculino 00-49, foto fixa e detalhes visíveis', w.document.querySelectorAll('#goldStrip .goldChip').length === 50 && !w.document.getElementById('goldTableBody') && /Coleção Vivarth Gold/.test(w.document.getElementById('view-gold').textContent) && !/perfume inspirado/.test(w.document.querySelector('.goldHead').textContent) && /Nº 00/.test(w.document.getElementById('goldSelName').textContent) && /Sauvage/.test(w.document.getElementById('goldSelRef').textContent) && /Notas olfativas/.test(w.document.getElementById('goldDetail').textContent) && w.document.querySelectorAll('#goldDetail .regua').length===4 && /fixação média de 8 horas/.test(w.document.getElementById('goldDetail').textContent) && !/Modo de Usar/.test(w.document.getElementById('goldDetail').textContent));
    const goldPhotoM = w.document.getElementById('goldPhotoM'), goldSrcM = goldPhotoM.getAttribute('src');
    w.goldStep(1); await sleep(20);
    check('Linha Gold: trocar número muda nome/referência sem trocar a foto', /Nº 01/.test(w.document.getElementById('goldSelName').textContent) && /Bleu de Chanel/.test(w.document.getElementById('goldSelRef').textContent) && w.document.getElementById('goldPhotoM')===goldPhotoM && goldPhotoM.getAttribute('src')===goldSrcM && goldPhotoM.style.display!=='none');
    w.goldTab('F'); await sleep(20);
    check('Linha Gold: seletor feminino 50-99 com foto feminina fixa', w.document.querySelectorAll('#goldStrip .goldChip').length === 50 && /Nº 50/.test(w.document.getElementById('goldSelName').textContent) && /Sabah Al Ward/.test(w.document.getElementById('goldSelRef').textContent) && w.document.getElementById('goldPhotoF').style.display!=='none' && w.document.getElementById('goldPhotoM').style.display==='none');
    const gi = w.document.getElementById('goldNumInput'); gi.value = '37'; w.goldSearch(); await sleep(20);
    check('Linha Gold: digitar 37 mostra número, referência, preço e detalhes', /Nº 37/.test(w.document.getElementById('goldSelName').textContent) && /Oud for Greatness/.test(w.document.getElementById('goldSelRef').textContent) && /119,99/.test(w.document.getElementById('goldSelPrice').textContent) && /Notas olfativas/.test(w.document.getElementById('goldDetail').textContent) && w.document.querySelectorAll('#goldDetail .regua').length===4);
    check('perfume sem Modo de Usar nos detalhes', w.eval("PRODUCTS.filter(function(p){return p.goldNum!=null&&p.details&&p.details.modo}).length")===0);
    w.eval('cart.length=0;'); w.goldBuy(); await sleep(20);
    check('Linha Gold: botão comprar coloca o número escolhido na sacola', /Gold Nº 37/.test(w.document.getElementById('cartItems').textContent));
    w.eval('cart.length=0; render();'); w.toggleCart(false);
    check('Linha Gold: foto por número opcional com fallback p/ foto fixa', /var GOLD_FOTOS=\{0:GOLD_FOTO_MASCULINA,50:GOLD_FOTO_FEMININA\}/.test(HTML) && /^data:image\/webp/.test(w.eval('GOLD_FOTO_MASCULINA')) && /^data:image\/webp/.test(w.eval('GOLD_FOTO_FEMININA')) && w.eval("GOLD_FOTOS[37]='img/gold-37-teste.jpg'; goldShow(37); document.getElementById('goldPhotoM').getAttribute('src')")==='img/gold-37-teste.jpg' && w.eval("delete GOLD_FOTOS[37]; goldShow(38); document.getElementById('goldPhotoM').getAttribute('src')")===goldSrcM);
    check('Linha Gold: layout desktop separado e mobile compacto', /@media\(min-width:900px\)\{\.goldWrap\{max-width:880px\}/.test(HTML) && /@media\(max-width:520px\)\{\.goldCard\{grid-template-columns:118px/.test(HTML));
    check('Linha Gold: 100 números a R$ 119,99', w.eval('PRODUCTS.filter(function(p){return p.goldNum!=null}).length') === 100 && w.eval('PRODUCTS.filter(function(p){return p.goldNum!=null&&p.price===119.99}).length') === 100);
    w.location.hash = '#/'; w.route(); await sleep(20);
    check('cards Gold da home só 00 e 50, levam à Linha Gold nova (sem 01/02, sem modal antigo)', /openGold\(0\)/.test(w.document.getElementById('shelfPara').innerHTML) && /openGold\(50\)/.test(w.document.getElementById('shelfPara').innerHTML) && !/openGold\([12]\)/.test(w.document.getElementById('shelfPara').innerHTML) && !/Gold Nº 0[12]/.test(w.document.getElementById('shelfPara').textContent) && /ESCOLHER NÚMERO/.test(w.document.getElementById('shelfPara').innerHTML) && !/openModal\('gold0/.test(w.document.getElementById('shelfPara').innerHTML) && !!w.document.querySelector('nav a[href="#/linha-gold"]') && !!w.document.querySelector('footer a[href="#/linha-gold"]'));
    w.openGold(52); await sleep(30);
    check('openGold(52) abre Linha Gold no feminino Nº 52', w.location.hash === '#/linha-gold' && w.document.getElementById('view-gold').classList.contains('on') && /Nº 52/.test(w.document.getElementById('goldSelName').textContent));
    w.location.hash = '#/'; w.route(); await sleep(20);
    check('prateleira Body Splash Collection só com os 3', w.document.querySelectorAll('#shelfBodySplash .card').length === 3 && /Golden Bee/.test(w.document.getElementById('shelfBodySplash').textContent));
    check('prateleira Kits e Presentes', w.document.querySelectorAll('#shelfKits .card').length >= 1);

    // Auditoria celular + correções do dono (2026-12-11)
    const _vis = w.document.body.cloneNode(true); _vis.querySelectorAll('script,style').forEach(e=>e.remove()); check('sem "Cielo" visível no corpo da página', !/Cielo/.test(_vis.textContent));
    check('home sem Nossas Linhas/Gold numerado/em breve de nicho', !w.document.getElementById('secLinhas') && !w.document.getElementById('secGold') && !/Avise-me quando lançar|pesquise o número|Nossas Linhas/.test(w.document.getElementById('view-loja').textContent));
    check('sem notinha de desconto sob o carrossel (foi para o letreiro)', !w.document.querySelector('.heroNote'));
    const bsShelf = w.document.getElementById('shelfBodySplash');
    check('sem bolinha/texto 12h em lugar nenhum (pedido do dono)', !w.document.querySelector('.fix-badge') && !/12h de fixação/.test(w.document.body.textContent) && !/fix-badge|mFixBadge|mFixNote/.test(HTML));
    check('PV escondido do visitante', !/PV/.test(w.document.getElementById('shelfKits').textContent) && !/PV/.test(w.document.getElementById('shelfPara').textContent));
    check('parcelas fecham o total (59,99)', w.instText(59.99) === 'em até 3x sem juros: 2x de R$ 20,00 + 1x de R$ 19,99', w.instText(59.99));
    check('parcelas exatas mantêm formato curto', w.instText(99.99) === 'em até 3x de R$ 33,33 sem juros', w.instText(99.99));
    const q2 = w.document.getElementById('q'); q2.value = 'xyzzy-nada'; w.render(); await sleep(20);
    check('busca sem resultado: título, contagem e limpar', /Resultados para/.test(w.document.getElementById('prodHeading').textContent) && /0 produtos/.test(w.document.getElementById('prodCount').textContent) && w.document.getElementById('clearSearchBtn').style.display !== 'none' && !!w.document.querySelector('#grid .emptyMsg'));
    w.clearSearch(); await sleep(20);
    check('limpar busca / ver todos limpa o campo', q2.value === '' && w.document.getElementById('prodHeading').textContent === 'Produtos');
    q2.value = 'Golden'; w.render(); await sleep(20);
    check('busca com resultado mostra contagem', /Resultados para/.test(w.document.getElementById('prodHeading').textContent) && /produto/.test(w.document.getElementById('prodCount').textContent));
    w.clearSearch(); await sleep(20);
    w.eval('cart.length=0; render();'); w.toggleCart(true); await sleep(20);
    check('sacola vazia sem checkout e sem linha de frete', /sacola está vazia/.test(w.document.getElementById('cartItems').textContent) && /Continuar comprando/.test(w.document.getElementById('cartItems').textContent) && w.document.getElementById('ckWrap').style.display === 'none' && w.document.getElementById('shipInfo').innerHTML === '' && w.document.querySelector('#drawer .shipbar').style.display === 'none');
    check('topo sem barrinha cinza com a sacola vazia', (()=>{ w.eval('cart.length=0; updateTopFrete();'); return !w.document.querySelector('#topbarText .topFreteBar') && /\.topFreteBar\{background:transparent\}/.test(HTML); })());
    check('Vivi: saudação curta, sem vão vazio e sem botão grande de WhatsApp', (()=>{ w.openViviChat(); return w.document.getElementById('viviMsgs').textContent.includes('Olá! Eu sou a Vivi, assistente virtual da Vivarth. Como posso te ajudar hoje?'); })() && !w.document.getElementById('viviWhats') && !/Falar com atendente no WhatsApp/.test(HTML) && /\.viviPanel\{height:auto\}/.test(HTML) && /\.viviMsgs\{flex:0 1 auto;max-height:min\(380px,45dvh\)\}/.test(HTML));
    check('lightbox sem cortar a foto (contain + respiro)', /\.lightbox\{padding:56px 16px 28px;box-sizing:border-box\}/.test(HTML) && /\.lightbox img\.lb-img\{max-width:min\(94vw,1100px\);max-height:calc\(100dvh - 96px\);object-fit:contain\}/.test(HTML));
    check('benefícios em letreiro correndo contínuo, sem clique', (()=>{ const strip=w.document.querySelector('.benefitsStrip'); const track=strip.querySelector('.benefitsTrack'); const items=[...strip.querySelectorAll('.benefitItem')]; const naoClicavel=items.every(e=>e.tagName==='SPAN' && !e.getAttribute('onclick') && !e.closest('a,button')); const seq=['3x sem juros','Frete grátis nas compras a partir de R$ 149,99','Envio rápido para todo o Brasil','Pague no Pix ou cartão de crédito','Seja um consultor','Descontos de até 50% para consultores']; const ordemOk=seq.every((x,i)=>items[i].textContent.includes(x.replace('Pague no Pix','Pix'))); const repetido=items.length===24 && ordemOk && seq.every(x=>items.filter(e=>e.textContent.includes(x.replace('Pague no Pix','Pix'))).length>=4) && strip.querySelectorAll('.benefitDup[aria-hidden="true"]').length===18; return !!track && naoClicavel && repetido && /@keyframes benefitsMarquee\{from\{transform:translateX\(0\)\}to\{transform:translateX\(-50%\)\}\}/.test(HTML) && /\.benefitsTrack\{[^}]*animation:benefitsMarquee 60s linear infinite!important/.test(HTML) && /@media\(max-width:700px\)\{\.benefitsTrack\{animation-duration:50s\}/.test(HTML) && !/benefitsStrip:hover|benefitsStrip:active|animation-play-state:paused/.test(HTML) && /@media\(min-width:701px\)\{\.benefitsTrack\{animation:benefitsMarquee 60s linear infinite!important;animation-play-state:running!important\}\}/.test(HTML) && /@media\(prefers-reduced-motion:reduce\)\{\.benefitsTrack\{animation:benefitsMarquee 90s linear infinite!important/.test(HTML) && !w.document.getElementById('benefitDots'); })());
    check('Vivi foto do dono no botao e no chat', !!w.document.querySelector('#viviBtn .viviFace') && !!w.document.querySelector('.viviAvatar .viviFace') && /\.viviFace\{[^}]*background-image:url\("data:image\/webp;base64,/.test(HTML) && !/viviGirl/.test(HTML));
    check('Vivi atalhos organizados', (()=>{ w.openViviChat(); const ls=[...w.document.querySelectorAll('#viviQuick button')].map(b=>b.textContent); return JSON.stringify(ls)===JSON.stringify(['Como ser consultor','Como comprar','Formas de pagamento','Fretes e prazos','Coleção Gold','Falar com atendente']); })());
    check('reveal suave armado sem esconder conteudo', /IntersectionObserver/.test(w.document.documentElement.innerHTML) && /prefers-reduced-motion/.test(w.document.documentElement.innerHTML));
    check('sacola saneia item antigo inexistente', (()=>{ w.eval("cart=[{id:'produto-que-nao-existe',qty:2},{id:'golden-bee',qty:1}]; sanitizeCart();"); const c=w.eval('cart'); return c.length===1 && c[0].id==='golden-bee'; })());
    check('Bumby fora da Suplementacao', (()=>{ const b=w.eval("PRODUCTS.find(function(p){return p.id==='bumby'})"); return b && !w.eval("isSuplemento(PRODUCTS.find(function(p){return p.id==='bumby'}))"); })());
    check('sem Buscas populares no topo', !/Buscas populares/.test(w.document.body.innerHTML) && !w.document.querySelector('.popsearch'));
    check('home: PARA PRESENTEAR + letreiro LANÇAMENTOS + cupom ticket', !!w.document.querySelector('section.presentear #shelfKits') && !!w.document.querySelector('.launchStrip .launchTrack') && !w.document.querySelector('a.launchBanner') && /Descubra o que acabou de chegar/.test(w.document.querySelector('.launchStrip').textContent) && !!w.document.querySelector('section.coupon .couponTicket .code'));
    check('letreiro LANÇAMENTOS correndo, não clicável, mesma sequência', (()=>{ const strip=w.document.querySelector('.launchStrip'); const items=[...strip.querySelectorAll('.benefitItem')]; const seq=['Descubra o que acabou de chegar','Lançamentos','Conheça as novidades']; const ordemOk=seq.every((x,i)=>items[i].textContent.trim()===x); const naoClicavel=strip.tagName==='DIV' && !strip.getAttribute('onclick') && items.every(e=>e.tagName==='SPAN' && !e.getAttribute('onclick') && !e.closest('a,button')); return naoClicavel && ordemOk && items.length===36 && seq.every(x=>items.filter(e=>e.textContent.trim()===x).length===12) && strip.classList.contains('benefitsStrip') && strip.querySelector('.launchTrack').classList.contains('benefitsTrack') && !/launchStrip:hover|launchStrip:active/.test(HTML); })());
    check('cupom ticket branco PRIMEIRACOMPRA 10% com picotado e copia ao clicar', (()=>{ const c=w.document.querySelector('section.coupon'); return !!c.querySelector('.couponTicket .couponMain') && !!c.querySelector('.couponStub .code') && /10% OFF/.test(c.textContent) && /primeira compra/i.test(c.textContent) && c.querySelector('.code').textContent.trim()==='PRIMEIRACOMPRA' && /não promocionados/.test(c.textContent) && (c.getAttribute('onclick')||'').includes('copyCoupon') && /\.coupon\{background:#fff;color:#111;border:2px dashed/.test(HTML) && /\.couponStub\{[^}]*border-left:2px dashed/.test(HTML) && /\.coupon::before,\.coupon::after/.test(HTML); })());
    w.toggleCart(false); await sleep(20);
    w.openModal('golden-bee'); await sleep(30);
    check('modal Body Splash sem selo 12h e sem Fechar órfão', !w.document.getElementById('mFixBadge') && !w.document.getElementById('mFixNote') && !Array.prototype.some.call(w.document.querySelectorAll('#modal button'), b => b.textContent.trim() === 'Fechar'));
    check('modal foto única sem miniatura duplicada', w.document.getElementById('mThumbs').innerHTML === '');
    check('selo ampliar no desktop: Clique para ampliar', w.document.getElementById('mGalHint').textContent === 'Clique para ampliar' && w.document.getElementById('mImg').title === 'Clique para ampliar');
    w.closeModal(); await sleep(30);
    w.openModal('bourbon-n1'); await sleep(30);
    check('modal Viva Art sem nota 12h', !/12h de fixação/.test(w.document.getElementById('modal').textContent));
    w.closeModal(); await sleep(30);
    check('consultor: hero Ice com desconto até 50% e botão Cadastre-se', !!w.document.querySelector('.lp-hero-ice img[alt="Perfume Vivarth Ice"]') && /liberdade financeira/.test(w.document.querySelector('.lp-hero-ice h1').textContent) && /Construa sua rede e seja reconhecido/.test(w.document.querySelector('.lp-hero-ice').textContent) && /até 50% de desconto/.test(w.document.querySelector('.lp-hero-ice').textContent) && /Cadastre-se agora/.test(w.document.querySelector('.lp-hero-ice .lp-cta').textContent));
    check('consultor: texto abaixo e fora da foto Ice, sem overlay', /\.lp-hero-ice \.lp-hero-txt\{position:static;/.test(HTML) && !/\.lp-hero-ice \.lp-hero-txt\{[^}]*linear-gradient/.test(HTML) && /\.lp-hero-ice>img\{[^}]*object-fit:contain/.test(HTML));
    check('consultor: benefícios sem subtítulo removido e card no seu ritmo atualizado', !/Um negócio de fragrâncias para construir/.test(w.document.getElementById('view-consultor').textContent) && /Venda presencialmente ou online, nos seus horários\./.test(w.document.getElementById('view-consultor').textContent));
    check('consultor: sem bloco Acompanhe seu cadastro', !w.document.getElementById('statusDetails') && !/Acompanhe seu cadastro/.test(w.document.getElementById('view-consultor').textContent));
    check('consultor: textos das etapas 3 e 4', /Tenha acesso a um Escritório Virtual completo\./.test(w.document.getElementById('view-consultor').textContent) && /Escolha o seu kit, faça o seu pagamento e venha viver o futuro com a Vivarth\./.test(w.document.getElementById('view-consultor').textContent));
    check('consultor: seção Mudar de vida clara e textos novos', /\.lp-dream\{background:#fff/.test(HTML) && /Mudar de vida começa com um passo\./.test(w.document.querySelector('.lp-dream').textContent) && !/Não é promessa de dinheiro fácil/.test(w.document.querySelector('.lp-dream').textContent) && /Mais de 20 formas de ganho/.test(w.document.querySelector('.lp-dream').textContent) && /carro zero quilômetro/.test(w.document.querySelector('.lp-dream').textContent) && !/relógio|Quero mudar de vida|Exemplo a partir do plano/.test(w.document.querySelector('.lp-dream').textContent));
    check('consultor: Mudar de vida em carrossel um por vez com setas e bolinhas', !!w.document.querySelector('.lp-dream-carousel #dreamTrack') && w.document.querySelectorAll('.lp-dream-carousel .lp-dream-step').length===4 && w.document.querySelectorAll('.lp-dream-arrow').length===2 && w.document.querySelectorAll('#dreamDots button').length===4 && /\.lp-dream-steps\{display:flex;overflow-x:auto;scroll-snap-type:x mandatory/.test(HTML) && /\.lp-dream-step\{flex:0 0 100%;scroll-snap-align:start/.test(HTML) && typeof w.dreamGo==='function' && typeof w.dreamTo==='function' && typeof w.dreamDots==='function');
    check('CPF: válido com/sem pontuação aceito, inválido recusado, máscara no cadastro', w.validCpf('529.982.247-25')===true && w.validCpf('52998224725')===true && w.validCpf('111.444.777-35')===true && w.validCpf('11144477735')===true && w.validCpf('529.982.247-24')===false && w.validCpf('111.111.111-11')===false && w.validCpf('123')===false && (function(){var el=w.document.getElementById('leadCpf'); el.value='52998224725'; el.dispatchEvent(new w.Event('input',{bubbles:true})); var ok1=el.value==='529.982.247-25'; el.value='529.982.247-25'; el.dispatchEvent(new w.Event('input',{bubbles:true})); return ok1 && el.value==='529.982.247-25' && el.maxLength===14;})());
    check('consultor: o que você ganha textos ajustados', /Perfumes, cuidados, saúde e bem-estar\./.test(w.document.getElementById('view-consultor').textContent) && /Pedidos, pontos, rede, comissões e treinamento em um só lugar\./.test(w.document.getElementById('view-consultor').textContent));
    check('consultor: FAQ com exatamente 7 perguntas novas', w.document.querySelectorAll('#view-consultor .faqItem').length === 7 && /Como faço para me cadastrar\?/.test(w.document.getElementById('view-consultor').textContent) && /treinamentos diários/.test(w.document.getElementById('view-consultor').textContent) && !/A Vivarth é pirâmide/.test(w.document.getElementById('view-consultor').textContent));
    check('consultor: sem resumo do cadastro e sem exemplos do simulador', !w.document.getElementById('leadSummary') && !w.document.getElementById('simPotentialLines') && !/Seu cadastro até aqui|Nada preenchido ainda/.test(w.document.getElementById('view-consultor').textContent) && !/Exemplo a partir do plano da Vivarth\. Os valores variam/.test(w.document.getElementById('view-consultor').textContent) && !!w.document.getElementById('simBonusTotal'));
    check('consultor: 4 etapas e sem exemplo de ganho', /4 etapas para ser consultor/.test(w.document.getElementById('view-consultor').textContent) && !/MIL REAIS/.test(w.document.getElementById('view-consultor').textContent) && !/1\.329,30/.test(w.document.getElementById('view-consultor').textContent) && !/Exemplo ilustrativo/.test(w.document.getElementById('view-consultor').textContent));
    check('escritório: rótulos fixos e mostrar senha', !!w.document.getElementById('loginIdLabel') && /Senha/.test(w.document.getElementById('officeLogin').textContent) && !!w.document.querySelector('#officeLogin .passToggle'));
    w.togglePass('loginPass', w.document.querySelector('#officeLogin .passToggle'));
    check('mostrar senha alterna o tipo', w.document.getElementById('loginPass').type === 'text');
    w.togglePass('loginPass', w.document.querySelector('#officeLogin .passToggle'));
    check('rodapé: copyright com ano e sem valores de exemplo', /© 2026 Vivarth/.test(w.document.querySelector('footer').textContent) && !/Valores de exemplo/.test(_vis.textContent));
    check('sacola gaveta: miniatura, aproveite e leve também, subtotal/descontos/total e ações', (function(){ w.eval("cart=[{id:'golden-bee',qty:1,consult:false}]; render();"); w.toggleCart(true); var d=w.document.getElementById('drawer'); var ok=!!d.querySelector('.cartItem img') && /Aproveite e leve também/.test(d.textContent) && d.querySelectorAll('.cartMini').length>=3 && !!d.querySelector('.cartMini img') && /Adicionar/.test(d.querySelector('.cartMini').textContent) && /Subtotal/.test(d.textContent) && /Descontos/.test(d.textContent) && /Total/.test(w.document.getElementById('cartSummary').textContent) && /Finalizar pedido/.test(w.document.getElementById('cartActions').textContent) && /Continuar comprando/.test(w.document.getElementById('cartActions').textContent); w.eval('cart.length=0; render();'); w.toggleCart(true); var vazia=w.document.getElementById('cartActions').style.display==='none' && w.document.getElementById('cartAlso').innerHTML===''; w.toggleCart(false); return ok&&vazia; })());
    check('CEP puxa rua/bairro/cidade/UF no checkout e no escritorio', /fillAddressFromCep/.test(HTML) && /viacep\.com\.br\/ws\/'\+cep/.test(HTML) && !!w.document.getElementById('ckNumero') && !!w.document.getElementById('ckBairro') && !!w.document.getElementById('ckCidade') && !!w.document.getElementById('ckUf') && /onCepInput\('ex'\)/.test(HTML));
    check('CEP nao apaga digitado nem sobrescreve edicao da pessoa', /if\(!j\|\|j\.erro\) return/.test(HTML) && /dataset\.cepAuto/.test(HTML) && /catch\(e\)\{ \/\* sem internet/.test(HTML));
    check('CEP vem antes da rua no checkout, numero/complemento separados', (function(){var cep=w.document.getElementById('ckCep'),rua=w.document.getElementById('ckEnd');return (cep.compareDocumentPosition(rua)&4)!==0 && !!w.document.getElementById('ckCompl');})());
    check('checkout 3 etapas modelo: dados/entrega/pagamento com barra amarela', !!w.document.getElementById('ckSub1') && !!w.document.getElementById('ckSub2') && !!w.document.getElementById('ckSub3') && /Etapa 1 de 3/.test(w.document.getElementById('ckProgTxt').textContent) && /\.ckProgBar div\{[^}]*background:#f5c400/.test(HTML));
    check('etapa1 dados pessoais com check verde CPF', w.eval("(function(){var c=document.getElementById('ckCpf');c.value='52998224725';ckCpfCheck();return document.getElementById('ckCpfOk').style.display==='block'})()"));
    check('etapa2 entrega: sem numero e como receber', !!w.document.getElementById('ckSemNumero') && /Como deseja receber/.test(w.document.getElementById('ckSub2').textContent));
    check('etapa3 pagamento: resumo Trocar, cards Pix/Cartao, cupom e botao com valor', /Trocar/.test(w.document.getElementById('ckSub3').textContent) && !!w.document.getElementById('ckPayPix') && !!w.document.getElementById('ckPayCardBtn') && !!w.document.getElementById('ckCoupon2') && /\.ckPayCard\.on\{border-color:#f5c400/.test(HTML) && /Finalizar pedido/.test(HTML));
    check('sem 10% OFF Pix nem Google Pay no checkout', !/10% OFF no Pix|Google Pay/.test(w.document.getElementById('ckStep3').textContent));
    check('navegacao etapas valida dados antes de avancar', w.eval("(function(){document.getElementById('ckEmail').value='';ckGoSub(2);var travou=document.getElementById('ckSub2').style.display==='none';document.getElementById('ckEmail').value='a@b.com';document.getElementById('ckNome').value='Teste';document.getElementById('ckFone').value='11999999999';ckGoSub(2);var avancou=document.getElementById('ckSub2').style.display==='block';ckGoSub(1);return travou&&avancou})()"));
    check('entrega incompleta nao pula para pagamento', w.eval("(function(){var ids=['ckCep','ckEnd','ckNumero','ckBairro','ckCidade','ckUf'];ids.forEach(function(i){document.getElementById(i).value=''});document.getElementById('ckSemNumero').checked=false;ckGoSub(2);ckGoSub(3);var travou=document.getElementById('ckSub3').style.display!=='block'&&document.getElementById('ckSub2').style.display==='block'&&/CEP/.test(document.getElementById('ckSub2Err').textContent);document.getElementById('ckCep').value='89400-000';document.getElementById('ckEnd').value='Rua Teste';ckGoSub(3);var semNumero=document.getElementById('ckSub3').style.display!=='block'&&/número/.test(document.getElementById('ckSub2Err').textContent);document.getElementById('ckSemNumero').checked=true;ckGoSub(3);var semBairro=document.getElementById('ckSub3').style.display!=='block'&&/bairro/.test(document.getElementById('ckSub2Err').textContent);document.getElementById('ckBairro').value='Centro';document.getElementById('ckCidade').value='Porto União';document.getElementById('ckUf').value='SC';ckGoSub(3);var avancou=document.getElementById('ckSub3').style.display==='block';document.getElementById('ckCidade').value='';ckGoSub(3);var voltou=document.getElementById('ckSub2').style.display==='block'&&/cidade/.test(document.getElementById('ckSub2Err').textContent);return travou&&semNumero&&semBairro&&avancou&&voltou})()"));
    check('SIGILO menor, andando sem pausar no toque e faixinha na velocidade das outras', /\.sigiloShowcase\{[^}]*overflow:hidden[^}]*pointer-events:none/.test(HTML) && /\.sigiloShowcase img\{flex:0 0 min\(34%,155px\)[^}]*max-width:155px/.test(HTML) && /@media\(min-width:900px\)\{\.sigiloShowcase img\{flex-basis:min\(11%,140px\)[^}]*max-width:140px\}\}/.test(HTML) && /\.sigiloStrip \.benefitsTrack\{animation-duration:38s!important\}/.test(HTML) && /@media\(max-width:700px\)\{\.sigiloStrip \.benefitsTrack\{animation-duration:32s!important\}\}/.test(HTML) && !/touching/.test(HTML.slice(HTML.indexOf('function sigiloShowcaseInit'), HTML.indexOf('function benefitsInit'))));
    w.close();
  }

  console.log('== CPF inválido bloqueia antes do SOP ==');
  {
    const { dom, sopCalls } = makeDom();
    await sleep(200);
    dom.window.showCardForm({ label: 'Pedido VIV-TESTE', total: 100, onToken: () => {} });
    await sleep(50);
    setVal(dom, 'cardHolder', 'Comprador Teste');
    setVal(dom, 'cardNumber', '5555555555554444');
    setVal(dom, 'cardExp', '122030');
    setVal(dom, 'cardCvv', '123');
    setVal(dom, 'cardCpf', '11111111111');
    dom.window.document.getElementById('cardPayBtn').click();
    await sleep(200);
    check('erro de CPF aparece', /Confira o CPF/.test(dom.window.document.getElementById('cardErr').textContent));
    check('SOP não chamado com CPF inválido', sopCalls.length === 0);
    dom.window.close();
  }

  console.log('== cartão de débito é recusado ==');
  {
    const { dom, fetchCalls } = makeDom({ sopCardType: 'Débito' });
    await sleep(200);
    dom.window.showCardForm({ label: 'Pedido VIV-TESTE', total: 100, onToken: () => {} });
    await sleep(50);
    setVal(dom, 'cardHolder', 'Comprador Teste');
    setVal(dom, 'cardNumber', '5555555555554444');
    setVal(dom, 'cardExp', '122030');
    setVal(dom, 'cardCvv', '123');
    setVal(dom, 'cardCpf', '12345678909');
    dom.window.document.getElementById('cardPayBtn').click();
    await sleep(300);
    check('avisa que débito não é aceito', /débito/i.test(dom.window.document.getElementById('cardErr').textContent));
    check('não cria venda com débito', !fetchCalls.some(c => c.url.includes('action=create')));
    dom.window.close();
  }

  console.log('== pagar pedido com cartão (fluxo completo, Supabase simulado) ==');
  {
    const { dom, fetchCalls } = makeDom();
    await sleep(200);
    const w = dom.window;
    // Simula o que o checkout faz: abre o formulário e cobra.
    w.payOrderWithCard('VIV-TESTE-1', {
      nome: 'Teste Comprador', email: 'teste@exemplo.com', addr: 'Rua Teste, 123 — CEP 90010-000',
      totalFreight: 100, items: [{ id: 'gold00', qty: 1, price: 100 }], disc: 0, freightVal: 0,
      confirmHtml: '<p>Pedido registrado!</p>',
    });
    await sleep(50);
    setVal(dom, 'cardHolder', 'Comprador Teste Cielo');
    setVal(dom, 'cardNumber', '5555555555554444');
    setVal(dom, 'cardExp', '122030');
    setVal(dom, 'cardCvv', '123');
    setVal(dom, 'cardCpf', '12345678909');
    const inst = w.document.getElementById('cardInst');
    inst.value = '3';
    w.document.getElementById('cardPayBtn').click();
    await sleep(500);
    const create = fetchCalls.find(c => c.url.includes('action=create'));
    check('chamou card-charge create', !!create);
    if (create) {
      const b = JSON.parse(create.body);
      check('envia só o PaymentToken', b.payment_token === 'tok-fake-123' && !('card_number' in b) && !('cvv' in b) && !('security_code' in b) && !JSON.stringify(b).includes('5555555555554444'), create.body.slice(0, 200));
      check('envia 3x + CPF + nome', b.installments === 3 && b.customer.identity === '12345678909' && b.customer.name === 'Comprador Teste Cielo');
      check('valor vem do pedido (order_no)', b.order_no === 'VIV-TESTE-1');
    }
    const ok = (w.document.getElementById('ckOk') || {}).textContent || '';
    check('mostra Pagamento confirmado!', /Pagamento confirmado/i.test(ok), ok.slice(0, 120));
    check('mostra 3x na confirmação', /3x/.test(ok));
    w.close();
  }

  console.log('== cartão negado oferece tentar de novo ==');
  {
    const { dom } = makeDom({ cardCreate: { paid: false, payment_id: 'pay-fake-2', status: 3, status_label: 'negado', return_code: '05', return_message: 'Not Authorized', amount_cents: 10000, installments: 1, brand: 'Master', last4: '4444' } });
    await sleep(200);
    const w = dom.window;
    w.payOrderWithCard('VIV-TESTE-2', {
      nome: 'Teste Comprador', email: 'teste@exemplo.com', addr: 'Rua Teste, 123',
      totalFreight: 100, items: [], disc: 0, freightVal: 0, confirmHtml: '<p>Pedido registrado!</p>',
    });
    await sleep(50);
    setVal(dom, 'cardHolder', 'Comprador Teste Cielo');
    setVal(dom, 'cardNumber', '5555555555554444');
    setVal(dom, 'cardExp', '122030');
    setVal(dom, 'cardCvv', '123');
    setVal(dom, 'cardCpf', '12345678909');
    w.document.getElementById('cardPayBtn').click();
    await sleep(500);
    const ok = (w.document.getElementById('ckOk') || {}).innerHTML || '';
    check('mostra Cartão não autorizado', /Cartão não autorizado/i.test(ok));
    check('oferece tentar com outro cartão', /Tentar com outro cartão/.test(ok));
    check('não marca como pago', !/Pagamento confirmado/i.test(ok));
    w.close();
  }

  console.log('== kit com cartão ==');
  {
    const { dom } = makeDom();
    await sleep(200);
    const doc = dom.window.document;
    const kitBtn = doc.querySelector('#payStep button[onclick*="Cartão de crédito"]');
    check('botão Pagar com cartão no kit', !!kitBtn);
    dom.window.payKitCurrent('Cartão de crédito');
    await sleep(200);
    const payOk = (doc.getElementById('payOk') || {}).textContent || '';
    check('sem Supabase, cartão no kit avisa sem simular', /precisa da conexão/i.test(payOk), payOk.slice(0, 120));
    dom.window.close();
  }

  console.log('== produto mostra parcelamento ==');
  {
    const { dom } = makeDom();
    await sleep(200);
    dom.window.openModal('gold00');
    await sleep(50);
    const inst = (dom.window.document.getElementById('mInst') || {}).textContent || '';
    check('modal do produto mostra 3x sem juros', /3x sem juros.*no cartão/.test(inst), inst);
    dom.window.close();
  }

  console.log('== frete entra no total do pedido (create_order com frete) ==');
  {
    const { dom, sbRpcCalls } = makeDom({ fakeSb: true, pixStatusQueue: [true] });
    await sleep(200);
    await addProduct(dom, 'gold00');
    await fillCheckout(dom, 'Pix', '12345678909');
    dom.window.document.getElementById('ckConfirmBtn').click();
    await sleep(800);
    const create = sbRpcCalls.find(c => c.name === 'create_order');
    check('create_order chamado', !!create);
    if (create) {
      check('frete de RS (R$ 19,90) enviado', create.args.p_freight === 19.90, JSON.stringify(create.args));
      check('origem do frete é Porto União', create.args.p_freight_origin_cep === '89400-000', create.args.p_freight_origin_cep);
      check('destino do frete é o CEP do cliente', create.args.p_freight_dest_cep === '90010000', create.args.p_freight_dest_cep);
      check('UF do frete é RS', create.args.p_freight_uf === 'RS', create.args.p_freight_uf);
      check('pedido continua com os dados de sempre', create.args.p_customer_name === 'Teste Comprador' && create.args.p_payment === 'Pix', JSON.stringify(create.args));
    }
    check('fluxo do Pix continuou após o pedido', !!dom.window.document.getElementById('pixQrModal'));
    dom.window.close();
  }

  console.log('== create_order sem o SQL do frete volta ao original sem travar ==');
  {
    const { dom, sbRpcCalls } = makeDom({ fakeSb: true, createOrderFreightMissing: true, pixStatusQueue: [true] });
    await sleep(200);
    await addProduct(dom, 'gold00');
    await fillCheckout(dom, 'Pix', '12345678909');
    dom.window.document.getElementById('ckConfirmBtn').click();
    await sleep(800);
    const creates = sbRpcCalls.filter(c => c.name === 'create_order');
    check('tentou com frete primeiro', creates.length >= 1 && creates[0].args.p_freight === 19.90, JSON.stringify(creates.map(c => c.args)));
    check('voltou ao create_order original', creates.length === 2 && !('p_freight' in creates[1].args), 'chamadas=' + creates.length);
    check('fluxo do Pix continuou', !!dom.window.document.getElementById('pixQrModal'));
    dom.window.close();
  }

  console.log('== frete grátis acima de R$ 149,99 manda frete zero ==');
  {
    const { dom, sbRpcCalls } = makeDom({ fakeSb: true, pixStatusQueue: [true] });
    await sleep(200);
    await addProduct(dom, 'gold00');
    await addProduct(dom, 'gold00');
    await fillCheckout(dom, 'Pix', '12345678909');
    dom.window.document.getElementById('ckConfirmBtn').click();
    await sleep(800);
    const create = sbRpcCalls.find(c => c.name === 'create_order');
    check('create_order chamado', !!create);
    if (create) check('frete zero no pedido', create.args.p_freight === 0, JSON.stringify(create.args));
    dom.window.close();
  }

  console.log('== preços, produtos e frete sem mudança ==');
  {
    const { dom } = makeDom();
    await sleep(200);
    dom.window.openModal('gold00');
    await sleep(50);
    const price = (dom.window.document.getElementById('mPrice') || {}).textContent || '';
    check('preço do produto continua', price.includes('R$'), price);
    check('frete grátis acima de R$ 149,99 continua', /149,99/.test(dom.window.document.body.textContent));
    check('frete por CEP continua no checkout', !!dom.window.document.getElementById('ckCep'));
    dom.window.close();
  }

  console.log('== TAREFA 0 — rastrear mostra pago (banco primeiro, local desatualizado) ==');
  {
    const { dom } = makeDom({ fakeSb: true, trackOrderRow: { order_no: 'VIV-1014', total: 74.89, status: 'pago', created_at: '2026-12-11', payment: 'Cartão de crédito' } });
    await sleep(200);
    const w = dom.window;
    w.localStorage.setItem('vivarth_orders', JSON.stringify([{ order_no: 'VIV-1014', total: 74.89, status: 'aguardando pagamento', payment: 'Cartão de crédito', created_at: '2026-12-11' }]));
    w.document.getElementById('trcInput').value = 'VIV-1014';
    await w.trackOrder({ preventDefault() {} });
    await sleep(100);
    const out = (w.document.getElementById('trcOk') || {}).innerHTML || '';
    check('rastrear mostra pago do banco', /pago — pagamento confirmado/i.test(out), out.slice(0, 160));
    const local = JSON.parse(w.localStorage.getItem('vivarth_orders') || '[]');
    check('cópia local sincronizada para pago', !!(local[0] && local[0].status === 'pago'), JSON.stringify(local));
    w.close();
  }

  console.log('== TAREFA 0 — rastrear sem Supabase mostra a cópia local ==');
  {
    const { dom } = makeDom();
    await sleep(200);
    const w = dom.window;
    w.localStorage.setItem('vivarth_orders', JSON.stringify([{ order_no: 'VIV-1014', total: 74.89, status: 'aguardando pagamento', payment: 'Cartão de crédito', created_at: '2026-12-11' }]));
    w.document.getElementById('trcInput').value = 'VIV-1014';
    await w.trackOrder({ preventDefault() {} });
    await sleep(100);
    const out = (w.document.getElementById('trcOk') || {}).innerHTML || '';
    check('sem Supabase, mostra a cópia local', /aguardando pagamento/i.test(out), out.slice(0, 160));
    w.close();
  }

  console.log('== TAREFA 0 — markLocalOrderPaid atualiza a cópia local ==');
  {
    const { dom } = makeDom();
    await sleep(200);
    const w = dom.window;
    w.localStorage.setItem('vivarth_orders', JSON.stringify([{ order_no: 'VIV-1', total: 10, status: 'aguardando pagamento' }]));
    check('markLocalOrderPaid marca pago', w.markLocalOrderPaid('VIV-1') === true);
    const local = JSON.parse(w.localStorage.getItem('vivarth_orders') || '[]');
    check('status local virou pago', local[0] && local[0].status === 'pago', JSON.stringify(local));
    check('pedido inexistente não marca', w.markLocalOrderPaid('VIV-XXX') === false);
    w.close();
  }

  console.log('== TAREFA 0 — cartão confirmado marca o pedido local como pago ==');
  {
    const { dom } = makeDom({ fakeSb: true });
    await sleep(200);
    const w = dom.window;
    w.localStorage.setItem('vivarth_orders', JSON.stringify([{ order_no: 'VIV-TESTE-1', total: 100, status: 'aguardando pagamento', payment: 'Cartão de crédito', created_at: '2026-12-11' }]));
    w.payOrderWithCard('VIV-TESTE-1', {
      nome: 'Teste Comprador', email: 'teste@exemplo.com', addr: 'Rua Teste, 123 — CEP 90010-000',
      totalFreight: 100, items: [{ id: 'gold00', qty: 1, price: 100 }], disc: 0, freightVal: 0,
      confirmHtml: '<p>Pedido registrado!</p>',
    });
    await sleep(50);
    setVal(dom, 'cardHolder', 'Comprador Teste Cielo');
    setVal(dom, 'cardNumber', '5555555555554444');
    setVal(dom, 'cardExp', '122030');
    setVal(dom, 'cardCvv', '123');
    setVal(dom, 'cardCpf', '12345678909');
    w.document.getElementById('cardPayBtn').click();
    await sleep(500);
    const ok = (w.document.getElementById('ckOk') || {}).textContent || '';
    check('mostra Pagamento confirmado!', /Pagamento confirmado/i.test(ok), ok.slice(0, 120));
    const local = JSON.parse(w.localStorage.getItem('vivarth_orders') || '[]');
    check('pedido local ficou pago', !!(local[0] && local[0].status === 'pago'), JSON.stringify(local));
    w.close();
  }

  console.log('== TAREFA 0 — Pix confirmado marca o pedido local como pago ==');
  {
    const { dom } = makeDom({ fakeSb: true, pixStatusQueue: [true] });
    await sleep(200);
    await addProduct(dom, 'gold00');
    await fillCheckout(dom, 'Pix', '12345678909');
    dom.window.document.getElementById('ckConfirmBtn').click();
    await sleep(800);
    check('tela de Pix aparece', !!dom.window.document.getElementById('pixQrModal'));
    await sleep(7000);
    const ok = (dom.window.document.getElementById('ckOk') || {}).textContent || '';
    check('mostra Pagamento confirmado!', /Pagamento confirmado/i.test(ok), ok.slice(0, 120));
    const local = JSON.parse(dom.window.localStorage.getItem('vivarth_orders') || '[]');
    const ord = local.find(o => o.order_no === 'VIV-TESTE-PIX');
    check('pedido local ficou pago', !!(ord && ord.status === 'pago'), JSON.stringify(local));
    dom.window.close();
  }

  console.log('== cadastro obrigatório — checkout sem login abre o modal ==');
  {
    const { dom, sbRpcCalls } = makeDom({ fakeSb: true, sbSession: null });
    await sleep(200);
    await addProduct(dom, 'gold00');
    await fillCheckout(dom, 'Pix', '12345678909');
    dom.window.document.getElementById('ckConfirmBtn').click();
    await sleep(500);
    const doc = dom.window.document;
    check('modal de conta abriu', doc.getElementById('authModal').style.display === 'flex');
    check('avisa que precisa entrar ou criar conta', /entre com seu login ou crie sua conta/i.test((doc.getElementById('ckOk') || {}).textContent || ''));
    check('pedido NÃO foi criado sem login', !sbRpcCalls.some(c => c.name === 'create_order'));
    dom.window.close();
  }

  console.log('== cadastro de compra simples — formulário tem só nome, e-mail e senha ==');
  {
    const { dom } = makeDom({ fakeSb: true, sbSession: null });
    await sleep(200);
    const w = dom.window;
    const doc = w.document;
    check('campo nome existe', !!doc.getElementById('authRegNome'));
    check('campo e-mail existe', !!doc.getElementById('authRegEmail'));
    check('campo senha existe', !!doc.getElementById('authRegSenha'));
    check('sem campo endereço no cadastro', !doc.getElementById('authRegEnd'));
    check('sem campo CEP no cadastro', !doc.getElementById('authRegCep'));
    check('sem campo telefone no cadastro', !doc.getElementById('authRegFone'));
    check('sem campo CPF no cadastro', !doc.getElementById('authRegCpf'));
    check('dica da regra de senha aparece no cadastro', /8 a 20 caracteres, com pelo menos 1 letra maiúscula, 1 número e 1 caractere especial/.test(doc.getElementById('authRegisterForm').textContent || ''));
    w.close();
  }

  console.log('== cadastro de compra simples — regra de senha (fraca bloqueia, válida cria) ==');
  {
    const { dom, authCalls } = makeDom({ fakeSb: true, sbSession: null });
    await sleep(200);
    const w = dom.window;
    check('regra única aceita 8, 15 e 20 caracteres', w.validPassword('Abcd123@') === true && w.validPassword('SenhaLonga123@x') === true && w.validPassword('Abcd1234@efgh56789@x') === true);
    check('regra rejeita sem maiúscula', w.validPassword('abcd1234@') === false);
    check('regra rejeita sem número', w.validPassword('Abcdefgh@') === false);
    check('regra rejeita sem caractere especial', w.validPassword('Abcd1234') === false);
    check('regra rejeita curta (7 caracteres)', w.validPassword('Abc123@') === false);
    check('regra rejeita longa (21 caracteres)', w.validPassword('Abcd1234@efgh56789@xy') === false);
    check('olhinho em todos os campos de senha', [...w.document.querySelectorAll('input[type="password"]')].length === 9 && [...w.document.querySelectorAll('input[type="password"]')].every(i => { const b = i.closest('.passWrap') && i.closest('.passWrap').querySelector('.passToggle svg'); return !!b; }));
    w.togglePass('authRegSenha', w.document.querySelector('#authRegisterForm .passToggle'));
    check('olhinho mostra a senha', w.document.getElementById('authRegSenha').type === 'text');
    w.togglePass('authRegSenha', w.document.querySelector('#authRegisterForm .passToggle'));
    check('olhinho volta a ocultar', w.document.getElementById('authRegSenha').type === 'password');
    w.showAuthModal('register');
    setVal(dom, 'authRegNome', 'Teste Comprador');
    setVal(dom, 'authRegEmail', 'novo@exemplo.com');
    setVal(dom, 'authRegSenha', 'senha123');
    await w.customerRegister({ preventDefault() {} });
    await sleep(100);
    check('senha fraca mostra a regra', /8 a 20 caracteres, com pelo menos 1 letra maiúscula, 1 número e 1 caractere especial/.test((w.document.getElementById('authOk') || {}).textContent || ''));
    check('não chamou signUp com senha fraca', !authCalls.some(c => c.method === 'signUp'));
    setVal(dom, 'authRegSenha', 'Abcd1234@');
    await w.customerRegister({ preventDefault() {} });
    await sleep(200);
    check('senha válida chamou signUp', authCalls.some(c => c.method === 'signUp' && c.email === 'novo@exemplo.com'));
    check('modal fechou após o cadastro', w.document.getElementById('authModal').style.display === 'none');
    w.close();
  }

  console.log('== cadastro de compra simples — cadastro válido cria conta, perfil só com nome/e-mail e manda e-mail ==');
  {
    const { dom, authCalls, sbRpcCalls, fetchCalls } = makeDom({ fakeSb: true, sbSession: null });
    await sleep(200);
    const w = dom.window;
    w.showAuthModal('register');
    setVal(dom, 'authRegNome', 'Novo Comprador');
    setVal(dom, 'authRegEmail', 'novo@exemplo.com');
    setVal(dom, 'authRegSenha', 'Abcd1234@');
    await w.customerRegister({ preventDefault() {} });
    await sleep(200);
    check('chamou signUp', authCalls.some(c => c.method === 'signUp' && c.email === 'novo@exemplo.com'));
    const prof = sbRpcCalls.find(c => c.name === 'create_customer_profile');
    check('salvou o perfil só com nome e e-mail', !!prof && prof.args.p_nome === 'Novo Comprador' && prof.args.p_email === 'novo@exemplo.com' && prof.args.p_cpf === null && prof.args.p_endereco === null && prof.args.p_cep === null && prof.args.p_telefone === null, JSON.stringify(prof && prof.args));
    const mail = fetchCalls.find(c => c.url.includes('send-mail'));
    check('enviou e-mail de confirmação do cadastro', !!mail && JSON.parse(mail.body).template === 'cadastro-confirmado', mail ? mail.body.slice(0, 160) : 'sem send-mail');
    check('modal fechou após o cadastro', w.document.getElementById('authModal').style.display === 'none');
    w.close();
  }

  console.log('== cadastro obrigatório — login preenche o checkout ==');
  {
    const { dom, authCalls } = makeDom({ fakeSb: true, sbSession: null, sbCustomer: { id: 'cust-1', user_id: 'user-1', nome: 'Cliente Logado', email: 'teste@exemplo.com', cpf: '12345678909', telefone: '(11) 99999-9999', endereco: 'Rua Logada, 789', cep: '90010000', cidade: null } });
    await sleep(200);
    const w = dom.window;
    w.showAuthModal('login');
    setVal(dom, 'authLoginEmail', 'teste@exemplo.com');
    setVal(dom, 'authLoginPass', 'senha123');
    await w.customerLogin({ preventDefault() {} });
    await sleep(200);
    check('chamou signInWithPassword', authCalls.some(c => c.method === 'signInWithPassword' && c.email === 'teste@exemplo.com'));
    check('modal fechou após o login', w.document.getElementById('authModal').style.display === 'none');
    check('checkout preenchido com o nome', w.document.getElementById('ckNome').value === 'Cliente Logado');
    check('checkout preenchido com o e-mail', w.document.getElementById('ckEmail').value === 'teste@exemplo.com');
    check('checkout preenchido com o CPF', w.document.getElementById('ckCpf').value === '123.456.789-09', w.document.getElementById('ckCpf').value);
    w.close();
  }

  console.log('== cadastro obrigatório — esqueci a senha pede código e redefine ==');
  {
    const { dom, fetchCalls } = makeDom({ fakeSb: true, sbSession: null });
    await sleep(200);
    const w = dom.window;
    w.showAuthModal('reset');
    setVal(dom, 'authResetEmail', 'teste@exemplo.com');
    await w.requestResetCode({ preventDefault() {} });
    await sleep(200);
    const req = fetchCalls.find(c => c.url.includes('auth-reset') && c.url.includes('action=request-code'));
    check('pediu o código para o e-mail', !!req && JSON.parse(req.body).email === 'teste@exemplo.com', req ? req.body : 'sem request-code');
    check('tela do código apareceu', w.document.getElementById('authResetCodeForm').style.display === 'block');
    setVal(dom, 'authResetCode', '123456');
    setVal(dom, 'authResetPass', 'Nova1234@');
    await w.resetPasswordWithCode({ preventDefault() {} });
    await sleep(200);
    const rst = fetchCalls.find(c => c.url.includes('auth-reset') && c.url.includes('action=reset'));
    check('redefiniu com o código', !!rst && JSON.parse(rst.body).code === '123456' && JSON.parse(rst.body).new_password === 'Nova1234@', rst ? rst.body : 'sem reset');
    check('voltou para o login', w.document.getElementById('authLoginForm').style.display === 'block');
    w.close();
  }

  console.log('== cadastro obrigatório — código errado não redefine ==');
  {
    const { dom, fetchCalls } = makeDom({ fakeSb: true, sbSession: null, resetError: 'código inválido ou expirado' });
    await sleep(200);
    const w = dom.window;
    w.showAuthModal('reset');
    setVal(dom, 'authResetEmail', 'teste@exemplo.com');
    await w.requestResetCode({ preventDefault() {} });
    await sleep(100);
    setVal(dom, 'authResetCode', '000000');
    setVal(dom, 'authResetPass', 'Nova1234@');
    await w.resetPasswordWithCode({ preventDefault() {} });
    await sleep(100);
    check('código errado mostra erro', /código inválido ou expirado/i.test((w.document.getElementById('authOk') || {}).textContent || ''));
    check('chamou o reset mesmo assim', fetchCalls.some(c => c.url.includes('auth-reset') && c.url.includes('action=reset')));
    w.close();
  }

  console.log('== cadastro de consultor — puxa os dados e pula a senha quando logado ==');
  {
    const { dom } = makeDom({ fakeSb: true, sbCustomer: { id: 'cust-1', user_id: 'user-1', nome: 'Cliente Logado', email: 'teste@exemplo.com', cpf: '12345678909', telefone: '(11) 99999-9999', endereco: 'Rua Logada, 789', cep: '90010000', cidade: 'Porto União/SC' } });
    await sleep(200);
    const w = dom.window;
    w.location.hash = '#/consultor';
    w.route();
    await sleep(100);
    check('cadastro de consultor puxou o nome', w.document.getElementById('leadNome').value === 'Cliente Logado');
    check('cadastro de consultor puxou o e-mail', w.document.getElementById('leadEmail').value === 'teste@exemplo.com');
    check('cadastro de consultor puxou o celular', w.document.getElementById('leadCelular').value === '(11) 99999-9999');
    w.selectKit('Básico');
    w.showLeadStep3();
    const pw = w.document.getElementById('leadSenha');
    check('duas caixinhas de senha visíveis mesmo logado', pw.closest('label').style.display !== 'none' && !!w.document.getElementById('leadSenha2') && w.document.getElementById('leadSenha2').closest('label').style.display !== 'none' && /caractere especial/.test(w.document.getElementById('leadStep3').textContent));
    check('regra do consultor: mesma regra única de 8 a 20 caracteres', w.validConsultantPassword('Abcd12@x')===true && w.validConsultantPassword('SenhaLonga123@x')===true && w.validConsultantPassword('Abcd1234@efgh56789@x')===true && w.validConsultantPassword('Abc12@x')===false && w.validConsultantPassword('Abcd1234@efgh56789@xy')===false && w.validConsultantPassword('Abcd1234')===false && w.validConsultantPassword('abcd1234@')===false && w.validConsultantPassword('Abcdefgh@')===false && /8 a 20 caracteres/.test(w.document.getElementById('leadStep3').textContent) && pw.minLength===8 && pw.maxLength===20 && w.document.getElementById('leadSenha2').maxLength===20);
    w.close();
  }

  console.log('== sacola em etapas: 1 sacola+cupom, 2 entrar/cadastrar, 3 pagamento ==');
  {
    const { dom } = makeDom({ fakeSb: true, sbSession: null });
    await sleep(200);
    const w = dom.window;
    w.eval("cart=[{id:'golden-bee',qty:1,consult:false}]; render();");
    w.toggleCart(true); await sleep(20);
    const vis=id=>w.document.getElementById(id).style.display!=='none';
    check('etapa 1: sacola e cupom visíveis, entrar/pagamento escondidos', vis('ckStep1') && !vis('ckStep2') && !vis('ckStep3') && w.document.getElementById('ckStep1').contains(w.document.getElementById('ckCoupon')));
    w.goCheckout(); await sleep(20);
    check('etapa 2: só entrar ou cadastrar', !vis('ckStep1') && vis('ckStep2') && !vis('ckStep3') && /Entrar com e-mail e senha/.test(w.document.getElementById('ckStep2').textContent) && /Criar cadastro/.test(w.document.getElementById('ckStep2').textContent));
    w.cartGoStep(3); await sleep(20);
    check('sem login não avança para pagamento', vis('ckStep2') && !vis('ckStep3'));
    w.eval('sbUser={id:"u1",email:"teste@exemplo.com"};');
    w.cartGoStep(3); await sleep(20);
    check('etapa 3: só pagamento/dados, sem mensagens Pix/cartão removidas', !vis('ckStep1') && !vis('ckStep2') && vis('ckStep3') && !!w.document.getElementById('ckConfirmBtn') && !/Pagamento por Pix ou cartão/.test(w.document.getElementById('drawer').textContent) && !/Pagamento via Pix — QR Code e código copia-e-cola após confirmar o pedido/.test(w.document.getElementById('drawer').textContent));
    w.cartGoStep(1); await sleep(20);
    check('voltar para a sacola funciona', vis('ckStep1') && !vis('ckStep3'));
    w.close();
  }

  console.log('== bug: criar conta com e-mail já cadastrado entra e avança ao pagamento ==');
  {
    const { dom, authCalls } = makeDom({ fakeSb: true, sbSession: null, signUpExisting: true, sbCustomer: { id: 'cust-1', nome: 'Já Cadastrado', email: 'ja@exemplo.com' } });
    await sleep(200);
    const w = dom.window;
    w.eval("cart=[{id:'golden-bee',qty:1,consult:false}]; render();");
    w.toggleCart(true); w.goCheckout(); await sleep(20);
    w.showAuthModal('register');
    setVal(dom, 'authRegNome', 'Já Cadastrado');
    setVal(dom, 'authRegEmail', 'ja@exemplo.com');
    setVal(dom, 'authRegSenha', 'Abcd1234@');
    await w.customerRegister({ preventDefault() {} });
    await sleep(200);
    check('e-mail existente tentou entrar com a senha digitada', authCalls.some(c => c.method === 'signInWithPassword' && c.email === 'ja@exemplo.com'));
    check('modal fechou e avançou à etapa 3 pagamento', w.document.getElementById('authModal').style.display === 'none' && w.document.getElementById('ckStep3').style.display !== 'none' && w.document.getElementById('ckStep2').style.display === 'none');
    w.close();
  }

  console.log('== bug: criar conta sem sessão (confirmação de e-mail) entra e avança ==');
  {
    const { dom, authCalls } = makeDom({ fakeSb: true, sbSession: null, signUpNoSession: true });
    await sleep(200);
    const w = dom.window;
    w.eval("cart=[{id:'golden-bee',qty:1,consult:false}]; render();");
    w.toggleCart(true); w.goCheckout(); await sleep(20);
    w.showAuthModal('register');
    setVal(dom, 'authRegNome', 'Novo Comprador');
    setVal(dom, 'authRegEmail', 'novo2@exemplo.com');
    setVal(dom, 'authRegSenha', 'Abcd1234@');
    await w.customerRegister({ preventDefault() {} });
    await sleep(200);
    check('sem sessão tentou entrar direto', authCalls.some(c => c.method === 'signInWithPassword'));
    check('avançou à etapa 3 pagamento', w.document.getElementById('ckStep3').style.display !== 'none');
    w.close();
  }

  console.log('== bug: e-mail existente com senha errada mostra aviso (não some) ==');
  {
    const { dom } = makeDom({ fakeSb: true, sbSession: null, signUpExisting: true, signInError: { message: 'Invalid login credentials' } });
    await sleep(200);
    const w = dom.window;
    w.showAuthModal('register');
    setVal(dom, 'authRegNome', 'Já Cadastrado');
    setVal(dom, 'authRegEmail', 'ja@exemplo.com');
    setVal(dom, 'authRegSenha', 'Abcd1234@');
    await w.customerRegister({ preventDefault() {} });
    await sleep(200);
    check('aviso de e-mail já cadastrado visível na aba Entrar', w.document.getElementById('authLoginForm').style.display === 'block' && /já está cadastrado/i.test(w.document.getElementById('authOk').textContent || ''), w.document.getElementById('authOk').textContent);
    w.close();
  }

  console.log('== bug: signUp devolve ERRO já cadastrado (confirmação desligada) entra e avança ==');
  {
    const { dom, authCalls } = makeDom({ fakeSb: true, sbSession: null, signUpError: { message: 'User already registered' }, sbCustomer: { id: 'cust-1', nome: 'Já Cadastrado', email: 'ja@exemplo.com' } });
    await sleep(200);
    const w = dom.window;
    w.eval("cart=[{id:'golden-bee',qty:1,consult:false}]; render();");
    w.toggleCart(true); w.goCheckout(); await sleep(20);
    w.showAuthModal('register');
    setVal(dom, 'authRegNome', 'Já Cadastrado');
    setVal(dom, 'authRegEmail', 'ja@exemplo.com');
    setVal(dom, 'authRegSenha', 'Abcd1234@');
    await w.customerRegister({ preventDefault() {} });
    await sleep(200);
    check('erro já cadastrado tentou entrar com a senha digitada', authCalls.some(c => c.method === 'signInWithPassword' && c.email === 'ja@exemplo.com'));
    check('modal fechou e avançou à etapa 3 pagamento', w.document.getElementById('authModal').style.display === 'none' && w.document.getElementById('ckStep3').style.display !== 'none');
    w.close();
  }

  console.log('== bug: compra não trava com "aguarde segundos" (bloqueio antigo no aparelho é ignorado) ==');
  {
    const { dom, authCalls } = makeDom({ fakeSb: true, sbSession: null, sbCustomer: { id: 'cust-1', nome: 'Cliente Logado', email: 'teste@exemplo.com' } });
    await sleep(200);
    const w = dom.window;
    // Aparelho do dono: bloqueio local de 52s gravado de tentativas anteriores.
    w.localStorage.setItem('vivarth_login_guard_cliente', JSON.stringify({ fails: [], blockedUntil: Date.now() + 52000 }));
    w.eval("cart=[{id:'golden-bee',qty:1,consult:false}]; render();");
    w.toggleCart(true); w.goCheckout(); await sleep(20);
    w.showAuthModal('login');
    setVal(dom, 'authLoginEmail', 'teste@exemplo.com');
    setVal(dom, 'authLoginPass', 'Abcd1234@');
    await w.customerLogin({ preventDefault() {} });
    await sleep(200);
    check('login certo entra na hora mesmo com bloqueio antigo gravado', authCalls.filter(c => c.method === 'signInWithPassword').length === 1);
    check('avançou à etapa 3 pagamento sem esperar', w.document.getElementById('authModal').style.display === 'none' && w.document.getElementById('ckStep3').style.display !== 'none');
    check('nenhuma mensagem de aguardar segundos', !/Aguarde \d+ segundos|Muitas tentativas/.test(w.document.getElementById('authOk').textContent || ''));
    w.close();
  }

  console.log('== bug: senha errada várias vezes não bloqueia e mostra a saída ==');
  {
    const { dom, authCalls } = makeDom({ fakeSb: true, sbSession: null, signInFailTimes: 6, sbCustomer: { id: 'cust-1', nome: 'Cliente Logado', email: 'teste@exemplo.com' } });
    await sleep(200);
    const w = dom.window;
    w.eval("cart=[{id:'golden-bee',qty:1,consult:false}]; render();");
    w.toggleCart(true); w.goCheckout(); await sleep(20);
    w.showAuthModal('login');
    setVal(dom, 'authLoginEmail', 'teste@exemplo.com');
    setVal(dom, 'authLoginPass', 'Errada123@');
    for (let i = 0; i < 6; i++) { await w.customerLogin({ preventDefault() {} }); await sleep(20); }
    const msg = w.document.getElementById('authOk').textContent || '';
    check('6 senhas erradas: sem "aguarde segundos"', !/Aguarde \d+ segundos|Muitas tentativas/.test(msg), msg);
    check('mensagem oferece esqueci a senha ou outro e-mail', /Esqueci a senha/.test(msg) && /outro e-mail/.test(msg), msg);
    check('e-mail já vai preenchido para recuperar a senha', w.document.getElementById('authResetEmail').value === 'teste@exemplo.com');
    check('uma tentativa por clique, sem repetir sozinho', authCalls.filter(c => c.method === 'signInWithPassword').length === 6);
    setVal(dom, 'authLoginPass', 'Abcd1234@');
    await w.customerLogin({ preventDefault() {} });
    await sleep(200);
    check('senha certa depois dos erros avança ao pagamento', w.document.getElementById('ckStep3').style.display !== 'none' && w.document.getElementById('authModal').style.display === 'none');
    w.close();
  }

  console.log('== bug: clique duplo no botão amarelo é uma tentativa só ==');
  {
    const { dom, authCalls } = makeDom({ fakeSb: true, sbSession: null, signUpExisting: true, sbCustomer: { id: 'cust-1', nome: 'Já Cadastrado', email: 'ja@exemplo.com' } });
    await sleep(200);
    const w = dom.window;
    w.eval("cart=[{id:'golden-bee',qty:1,consult:false}]; render();");
    w.toggleCart(true); w.goCheckout(); await sleep(20);
    w.showAuthModal('register');
    setVal(dom, 'authRegNome', 'Já Cadastrado');
    setVal(dom, 'authRegEmail', 'ja@exemplo.com');
    setVal(dom, 'authRegSenha', 'Abcd1234@');
    await Promise.all([w.customerRegister({ preventDefault() {} }), w.customerRegister({ preventDefault() {} }), w.customerRegister({ preventDefault() {} })]);
    await sleep(200);
    check('clique triplo no cadastro = 1 signUp', authCalls.filter(c => c.method === 'signUp').length === 1);
    check('login automático = no máximo 1 tentativa', authCalls.filter(c => c.method === 'signInWithPassword').length === 1);
    check('avançou à etapa 3 pagamento', w.document.getElementById('ckStep3').style.display !== 'none');
    w.close();
  }

  console.log('== bug: limite do servidor não manda esperar, oferece seguir ==');
  {
    const { dom } = makeDom({ fakeSb: true, sbSession: null, signInError: { message: 'Request rate limit reached', status: 429 } });
    await sleep(200);
    const w = dom.window;
    w.showAuthModal('login');
    setVal(dom, 'authLoginEmail', 'teste@exemplo.com');
    setVal(dom, 'authLoginPass', 'Abcd1234@');
    await w.customerLogin({ preventDefault() {} });
    await sleep(100);
    const msg = w.document.getElementById('authOk').textContent || '';
    check('limite do servidor sem "aguarde segundos"', !/Aguarde \d+ segundos/.test(msg), msg);
    check('limite do servidor oferece esqueci a senha ou outro e-mail', /Esqueci a senha/.test(msg) && /outro e-mail/.test(msg) && /sacola continua guardada/.test(msg), msg);
    w.close();
  }

  console.log('== favoritos — coração sem login abre o modal e não salva ==');
  {
    const { dom, favCalls } = makeDom({ fakeSb: true, sbSession: null });
    await sleep(200);
    const w = dom.window;
    w.toggleFav('gold00');
    await sleep(100);
    check('modal de conta abriu', w.document.getElementById('authModal').style.display === 'flex');
    check('avisa que precisa entrar para favoritar', /para salvar seus favoritos/i.test((w.document.getElementById('authOk') || {}).textContent || ''));
    check('contador de favoritos continua zero', (w.document.getElementById('favN') || {}).textContent === '0');
    check('nada foi salvo na conta', !favCalls.some(c => c.method === 'insert'));
    w.close();
  }

  console.log('== favoritos — coração logado salva na conta, lista mostra e desfavoritar apaga ==');
  {
    const { dom, favCalls } = makeDom({ fakeSb: true });
    await sleep(200);
    const w = dom.window;
    w.toggleFav('gold00');
    await sleep(100);
    check('contador de favoritos virou 1', (w.document.getElementById('favN') || {}).textContent === '1');
    const ins = favCalls.find(c => c.method === 'insert');
    check('salvou na tabela favorites', !!ins && ins.row.product_id === 'gold00' && ins.row.user_id === 'user-1', JSON.stringify(ins && ins.row));
    w.showFavs();
    check('lista de favoritos mostra o produto', /Gold Nº 00/.test(w.document.getElementById('grid').innerHTML));
    w.toggleFav('gold00');
    await sleep(100);
    check('contador voltou a zero', (w.document.getElementById('favN') || {}).textContent === '0');
    check('apagou da tabela favorites', favCalls.some(c => c.method === 'delete') && favCalls.some(c => c.method === 'eq' && c.col === 'product_id' && c.val === 'gold00'));
    w.close();
  }

  console.log('== favoritos — coração antes do login salva depois que a pessoa entra ==');
  {
    const { dom, favCalls } = makeDom({ fakeSb: true, sbSession: null, sbCustomer: { id: 'cust-1', user_id: 'user-1', nome: 'Cliente Logado', email: 'teste@exemplo.com', cpf: '12345678909', telefone: '(11) 99999-9999', endereco: 'Rua Logada, 789', cep: '90010000', cidade: null } });
    await sleep(200);
    const w = dom.window;
    w.toggleFav('gold00');
    await sleep(100);
    check('modal abriu para o favorito pendente', w.document.getElementById('authModal').style.display === 'flex');
    setVal(dom, 'authLoginEmail', 'teste@exemplo.com');
    setVal(dom, 'authLoginPass', 'senha123');
    await w.customerLogin({ preventDefault() {} });
    await sleep(200);
    check('favorito pendente foi salvo na conta', favCalls.some(c => c.method === 'insert' && c.row.product_id === 'gold00'));
    check('contador de favoritos virou 1', (w.document.getElementById('favN') || {}).textContent === '1');
    w.close();
  }

  console.log('== botão flutuante único (bolinha da Vivi) ==');
  {
    const { dom } = makeDom({ fakeSb: true });
    await sleep(200);
    const w = dom.window;
    check('sem bolinha flutuante de WhatsApp', !w.document.getElementById('whatsappFloat') && !w.document.querySelector('.wa'));
    const btn = w.document.getElementById('viviBtn');
    check('bolinha única da Vivi existe', !!btn);
    check('bolinha só com a foto da Vivi, sem texto visível', !!btn && btn.textContent.trim() === '' && !!btn.querySelector('.viviFace') && !btn.querySelector('svg'));
    check('Vivi loira de headset piscando no botão', !!btn && btn.querySelectorAll('.viviFace .viviLid').length===2 && /@keyframes viviBlink/.test(HTML) && /@keyframes viviBreathe/.test(HTML));
    check('número em constante única no código', (HTML.match(/WHATSAPP_NUMBER = "5551920012441"/g) || []).length === 1);
    check('links do rodapé usam a mesma constante',
      [...w.document.querySelectorAll('[data-whatsapp-link]')].every(a => a.href === 'https://wa.me/5551920012441'));
    btn.click(); await sleep(50);
    check('bolinha abre o chat da Vivi', w.document.getElementById('viviPanel').classList.contains('on'));
    check('sem botão grande de WhatsApp no chat (só em último caso)',
      !w.document.getElementById('viviWhats') && !w.document.querySelector('#viviPanel .viviWhats'));
    w.closeViviChat();
    w.location.hash = '#/consultor'; w.route(); await sleep(50);
    check('bolinha visível também no Seja Consultor (lp-mode não esconde)',
      w.document.body.classList.contains('lp-mode') && !!w.document.getElementById('viviBtn'));
    w.close();
  }

  console.log('== chat da Vivi (assistente virtual) ==');
  {
    const { dom, fetchCalls } = makeDom({ fakeSb: true });
    await sleep(200);
    const w = dom.window;
    const btn = w.document.getElementById('viviBtn');
    check('bolinha da Vivi com rótulo acessível', !!btn && /Tire sua dúvida/.test(btn.getAttribute('aria-label') || ''));
    check('painel começa fechado', !w.document.getElementById('viviPanel').classList.contains('on'));
    w.openViviChat();
    await sleep(50);
    check('painel abre', w.document.getElementById('viviPanel').classList.contains('on'));
    check('saudação apresenta a Vivi', /Eu sou a Vivi, assistente virtual da Vivarth/.test(w.document.getElementById('viviMsgs').textContent));
    const quick = [...w.document.querySelectorAll('#viviQuick button')].map(b => b.textContent);
    check('respostas prontas aparecem', JSON.stringify(quick)===JSON.stringify(['Como ser consultor','Como comprar','Formas de pagamento','Fretes e prazos','Coleção Gold','Falar com atendente']), quick.join('|'));
    check('sem botão de WhatsApp ao abrir o chat',
      !w.document.querySelector('#viviPanel .viviWhats'));
    // Resposta pronta: como ser consultor (instantânea, base local, curta).
    [...w.document.querySelectorAll('#viviQuick button')].find(b => b.textContent === 'Como ser consultor').click();
    await sleep(50);
    check('resposta pronta curta de consultor com preço real', /R\$ 299,99/.test(w.document.getElementById('viviMsgs').textContent) && !w.document.querySelector('#viviPanel .viviWhats'));
    // Pergunta livre: função responde 404 no mock -> fallback local da base.
    setVal(dom, 'viviInput', 'como funciona o frete?');
    await w.sendViviChat({ preventDefault() {} });
    await sleep(100);
    check('pergunta conhecida responde local sem depender da função', /Frete grátis/.test(w.document.getElementById('viviMsgs').textContent));
    check('sem função no ar, responde pela base local (frete grátis)', /Frete grátis nas compras a partir de R\$ 149,99/.test(w.document.getElementById('viviMsgs').textContent));
    // Pergunta fora da base: não inventa, oferece WhatsApp.
    setVal(dom, 'viviInput', 'qual a previsão do tempo amanhã?');
    await w.sendViviChat({ preventDefault() {} });
    await sleep(100);
    check('fora da base: não inventa e oferece o WhatsApp na mensagem', /prefiro não passar uma informação incorreta/.test(w.document.getElementById('viviMsgs').textContent) && !!w.document.querySelector('#viviMsgs .viviWhats') && w.document.querySelector('#viviMsgs .viviWhats').href === 'https://wa.me/5551920012441?text=' + encodeURIComponent('Olá! Vim pelo site da Vivarth e quero atendimento.'));
    w.closeViviChat();
    check('Vivi: atendente nas caixinhas e Gold por número/referência', [...w.document.querySelectorAll('#viviQuick button')].some(b=>b.textContent==='Falar com atendente') && /Sauvage/.test(w.viviLocalAnswer('qual o gold numero 0?')||'') && /Nº 51/.test(w.viviLocalAnswer('tem La Vie Est Belle?')||'') && /qual é a sua dúvida/.test(w.viviLocalAnswer('quero falar com atendente')||'') && /7 a 14 dias/.test(w.viviLocalAnswer('qual o prazo de entrega?')||'') && /14 a 21 dias/.test(w.viviLocalAnswer('cade meu produto?')||'') && /VIV-1234/.test(w.viviLocalAnswer('meu pedido é VIV-1234')||'') && /R\$ 189,90/.test(w.viviLocalAnswer('quanto custa a Viva Art?')||''));
    check('painel fecha', !w.document.getElementById('viviPanel').classList.contains('on'));
    w.close();
  }

  console.log('== aba Viva Art (sem filtro de gênero) + Nº 1 a Nº 9 ==');
  {
    const { dom } = makeDom({ fakeSb: true });
    await sleep(200);
    const w = dom.window;
    check('link Viva Art no menu', [...w.document.querySelectorAll('nav a[href="#/perfumes-autorais"]')].some(a => a.textContent.trim() === 'Viva Art'));
    check('menu não usa Perfumes Autorais', ![...w.document.querySelectorAll('nav a')].some(a => a.textContent.trim() === 'Perfumes Autorais'));
    w.location.hash = '#/perfumes-autorais'; w.route(); await sleep(50);
    check('aba abre na view autorais', w.document.getElementById('view-autorais').classList.contains('on'));
    const grid = w.document.getElementById('autoralGrid');
    check('Bourbon Nº 1 no card', /Viva Art Bourbon Nº 1/.test(grid.textContent));
    check('Candy Noir Nº 2 no card', /Viva Art Candy Noir Nº 2/.test(grid.textContent));
    check('Candy Noir Sweet Blend', /Sweet Blend/.test(grid.textContent));
    check('Deep Freeze Nº 3 no card', /Viva Art Deep Freeze Nº 3/.test(grid.textContent));
    check('Deep Freeze Ice Accord no card', /Ice Accord/.test(grid.textContent));
    check('sem filtros de gênero na aba', !w.document.querySelector('[data-autoral-filter]'));
    check('sem selo de gênero nos cards', !/Feminino|Masculino/.test(grid.textContent));
    check('Honey Noir Nº 4 no card', /Viva Art Honey Noir Nº 4/.test(grid.textContent));
    check('Honey Noir Golden Seduction no card', /Golden Seduction/.test(grid.textContent));
    check('Red Inferno Nº 5 no card', /Viva Art Red Inferno Nº 5/.test(grid.textContent));
    check('Red Inferno Ember Force no card', /Ember Force/.test(grid.textContent));
    check('Blush Nº 6 no card', /Viva Art Blush Nº 6/.test(grid.textContent));
    check('Blush Soft Floral Fruity', /Soft Floral Fruity/.test(grid.textContent));
    check('Cardamom Wood Nº 7 no card', /Viva Art Cardamom Wood Nº 7/.test(grid.textContent));
    check('Cardamom Wood Spicy Woody', /Spicy Woody/.test(grid.textContent));
    check('Madeleine Nº 8 no card', /Viva Art Madeleine Nº 8/.test(grid.textContent));
    check('Madeleine Floral Oriental Gourmand no card', /Floral Oriental Gourmand/.test(grid.textContent));
    check('Saffron Amber Nº 9 no card', /Viva Art Saffron Amber Nº 9/.test(grid.textContent));
    check('Saffron Amber Oriental Spicy no card', /Oriental Spicy/.test(grid.textContent));
    check('ordem Nº 1 a Nº 9', grid.textContent.indexOf('Bourbon') < grid.textContent.indexOf('Candy Noir') && grid.textContent.indexOf('Candy Noir') < grid.textContent.indexOf('Deep Freeze') && grid.textContent.indexOf('Deep Freeze') < grid.textContent.indexOf('Honey Noir') && grid.textContent.indexOf('Honey Noir') < grid.textContent.indexOf('Red Inferno') && grid.textContent.indexOf('Red Inferno') < grid.textContent.indexOf('Blush') && grid.textContent.indexOf('Blush') < grid.textContent.indexOf('Cardamom Wood') && grid.textContent.indexOf('Cardamom Wood') < grid.textContent.indexOf('Madeleine') && grid.textContent.indexOf('Madeleine') < grid.textContent.indexOf('Saffron Amber'));
    check('card enxuto sem descrição longa', !/cereja negra/i.test(grid.textContent) && !/Uma doçura rara/.test(grid.textContent) && !/Saída:/.test(grid.textContent));
    check('50 ml Parfum', /50 ml/.test(grid.textContent) && /Parfum/.test(grid.textContent));
    check('grade só com foto, nome, valor e COMPRAR', grid.querySelectorAll('.autoral-card .buy').length === 10 && grid.querySelectorAll('.autoral-card img').length === 10);
    check('preço R$ 189,90', /R\$ 189,90/.test(grid.textContent), grid.textContent.slice(0, 200));
    check('imagem do produto no card', !!grid.querySelector('img'));
    check('sem bolinha 12h nos cards Viva Art', grid.querySelectorAll('.fix-badge').length === 0 && !/12h/.test(grid.textContent));
    const buyBtn = [...grid.querySelectorAll('button')].find(b => b.textContent === 'COMPRAR');
    check('botão COMPRAR existe', !!buyBtn);
    buyBtn.click(); await sleep(50);
    check('COMPRAR coloca na sacola', w.document.getElementById('cartN').textContent === '1');
    // COMPRAR do Candy Noir (segundo card)
    const candyCard = [...grid.querySelectorAll('.autoral-card')].find(c => /Candy Noir/.test(c.textContent));
    const buyBtn2 = [...candyCard.querySelectorAll('button')].find(b => b.textContent === 'COMPRAR');
    check('botão COMPRAR Candy Noir existe', !!buyBtn2);
    buyBtn2.click(); await sleep(50);
    check('COMPRAR Candy Noir coloca na sacola', w.document.getElementById('cartN').textContent === '2');
    // COMPRAR do Deep Freeze (terceiro card)
    const freezeCard = [...grid.querySelectorAll('.autoral-card')].find(c => /Deep Freeze/.test(c.textContent));
    check('preço Deep Freeze R$ 189,90', /R\$ 189,90/.test(freezeCard.textContent));
    const buyBtn3 = [...freezeCard.querySelectorAll('button')].find(b => b.textContent === 'COMPRAR');
    buyBtn3.click(); await sleep(50);
    check('COMPRAR Deep Freeze coloca na sacola', w.document.getElementById('cartN').textContent === '3');
    const honeyCard = [...grid.querySelectorAll('.autoral-card')].find(c => /Honey Noir/.test(c.textContent));
    check('preço Honey Noir R$ 189,90', /R\$ 189,90/.test(honeyCard.textContent));
    const buyBtn4 = [...honeyCard.querySelectorAll('button')].find(b => b.textContent === 'COMPRAR');
    buyBtn4.click(); await sleep(50);
    check('COMPRAR Honey Noir coloca na sacola', w.document.getElementById('cartN').textContent === '4');
    const infernoCard = [...grid.querySelectorAll('.autoral-card')].find(c => /Red Inferno/.test(c.textContent));
    check('preço Red Inferno R$ 189,90', /R\$ 189,90/.test(infernoCard.textContent));
    const buyBtn5 = [...infernoCard.querySelectorAll('button')].find(b => b.textContent === 'COMPRAR');
    buyBtn5.click(); await sleep(50);
    check('COMPRAR Red Inferno coloca na sacola', w.document.getElementById('cartN').textContent === '5');
    const blushCard = [...grid.querySelectorAll('.autoral-card')].find(c => /Blush/.test(c.textContent));
    check('preço Blush R$ 189,90', /R\$ 189,90/.test(blushCard.textContent));
    const buyBtn6 = [...blushCard.querySelectorAll('button')].find(b => b.textContent === 'COMPRAR');
    buyBtn6.click(); await sleep(50);
    check('COMPRAR Blush coloca na sacola', w.document.getElementById('cartN').textContent === '6');
    const cardamomCard = [...grid.querySelectorAll('.autoral-card')].find(c => /Cardamom Wood/.test(c.textContent));
    check('preço Cardamom Wood R$ 189,90', /R\$ 189,90/.test(cardamomCard.textContent));
    const buyBtn7 = [...cardamomCard.querySelectorAll('button')].find(b => b.textContent === 'COMPRAR');
    buyBtn7.click(); await sleep(50);
    check('COMPRAR Cardamom Wood coloca na sacola', w.document.getElementById('cartN').textContent === '7');
    const madeleineCard = [...grid.querySelectorAll('.autoral-card')].find(c => /Madeleine/.test(c.textContent));
    check('preço Madeleine R$ 189,90', /R\$ 189,90/.test(madeleineCard.textContent));
    const buyBtn8 = [...madeleineCard.querySelectorAll('button')].find(b => b.textContent === 'COMPRAR');
    buyBtn8.click(); await sleep(50);
    check('COMPRAR Madeleine coloca na sacola', w.document.getElementById('cartN').textContent === '8');
    const saffronCard = [...grid.querySelectorAll('.autoral-card')].find(c => /Saffron Amber/.test(c.textContent));
    check('preço Saffron Amber R$ 189,90', /R\$ 189,90/.test(saffronCard.textContent));
    const buyBtn9 = [...saffronCard.querySelectorAll('button')].find(b => b.textContent === 'COMPRAR');
    buyBtn9.click(); await sleep(50);
    check('COMPRAR Saffron Amber coloca na sacola', w.document.getElementById('cartN').textContent === '9');
    w.openModal('madeleine-n8'); await sleep(50);
    check('modal Madeleine com pirâmide e família', /Madeleine/.test(w.document.getElementById('mName').textContent) && /framboesa/i.test(w.document.getElementById('ptab1').textContent) && /Floral Oriental Gourmand/.test(w.document.getElementById('ptab1').textContent));
    check('reguinhas da Madeleine no modal', w.document.querySelectorAll('#mFragranceProfile .regua').length === 4);
    w.closeModal(); await sleep(50);
    w.openModal('saffron-amber-n9'); await sleep(50);
    check('modal Saffron Amber com pirâmide e família', /Saffron Amber/.test(w.document.getElementById('mName').textContent) && /açafrão/i.test(w.document.getElementById('ptab1').textContent) && /Oriental Especiada/.test(w.document.getElementById('ptab1').textContent));
    check('reguinhas do Saffron Amber no modal', w.document.querySelectorAll('#mFragranceProfile .regua').length === 4);
    w.closeModal(); await sleep(50);
    w.openModal('cardamom-wood-n7'); await sleep(50);
    check('modal Cardamom Wood com pirâmide e família', /Cardamom Wood/.test(w.document.getElementById('mName').textContent) && /cardamomo da Guatemala/i.test(w.document.getElementById('ptab1').textContent) && /Amadeirada Especiada/.test(w.document.getElementById('ptab1').textContent));
    check('reguinhas do Cardamom Wood no modal', w.document.querySelectorAll('#mFragranceProfile .regua').length === 4);
    w.closeModal(); await sleep(50);
    w.openModal('blush-n6'); await sleep(50);
    check('modal Blush com pirâmide e família', /Blush/.test(w.document.getElementById('mName').textContent) && /pera fresca/i.test(w.document.getElementById('ptab1').textContent) && /Floral Frutada/.test(w.document.getElementById('ptab1').textContent));
    check('reguinhas do Blush no modal', w.document.querySelectorAll('#mFragranceProfile .regua').length === 4);
    w.closeModal(); await sleep(50);
    // Modal do produto
    w.openModal('bourbon-n1'); await sleep(50);
    check('modal com nome e preço', /Bourbon/.test(w.document.getElementById('mName').textContent) && /189,90/.test(w.document.getElementById('mPrice').textContent));
    check('modal com pirâmide olfativa', /Pirâmide olfativa/.test(w.document.getElementById('ptab1').textContent) && /Notas de saída:/.test(w.document.getElementById('ptab1').textContent) && /bourbon envelhecido/i.test(w.document.getElementById('ptab1').textContent));
    check('modal com família olfativa', /Família olfativa:/.test(w.document.getElementById('ptab1').textContent));
    check('reguinhas visíveis de cara no modal, fora das abas', w.document.querySelectorAll('#mFragranceProfile .regua').length === 4 && w.document.getElementById('mFragranceProfile').style.display !== 'none' && /Perfil da fragrância/.test(w.document.getElementById('mFragranceProfile').textContent) && /Intensidade/.test(w.document.getElementById('mFragranceProfile').textContent) && /Amadeirado/.test(w.document.getElementById('mFragranceProfile').textContent) && !w.document.getElementById('ptab1').contains(w.document.getElementById('mFragranceProfile')));
    check('sem bolinha 12h no modal', !w.document.getElementById('mFixBadge') && !/12h de fixação/.test(w.document.getElementById('modal').textContent));
    w.closeModal();
    // Catálogo da loja também lista
    w.location.hash = '#/?cat=' + encodeURIComponent('Viva Art'); w.route(); await sleep(50);
    check('categoria Viva Art no catálogo', /Bourbon/.test(w.document.getElementById('grid').textContent) && /Candy Noir/.test(w.document.getElementById('grid').textContent) && /Deep Freeze/.test(w.document.getElementById('grid').textContent) && /Honey Noir/.test(w.document.getElementById('grid').textContent) && /Red Inferno/.test(w.document.getElementById('grid').textContent) && /Blush/.test(w.document.getElementById('grid').textContent) && /Cardamom Wood/.test(w.document.getElementById('grid').textContent) && /Madeleine/.test(w.document.getElementById('grid').textContent) && /Saffron Amber/.test(w.document.getElementById('grid').textContent));
    w.close();
  }

  console.log('== voltar dentro do site (flechinha + botão do aparelho) ==');
  {
    const { dom } = makeDom({ fakeSb: true });
    const w = dom.window;
    const modalOn = () => w.document.getElementById('modal').classList.contains('on');
    const drawerOn = () => w.document.getElementById('drawer').classList.contains('on');
    const autoraisOn = () => w.document.getElementById('view-autorais').classList.contains('on');
    w.location.hash = '#/perfumes-autorais'; w.route(); await sleep(50);
    check('aba Viva Art visível', autoraisOn());
    w.openModal('bourbon-n1'); await sleep(50);
    check('modal do perfume abre', modalOn());
    check('flechinha de voltar no modal', !!w.document.querySelector('#modal .backBtn'));
    check('abrir produto registra no histórico', w.location.hash === '#/produto/bourbon-n1', w.location.hash);
    w.history.back(); await sleep(500);
    check('voltar do aparelho fecha o modal', !modalOn());
    check('voltar retorna para a aba Viva Art', w.location.hash === '#/perfumes-autorais' && autoraisOn(), w.location.hash);
    // Flechinha do modal
    w.openModal('candy-noir-n2'); await sleep(50);
    w.document.querySelector('#modal .backBtn').click(); await sleep(100);
    check('flechinha fecha o modal e volta para a aba', !modalOn() && w.location.hash === '#/perfumes-autorais' && autoraisOn(), w.location.hash);
    // Sacola: voltar fecha sem sair da aba
    w.toggleCart(true); await sleep(50);
    check('sacola abre com flechinha', drawerOn() && !!w.document.querySelector('#drawer .backBtn'));
    w.history.back(); await sleep(100);
    check('voltar fecha a sacola sem sair da aba', !drawerOn() && w.location.hash === '#/perfumes-autorais' && autoraisOn(), w.location.hash);
    // Login sobre a sacola: cada voltar fecha só a tela de cima
    w.toggleCart(true); w.showAuthModal('login'); await sleep(50);
    check('login abre sobre a sacola', w.document.getElementById('authModal').style.display === 'flex' && drawerOn());
    check('flechinha no login', !!w.document.querySelector('#authModal .backBtn'));
    w.history.back(); await sleep(100);
    check('voltar fecha só o login, sacola continua', w.document.getElementById('authModal').style.display === 'none' && drawerOn());
    w.history.back(); await sleep(100);
    check('voltar de novo fecha a sacola', !drawerOn() && autoraisOn());
    w.close();
  }
  {
    // Link direto de produto (compartilhado pelo consultor)
    const { dom } = makeDom({ fakeSb: true, url: 'https://vivarthoficial.github.io/?indicador=VIV1001#/produto/bourbon-n1' });
    const w = dom.window; await sleep(100);
    check('link direto abre o perfume', w.document.getElementById('modal').classList.contains('on'));
    w.history.back(); await sleep(100);
    check('voltar do link direto cai na aba Viva Art', !w.document.getElementById('modal').classList.contains('on') && w.location.hash === '#/perfumes-autorais' && w.document.getElementById('view-autorais').classList.contains('on'), w.location.hash);
    w.close();
  }


  console.log('== painel do dono (#/admin) ==');
  {
    // Sem login de dono: só a tela de login, nenhum dado pedido ao servidor.
    const { dom, sbRpcCalls } = makeDom({ fakeSb: true, sbSession: null });
    const w = dom.window; await sleep(150);
    w.location.hash = '#/admin'; w.route(); await sleep(50);
    check('#/admin abre a Área do Dono', w.document.getElementById('view-dono').classList.contains('on'));
    check('sem login: tela de login do dono visível', w.document.getElementById('ownerLogin').style.display !== 'none');
    check('sem login: painel escondido', w.document.getElementById('ownerDash').style.display === 'none');
    check('sem login: não chama admin_panel_data', !sbRpcCalls.some(c => c.name === 'admin_panel_data'));
    w.close();
  }
  {
    // Login comum (não é dono): negado, painel continua escondido.
    const { dom } = makeDom({ fakeSb: true, sbSession: null, isAdmin: false });
    const w = dom.window; await sleep(150);
    w.location.hash = '#/admin'; w.route(); await sleep(50);
    w.document.getElementById('ownerEmail').value = 'cliente@exemplo.com';
    w.document.getElementById('ownerCode').value = 'Senha1';
    await w.ownerLogin({ preventDefault() {} }); await sleep(50);
    check('login sem permissão de dono é negado', /não tem permissão de dono/.test(w.document.getElementById('ownerOk').textContent));
    check('negado: painel continua escondido', w.document.getElementById('ownerDash').style.display === 'none');
    w.close();
  }
  {
    // Dono logado: resumo, pedidos, cadastros e saques do servidor (mock).
    const panelData = {
      summary: { sales_today: 189.90, orders_today: 1, sales_7d: 379.80, orders_7d: 2, sales_month: 569.70, orders_month: 3, sales_total: 569.70, orders_paid_total: 3, orders_waiting_payment: 1, orders_to_ship: 1, orders_shipped: 1 },
      orders: [
        { order_no: 'VIV-9001', created_at: '2026-12-11T10:00:00Z', customer_name: 'Maria Teste', address: 'Rua A, 123 — CEP 89400-000', customer_phone: '51999990000', customer_email: 'maria@exemplo.com', payment: 'Pix', total: 189.90, status: 'pago', fulfillment_status: null, items: [{ id: 'bourbon-n1', qty: 1, price: 189.90 }] },
        { order_no: 'VIV-9002', created_at: '2026-12-11T09:00:00Z', customer_name: 'João Teste', address: 'Rua B, 45', payment: 'Cartão de crédito', total: 59.99, status: 'aguardando pagamento', items: [{ id: 'splash', qty: 1, price: 59.99 }] },
      ],
      consultants: [{ nome: 'Consultora Teste', email: 'cons@exemplo.com', celular: '51988880000', kit: 'Premium', payment_status: 'confirmado', code: 'VIV1001', created_at: '2026-12-10T10:00:00Z' }],
      consultants_total: 1, consultants_kit_paid: 1,
      customers: [{ nome: 'Cliente Teste', email: 'cli@exemplo.com', telefone: '51977770000', cidade: 'Porto União/SC', created_at: '2026-12-11T08:00:00Z' }],
      customers_total: 1,
      withdrawals_pending: [{ id: '11111111-1111-1111-1111-111111111111', consultant_code: 'VIV1001', amount: 50, status: 'solicitado', created_at: '2026-12-11T07:00:00Z' }],
    };
    const { dom, sbRpcCalls } = makeDom({ fakeSb: true, isAdmin: true, rpcData: { admin_panel_data: panelData, admin_set_order_shipping: {}, decide_withdrawal: {}, admin_list_consultants: [] } });
    const w = dom.window; await sleep(250);
    w.location.hash = '#/admin'; w.route(); await sleep(150);
    const panel = w.document.getElementById('adminPanel');
    check('dono logado vê o painel', w.document.getElementById('ownerDash').style.display !== 'none');
    check('resumo: vendas hoje', /Vendas hoje/.test(panel.textContent) && /189,90/.test(panel.textContent));
    check('resumo: para embalar/enviar e aguardando pagamento', /Para embalar\/enviar/.test(panel.textContent) && /Aguardando pagamento/.test(panel.textContent));
    check('resumo honesto sem visitas inventadas', /Visitas ao site: sem dados ainda/.test(panel.textContent));
    check('pedido pago listado com cliente e total', /VIV-9001/.test(panel.textContent) && /Maria Teste/.test(panel.textContent));
    check('pedido aguardando pagamento sem botão de enviar', /VIV-9002/.test(panel.textContent) && panel.querySelectorAll('.admin-order').length === 2);
    w.adminToggleOrder('VIV-9001');
    check('detalhe do pedido abre com endereço e itens', w.document.getElementById('ao-VIV-9001').classList.contains('open') && /Rua A, 123/.test(panel.textContent) && /Bourbon/.test(panel.textContent));
    w.document.getElementById('track-VIV-9001').value = 'BR123456789';
    await w.adminSetShipping('VIV-9001', 'enviado'); await sleep(50);
    const shipCall = sbRpcCalls.find(c => c.name === 'admin_set_order_shipping');
    check('marcar enviado chama o RPC com rastreio', !!shipCall && shipCall.args.p_order_no === 'VIV-9001' && shipCall.args.p_status === 'enviado' && shipCall.args.p_tracking_code === 'BR123456789');
    check('consultores recentes com kit pago', /Consultora Teste/.test(panel.textContent) && /kit pago/.test(panel.textContent));
    check('clientes recentes', /Cliente Teste/.test(panel.textContent));
    check('saque pendente visível', /Saques pendentes/.test(panel.textContent) && /VIV1001/.test(panel.textContent));
    w.close();
  }
  {
    // SQL do painel ainda não rodado: mensagem honesta, sem número falso.
    const { dom } = makeDom({ fakeSb: true, isAdmin: true, rpcErrors: { admin_panel_data: { code: 'PGRST202', message: 'Could not find the function public.admin_panel_data in the schema cache' } }, rpcData: { admin_list_consultants: [] } });
    const w = dom.window; await sleep(250);
    w.location.hash = '#/admin'; w.route(); await sleep(150);
    check('sem SQL rodado: avisa que falta admin-painel.sql', /admin-painel\.sql/.test(w.document.getElementById('adminPanel').textContent));
    w.close();
  }

  {
    // Link de recuperação do Supabase (#access_token=...&type=recovery):
    // abre a tela de definir nova senha, aceita senha longa na regra
    // única (8 a 20) e mostra o botão do painel.
    const { dom, authCalls } = makeDom({ fakeSb: true, url: 'https://vivarthoficial.github.io/#access_token=tok-recuperacao&refresh_token=tok-r&expires_in=3600&type=recovery' });
    const w = dom.window; await sleep(250);
    check('link de recuperação abre a tela de nova senha', w.document.getElementById('view-nova-senha').classList.contains('on'));
    check('formulário de nova senha visível', w.document.getElementById('npForm').style.display !== 'none');
    w.document.getElementById('npPass').value = 'SenhaLonga123@x';
    w.document.getElementById('npPass2').value = 'SenhaLonga123@x';
    await w.submitNewPassword({ preventDefault() {} }); await sleep(50);
    const upd = authCalls.find(c => c.method === 'updateUser');
    check('salvar chama updateUser com a senha longa', !!upd && upd.password === 'SenhaLonga123@x');
    check('sucesso mostra botão Entrar no Painel do Dono (#/admin)', w.document.getElementById('npDone').style.display === 'block' && /Entrar no Painel do Dono/.test(w.document.getElementById('npDone').textContent) && /#\/admin/.test(w.document.getElementById('npDone').innerHTML));
    w.close();
  }
  {
    // Senha curta ou diferente nos dois campos: bloqueia sem chamar o servidor.
    const { dom, authCalls } = makeDom({ fakeSb: true, url: 'https://vivarthoficial.github.io/#access_token=tok-recuperacao&type=recovery' });
    const w = dom.window; await sleep(250);
    w.document.getElementById('npPass').value = 'abc';
    w.document.getElementById('npPass2').value = 'abc';
    await w.submitNewPassword({ preventDefault() {} }); await sleep(50);
    check('senha fora da regra é recusada na tela de recuperação', /8 a 20 caracteres/.test(w.document.getElementById('npOk').textContent) && !authCalls.find(c => c.method === 'updateUser'));
    w.document.getElementById('npPass').value = 'SenhaBoa1@';
    w.document.getElementById('npPass2').value = 'OutraSenha1@';
    await w.submitNewPassword({ preventDefault() {} }); await sleep(50);
    check('senhas diferentes são recusadas', /não são iguais/.test(w.document.getElementById('npOk').textContent) && !authCalls.find(c => c.method === 'updateUser'));
    w.close();
  }
  {
    // Link expirado: mensagem clara em português, formulário escondido.
    const { dom } = makeDom({ fakeSb: true, sbSession: null, url: 'https://vivarthoficial.github.io/#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired' });
    const w = dom.window; await sleep(250);
    check('link expirado mostra mensagem clara', w.document.getElementById('view-nova-senha').classList.contains('on') && w.document.getElementById('npExpired').style.display === 'block' && /expirou ou já foi usado/.test(w.document.getElementById('npExpired').textContent));
    check('link expirado esconde o formulário', w.document.getElementById('npForm').style.display === 'none');
    w.close();
  }


  console.log('== blindagem (fase 1) ==');
  {
    check('CSP presente e bloqueia objetos', /Content-Security-Policy/.test(HTML) && /object-src 'none'/.test(HTML));
    check('CSP libera Supabase e Cielo/pagador', /ayjhtartapdlsuynfqwm\.supabase\.co/.test(HTML) && /pagador\.com\.br/.test(HTML));
    check('sem link da Área do Dono no site público', !/href="#\/area-do-dono"/.test(HTML));
    check('sem botão de login de demonstração do dono', !/Entrar em modo demonstração/.test(HTML));
    const { dom } = makeDom({ fakeSb: true, sbSession: null });
    const w = dom.window; await sleep(150);
    check('safeImgSrc barra javascript: e data:text', w.safeImgSrc('javascript:alert(1)') === '' && w.safeImgSrc('data:text/html;base64,PHNjcmlwdD4=') === '');
    check('safeImgSrc aceita data:image e caminho do site', /^data:image\/jpeg/.test(w.safeImgSrc('data:image/jpeg;base64,/9j/abc')) && w.safeImgSrc('img/gold-00.jpg') === 'img/gold-00.jpg');
    const evil = w.card({ id: 'x1', name: '<script>alert(1)</' + 'script>', cat: 'Perfumes', price: 10, photos: ['javascript:alert(1)'] });
    check('card escapa nome e descarta foto perigosa (anti-XSS)', !/<script>alert/.test(evil) && !/javascript:/.test(evil) && /&lt;script&gt;/.test(evil));
    // Limite de tentativas: 5 falhas bloqueiam.
    for (let i = 0; i < 5; i++) w.loginRegisterFail('teste');
    check('5 falhas de login bloqueiam por 1 min', w.loginBlockedFor('teste') > 0);
    w.loginRegisterOk('teste');
    check('login certo limpa o bloqueio', w.loginBlockedFor('teste') === 0);
    // Sessão do painel expira (12h total / 2h ocioso).
    const now = Date.now();
    w.localStorage.setItem('vivarth_owner_since', JSON.stringify(now - 13 * 60 * 60 * 1000));
    w.localStorage.setItem('vivarth_owner_activity', JSON.stringify(now));
    check('sessão do painel expira após 12h', w.ownerSessionExpired(now) === true);
    w.localStorage.setItem('vivarth_owner_since', JSON.stringify(now));
    w.localStorage.setItem('vivarth_owner_activity', JSON.stringify(now - 3 * 60 * 60 * 1000));
    check('sessão do painel expira após 2h sem uso', w.ownerSessionExpired(now) === true);
    w.localStorage.setItem('vivarth_owner_activity', JSON.stringify(now));
    check('sessão recente do painel continua válida', w.ownerSessionExpired(now) === false);
    check('sbMsg não vaza mensagem crua do servidor', w.sbMsg({ message: 'relation "public.orders" does not exist at character 15' }) === 'Algo deu errado. Tente de novo.');
    w.close();
  }
  {
    // Rastreamento pela RPC mínima (sem dados pessoais).
    const { dom, sbRpcCalls } = makeDom({ fakeSb: true, sbSession: null, rpcData: { track_order: { order_no: 'VIV-7777', total: 189.90, status: 'pago', payment: 'Pix', fulfillment_status: 'enviado', tracking_code: 'BR999' } } });
    const w = dom.window; await sleep(150);
    w.document.getElementById('trcInput').value = 'VIV-7777';
    await w.trackOrder({ preventDefault() {} }); await sleep(50);
    check('rastrear usa a RPC track_order', sbRpcCalls.some(c => c.name === 'track_order'));
    check('rastrear mostra envio e rastreio da RPC', /enviado/.test(w.document.getElementById('trcOk').textContent) && /BR999/.test(w.document.getElementById('trcOk').textContent));
    w.close();
  }


  console.log('== produtos pelo painel (fase 2) ==');
  {
    // Catálogo vem do banco: produto novo do painel aparece na loja.
    const dbRows = [
      { id: 'novo-do-painel', name: 'Produto Novo do Painel', description: 'Cadastrado pelo dono', price: 49.90, consult_price: 24.95, pv: 25, category: 'Perfumes', image: 'https://exemplo.com/novo.jpg', stock: 10, active: true, sort_order: 0, extra: {} },
      { id: 'bourbon-n1', name: 'Viva Art Bourbon Nº 1 — 50 ml', description: 'desc', price: 199.90, consult_price: 99.95, pv: 95, category: 'Viva Art', image: null, stock: null, active: true, sort_order: 1, extra: { fixacao: '12h', autoral: { nome: 'Viva Art Bourbon Nº 1', concentracao: 'Parfum', volume: '50 ml', familia: 'Amadeirada', descricao: 'desc autoral', notas: { saida: 'a', coracao: 'b', fundo: 'c' }, reguas: { intensidade: 80 } } } },
    ];
    const { dom } = makeDom({ fakeSb: true, rpcData: { public_products: dbRows } });
    const w = dom.window; await sleep(300);
    check('produto do banco aparece na loja', /Produto Novo do Painel/.test(w.document.getElementById('grid').textContent));
    check('preço editado no painel vale na loja (199,90)', /199,90/.test(w.document.getElementById('grid').textContent));
    w.location.hash = '#/perfumes-autorais'; w.route(); await sleep(50);
    check('Viva Art do banco mantém foto do código (fallback de imagem)', /data:image\/webp/.test(w.document.getElementById('autoralGrid').innerHTML));
    w.close();
  }
  {
    // Banco vazio/sem SQL: fallback para o catálogo do código.
    const { dom } = makeDom({ fakeSb: true, rpcData: { public_products: [] } });
    const w = dom.window; await sleep(300);
    check('banco vazio: loja usa catálogo do código (nunca vazia)', /Vivarth Gold/.test(w.document.getElementById('grid').textContent));
    w.location.hash = '#/perfumes-autorais'; w.route(); await sleep(50);
    const grid = w.document.getElementById('autoralGrid');
    check('coleção Viva Art fecha 10 perfumes', grid.querySelectorAll('.autoral-card').length === 10, String(grid.querySelectorAll('.autoral-card').length));
    check('Libre Éclat Nº 10 na aba sem bolinha 12h', /Libre Éclat Nº 10/.test(grid.textContent) && !/12h/.test(grid.textContent));
    w.openModal('libre-eclat-n10'); await sleep(50);
    check('modal do Libre Éclat com pirâmide e reguinhas', /lavanda francesa/i.test(w.document.body.textContent) && /Perfil da fragrância/.test(w.document.body.textContent));
    w.close();
  }
  {
    // Painel: aba Produtos lista, cadastra e desativa via RPCs do dono.
    const adminRows = [
      { id: 'gold00', name: 'Vivarth Gold Nº 00', description: '', price: 119.99, consult_price: 59.99, pv: 60, category: 'Perfumes', image: null, stock: null, active: true, sort_order: 0, extra: {}, deleted_at: null },
    ];
    const { dom, sbRpcCalls } = makeDom({ fakeSb: true, isAdmin: true, rpcData: {
      admin_panel_data: { summary: {}, orders: [], consultants: [], customers: [], withdrawals_pending: [] },
      admin_list_consultants: [], admin_list_products: adminRows,
      admin_upsert_product: {}, admin_set_product_active: true, public_products: [],
    } });
    const w = dom.window; await sleep(300);
    w.location.hash = '#/admin'; w.route(); await sleep(150);
    check('painel tem abas intuitivas', !!w.document.querySelector('[data-tab-btn="produtos"]') && !!w.document.querySelector('[data-tab-btn="pedidos"]') && !!w.document.querySelector('[data-tab-btn="configuracoes"]'));
    w.adminShowTab('produtos'); await sleep(100);
    check('aba Produtos lista o catálogo do banco', /Vivarth Gold Nº 00/.test(w.document.getElementById('adminProducts').textContent));
    check('aba Produtos esconde o resumo', w.document.getElementById('adminPanel').style.display === 'none');
    w.adminNewProduct(); await sleep(50);
    w.document.getElementById('apName').value = 'Perfume Teste Novo';
    w.document.getElementById('apPrice').value = '149,90';
    await w.adminSaveProduct({ preventDefault() {} }); await sleep(100);
    const up = sbRpcCalls.find(c => c.name === 'admin_upsert_product');
    check('cadastrar produto chama admin_upsert_product com preço certo', !!up && up.args.p.name === 'Perfume Teste Novo' && up.args.p.price === 149.90 && up.args.p.id === 'perfume-teste-novo');
    await w.adminSetProductActive('gold00', false); await sleep(50);
    check('desativar produto chama o RPC certo', sbRpcCalls.some(c => c.name === 'admin_set_product_active' && c.args.p_id === 'gold00' && c.args.p_active === false));
    w.close();
  }


  {
    // Body Splash Collection: aba própria reaproveitando os itens da loja.
    const { dom } = makeDom({ fakeSb: true, rpcData: { public_products: [] } });
    const w = dom.window; await sleep(300);
    check('menu tem Body Splash Collection', /href="#\/body-splash"/.test(w.document.body.innerHTML));
    w.location.hash = '#/body-splash'; w.route(); await sleep(50);
    check('#/body-splash abre a coleção', w.document.getElementById('view-bodysplash').classList.contains('on'));
    const bs = w.document.getElementById('bsGrid');
    check('coleção só com os três novos (Golden Bee, Ruby Glow, Purple Dream)', bs.querySelectorAll('.card').length === 3 && /Golden Bee/.test(bs.textContent) && /Ruby Glow/.test(bs.textContent) && /Purple Dream/.test(bs.textContent) && !/N-00|N-01|Árabe/.test(bs.textContent), String(bs.querySelectorAll('.card').length));
    check('N-00 removido do catálogo', !w.eval("PRODUCTS.some(function(x){ return x.id === 'bs00'; })") && !/Body Splash Vivarth N-00/.test(w.document.body.textContent));
    check('produtos sem foto real fora do site', w.eval("!PRODUCTS.some(function(x){ return ['bs01','bs02','whey01','kitb'].indexOf(x.id)>-1; }) && PRODUCTS.every(function(x){ return x.photos&&x.photos.length; })"));
    check('Golden Bee R$ 129,99 comprável', /129,99/.test(bs.textContent));
    w.openModal('golden-bee'); await sleep(50);
    check('modal do Golden Bee com pirâmide e reguinhas', /mel dourado/i.test(w.document.body.textContent) && /Perfil da fragrância/.test(w.document.body.textContent));
    w.closeModal(); await sleep(50);
    w.add('golden-bee', 1); await sleep(50);
    check('Golden Bee entra na sacola', /Golden Bee/.test(w.document.getElementById('cartItems').textContent));
    w.close();
  }


  console.log('== cupons e métricas (fase 3) ==');
  {
    // Ruby Glow na coleção com descrição oficial.
    const { dom } = makeDom({ fakeSb: true, rpcData: { public_products: [] } });
    const w = dom.window; await sleep(300);
    w.location.hash = '#/body-splash'; w.route(); await sleep(50);
    const bs = w.document.getElementById('bsGrid');
    check('Ruby Glow na Body Splash Collection R$ 129,99', /Ruby Glow/.test(bs.textContent) && /129,99/.test(bs.textContent));
    w.openModal('ruby-glow'); await sleep(50);
    check('modal do Ruby Glow: cereja/framboesa e RED FRUITY BLOOM', /cereja vermelha/i.test(w.document.body.textContent) && /RED FRUITY BLOOM/.test(w.document.body.textContent));
    w.close();
  }
  {
    // Cupom validado no servidor: desconto vem da resposta do banco.
    const { dom, sbRpcCalls } = makeDom({ fakeSb: true, rpcData: {
      public_products: [],
      validate_coupon: { valid: true, code: 'TESTE20', kind: 'percent', value: 20, discount: 23.998 },
    } });
    const w = dom.window; await sleep(300);
    w.add('gold00', 1); await sleep(50);
    w.document.getElementById('ckCoupon').value = 'teste20';
    await w.applyCoupon(); await sleep(50);
    check('applyCoupon pergunta ao servidor (validate_coupon)', sbRpcCalls.some(c => c.name === 'validate_coupon' && c.args.p_code === 'TESTE20'));
    check('desconto de 20% aplicado no total', Math.abs(w.cartTotalAfterDiscount() - 95.99) < 0.02, String(w.cartTotalAfterDiscount()));
    check('mensagem de cupom aplicado', /TESTE20 aplicado/.test(w.document.getElementById('couponOk').textContent));
    w.close();
  }
  {
    // Cupom recusado pelo servidor não dá desconto.
    const { dom } = makeDom({ fakeSb: true, rpcData: {
      public_products: [],
      validate_coupon: { valid: false, message: 'Este cupom já venceu.' },
    } });
    const w = dom.window; await sleep(300);
    w.add('gold00', 1); await sleep(50);
    w.document.getElementById('ckCoupon').value = 'VELHO10';
    await w.applyCoupon(); await sleep(50);
    check('cupom vencido recusado pelo servidor, sem desconto', /já venceu/.test(w.document.getElementById('couponOk').textContent) && Math.abs(w.cartTotalAfterDiscount() - 119.99) < 0.02);
    w.close();
  }
  {
    // PRIMEIRACOMPRA: servidor valida 1ª compra do cliente logado.
    const { dom, sbRpcCalls } = makeDom({ fakeSb: true, rpcData: {
      public_products: [],
      validate_coupon: { valid: true, code: 'PRIMEIRACOMPRA', kind: 'percent', value: 10, discount: 11.999 },
    } });
    const w = dom.window; await sleep(300);
    w.add('gold00', 1); await sleep(50);
    w.document.getElementById('ckCoupon').value = 'primeiracompra';
    await w.applyCoupon(); await sleep(50);
    check('PRIMEIRACOMPRA validado no servidor com e-mail do logado', sbRpcCalls.some(c => c.name === 'validate_coupon' && c.args.p_code === 'PRIMEIRACOMPRA' && !!c.args.p_email));
    check('PRIMEIRACOMPRA dá 10% OFF', Math.abs(w.cartTotalAfterDiscount() - 107.99) < 0.02, String(w.cartTotalAfterDiscount()));
    w.close();
  }
  {
    // PRIMEIRACOMPRA recusado (já comprou) não dá desconto.
    const { dom } = makeDom({ fakeSb: true, rpcData: {
      public_products: [],
      validate_coupon: { valid: false, message: 'O cupom PRIMEIRACOMPRA vale só na primeira compra, e sua conta já tem compra concluída.' },
    } });
    const w = dom.window; await sleep(300);
    w.add('gold00', 1); await sleep(50);
    w.document.getElementById('ckCoupon').value = 'PRIMEIRACOMPRA';
    await w.applyCoupon(); await sleep(50);
    check('PRIMEIRACOMPRA recusado para quem já comprou', /primeira compra/.test(w.document.getElementById('couponOk').textContent) && Math.abs(w.cartTotalAfterDiscount() - 119.99) < 0.02);
    w.close();
  }
  {
    // Painel: aba Cupons + métricas no Resumo.
    const { dom, sbRpcCalls } = makeDom({ fakeSb: true, isAdmin: true, rpcData: {
      admin_panel_data: { summary: { sales_today: 189.90, orders_today: 1 }, orders: [], consultants: [], customers: [], withdrawals_pending: [] },
      admin_list_consultants: [], public_products: [],
      admin_metrics: { ticket_medio: 154.95, sales_by_day: [{ day: '2026-12-11', total: 189.90, orders: 1 }],
        top_products: [{ id: 'bourbon-n1', qty: 3, total: 569.70 }],
        orders_by_status: [{ status: 'pago', orders: 3, total: 569.70 }],
        top_consultants: [{ code: 'VIV1001', orders: 2, total: 379.80 }],
        consultants_by_day: [{ day: '2026-12-11', signups: 2 }], customers_by_day: [{ day: '2026-12-11', signups: 5 }],
        coupon_uses: [{ code: 'VIVARTH10', uses: 2, discount_total: 37.98 }] },
      admin_list_coupons: [{ code: 'VIVARTH10', kind: 'percent', value: 10, min_subtotal: 0, max_uses: null, uses_count: 2, ends_at: null, active: true }],
      admin_upsert_coupon: {},
    } });
    const w = dom.window; await sleep(300);
    w.location.hash = '#/admin'; w.route(); await sleep(200);
    const panel = w.document.getElementById('adminPanel');
    check('métricas: ticket médio e vendas por dia', /Ticket médio/.test(panel.textContent) && /154,95/.test(panel.textContent) && /Vendas por dia/.test(panel.textContent));
    check('métricas: mais vendidos e quem vende', /Produtos mais vendidos/.test(panel.textContent) && /Bourbon/.test(panel.textContent) && /Consultores que mais vendem/.test(panel.textContent));
    check('métricas: cadastros e cupons usados', /Cadastros nos últimos 30 dias/.test(panel.textContent) && /VIVARTH10/.test(panel.textContent));
    w.adminShowTab('cupons'); await sleep(100);
    check('aba Cupons lista cupons do servidor', /VIVARTH10/.test(w.document.getElementById('adminCoupons').textContent) && /10% de desconto/.test(w.document.getElementById('adminCoupons').textContent));
    w.adminNewCoupon(); await sleep(50);
    w.document.getElementById('acCode').value = 'NATAL15';
    w.document.getElementById('acValue').value = '15';
    await w.adminSaveCoupon({ preventDefault() {} }); await sleep(100);
    const up = sbRpcCalls.find(c => c.name === 'admin_upsert_coupon');
    check('criar cupom chama admin_upsert_coupon', !!up && up.args.p.code === 'NATAL15' && up.args.p.value === 15 && up.args.p.kind === 'percent');
    w.close();
  }


  {
    const { dom } = makeDom({ fakeSb: true, rpcData: { public_products: [] } });
    const w = dom.window; await sleep(300);
    w.location.hash = '#/body-splash'; w.route(); await sleep(50);
    const bs = w.document.getElementById('bsGrid');
    check('Purple Dream na Body Splash Collection R$ 129,99', /Purple Dream/.test(bs.textContent) && /129,99/.test(bs.textContent));
    w.openModal('purple-dream'); await sleep(50);
    check('modal do Purple Dream: violeta/íris e DREAMY FLORAL GLOW', /violeta/i.test(w.document.body.textContent) && /DREAMY FLORAL GLOW/.test(w.document.body.textContent));
    // Descrição em abinha fechada; Notas em aba própria; preço/COMPRAR visíveis.
    check('descrição vem fechada ao abrir o produto', !w.document.getElementById('ptab0').classList.contains('on') && !w.document.getElementById('ptab1').classList.contains('on'));
    check('preço e COMPRAR visíveis sem abrir aba', /129,99/.test(w.document.getElementById('mPrice').textContent) && !!w.document.getElementById('mBuy'));
    check('body splash: 4 reguinhas visíveis de cara, sem abrir aba', w.document.getElementById('mFragranceProfile').style.display !== 'none' && w.document.querySelectorAll('#mFragranceProfile .regua').length === 4 && ['Intensidade','Frescor','Doçura','Amadeirado'].every(function(t){return w.document.getElementById('mFragranceProfile').textContent.indexOf(t)>=0;}) && w.document.getElementById('mFragranceProfile').compareDocumentPosition(w.document.querySelector('.ptabs')) & 4);
    check('modal sem caixinhas Entrega e troca/Pagamento', !w.document.getElementById('ptab2') && !w.document.getElementById('ptab3') && !Array.from(w.document.querySelectorAll('.ptabs button')).some(b => /Entrega e troca|Pagamento/.test(b.textContent)));
    const btnDesc = Array.from(w.document.querySelectorAll('.ptabs button')).find(b => b.textContent === 'Descrição');
    btnDesc.click(); await sleep(30);
    check('aba Descrição abre ao apertar', w.document.getElementById('ptab0').classList.contains('on'));
    btnDesc.click(); await sleep(30);
    check('aba Descrição fecha ao apertar de novo', !w.document.getElementById('ptab0').classList.contains('on'));
    const btnNotas = w.document.getElementById('ptabBtnNotas');
    check('aba Notas visível no Purple Dream', btnNotas.style.display !== 'none');
    btnNotas.click(); await sleep(30);
    check('aba Notas mostra a pirâmide olfativa', w.document.getElementById('ptab1').classList.contains('on') && /Pirâmide olfativa/.test(w.document.getElementById('ptab1').textContent));
    // Lightbox: clicar na foto abre em tela cheia; fecha no ×, fora, Esc e voltar.
    w.document.getElementById('mImg').click(); await sleep(50);
    check('clicar na foto abre tela cheia', w.document.getElementById('lightbox').classList.contains('on') && !!w.document.getElementById('lbImg').src);
    check('foto única: setinhas escondidas', !w.document.getElementById('lbPrev').classList.contains('on') && !w.document.getElementById('mGalPrev').classList.contains('on'));
    w.document.querySelector('.lb-close').click(); await sleep(80);
    check('lightbox fecha no × e modal continua aberto', !w.document.getElementById('lightbox').classList.contains('on') && w.document.getElementById('modal').classList.contains('on'));
    w.openLightbox(); await sleep(50);
    w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape' })); await sleep(80);
    check('lightbox fecha com Esc', !w.document.getElementById('lightbox').classList.contains('on'));
    w.openLightbox(); await sleep(50);
    w.document.getElementById('lightbox').click(); await sleep(80);
    check('lightbox fecha clicando fora da foto', !w.document.getElementById('lightbox').classList.contains('on'));
    w.openLightbox(); await sleep(50);
    w.history.back(); await sleep(120);
    check('voltar do aparelho fecha a foto sem sair do modal', !w.document.getElementById('lightbox').classList.contains('on') && w.document.getElementById('modal').classList.contains('on'));
    // Galeria com fotos extras (estrutura pronta p/ 2-3 fotos por produto).
    const pd = w.eval("PRODUCTS.find(function(x){ return x.id === 'purple-dream'; })");
    pd.photos = [pd.photos[0], 'img/banner-eclipse.jpg', 'img/banner-exotico.jpg'];
    w.openModal('purple-dream'); await sleep(50);
    check('galeria: setinhas e contador com 3 fotos', w.document.getElementById('mGalNext').classList.contains('on') && /1 \/ 3/.test(w.document.getElementById('mGalCount').textContent));
    w.document.getElementById('mGalNext').click(); await sleep(30);
    check('setinha próxima troca a foto do modal', /2 \/ 3/.test(w.document.getElementById('mGalCount').textContent));
    w.document.getElementById('mGalPrev').click(); await sleep(30);
    check('setinha anterior volta a foto do modal', /1 \/ 3/.test(w.document.getElementById('mGalCount').textContent));
    const wrap = w.document.getElementById('mPhotoWrap');
    const swipe = (el, x0, x1) => {
      const mk = x => { const e = new w.Event(el === wrap ? 'touchstart' : 'touchend'); return e; };
      const ts = new w.Event('touchstart'); ts.changedTouches = [{ clientX: x0, clientY: 100 }]; el.dispatchEvent(ts);
      const te = new w.Event('touchend'); te.changedTouches = [{ clientX: x1, clientY: 100 }]; el.dispatchEvent(te);
    };
    swipe(wrap, 200, 80); await sleep(30);
    check('swipe no modal avança a foto', /2 \/ 3/.test(w.document.getElementById('mGalCount').textContent));
    w.openLightbox(); await sleep(50);
    check('lightbox abre na foto atual com setas e bolinhas', /2 \/ 3/.test(w.document.getElementById('lbCount').textContent) && w.document.getElementById('lbDots').classList.contains('on'));
    w.document.getElementById('lbNext').click(); await sleep(30);
    check('setinha do lightbox avança', /3 \/ 3/.test(w.document.getElementById('lbCount').textContent));
    swipe(w.document.getElementById('lightbox'), 80, 220); await sleep(30);
    check('swipe no lightbox volta a foto', /2 \/ 3/.test(w.document.getElementById('lbCount').textContent));
    w.closeLightbox(); await sleep(80);

    // Estrutura modelo: topo, busca, confiança, consultor (2026-12-11)
    const hdr = w.document.querySelector('header');
    check('topo: busca "O que você procura hoje?"', w.document.getElementById('q').placeholder === 'O que você procura hoje?');
    check('topo: Seja um Consultor uma vez só + Escritório Virtual', w.document.querySelectorAll('.topbar a[href="#/consultor"], header a[href="#/consultor"]').length === 1 && !!w.document.querySelector('.topbar a[href="#/escritorio"]'));
    check('topo: sem Rastrear Pedido no topo/menu', w.document.querySelectorAll('.topbar a[href="#/rastrear"], header a[href="#/rastrear"], nav a[href="#/rastrear"]').length === 0);
    w.eval('sbUser=null; updateHeaderAccount();');
    check('topo: Entre ou cadastre-se', /entre ou/.test(hdr.textContent) && /cadastre-se/.test(hdr.textContent));
    check('topo: Favoritos e Sacola com contador', !!w.document.getElementById('favN') && !!w.document.getElementById('cartN'));
    const cartBtn = w.document.querySelector('header .hIconBtn.cart');
    check('topo: sacola só com ícone, sem a palavra Sacola (aria-label mantido)', !!cartBtn && cartBtn.getAttribute('aria-label') === 'Sacola' && !/Sacola/.test(cartBtn.textContent) && !!cartBtn.querySelector('svg'));
    w.eval('cart.length=0; favs.length=0; render();'); await sleep(20);
    check('contadores escondidos quando zero', w.document.getElementById('favN').style.display === 'none' && w.document.getElementById('cartN').style.display === 'none');
    w.eval("cart.push({id:'gold00',qty:2}); favs.push('gold00'); render();"); await sleep(20);
    check('contadores aparecem com item', w.document.getElementById('cartN').style.display !== 'none' && w.document.getElementById('cartN').textContent === '2' && w.document.getElementById('favN').style.display !== 'none' && w.document.getElementById('favN').textContent === '1');
    w.eval('cart.length=0; favs.length=0; render();'); await sleep(20);
    check('topo: sem link do painel admin', w.document.querySelectorAll('header a[href="#/admin"], nav a[href="#/admin"], footer a[href="#/admin"]').length === 0);
    check('menu: Viva Art e Body Splash Collection', !!w.document.querySelector('nav a[href="#/perfumes-autorais"]') && !!w.document.querySelector('nav a[href="#/body-splash"]'));
    w.document.querySelector('.accountBtn').click(); await sleep(60);
    check('Entre/cadastre-se abre o login', w.document.getElementById('authModal').style.display === 'flex');
    w.closeAuthModal(); await sleep(60);
    const q = w.document.getElementById('q'); q.value = 'Golden Bee'; w.render(); await sleep(30);
    check('busca encontra Golden Bee', /Golden Bee/.test(w.document.getElementById('grid').textContent) && w.document.getElementById('secProdutos').style.display === 'block');
    q.value = ''; w.render(); await sleep(30);
    check('home sem faixa amarela de confiança', !w.document.querySelector('.trustStrip'));
    check('home sem bloco Empreenda/Seja Consultor', !w.document.querySelector('.consultorBlock'));
    check('rodapé sem selos/faixas de confiança', !w.document.querySelector('.footTrust') && !/Compra protegida|Pagamento seguro/.test(w.document.querySelector('footer').textContent));

    // Cadastro completo + Meu site (2026-12-11)
    const formHtml = w.adminProductFormHtml({ id: 'x', name: 'X', stock: 10, sku: 'SKU-9', weight_g: 350, height_cm: 12, width_cm: 8, length_cm: 8 });
    check('formulário tem SKU, peso, dimensões e estoque', /apSku/.test(formHtml) && /apWeight/.test(formHtml) && /apHeight/.test(formHtml) && /apWidth/.test(formHtml) && /apLength/.test(formHtml) && /apStock/.test(formHtml) && /SKU-9/.test(formHtml));
    check('painel tem aba Meu site', !!w.document.querySelector('[data-tab-btn="meusite"]'));
    const gb = w.eval("PRODUCTS.find(function(x){ return x.id === 'golden-bee'; })");
    gb.stock = 0; w.renderBodySplash(); await sleep(30);
    check('produto sem estoque aparece Esgotado', /Esgotado/.test(w.document.getElementById('bsGrid').textContent));
    gb.stock = null; w.renderBodySplash(); await sleep(30);

    // Carrossel de Natal da capa (2026-12-11)
    const hero = w.document.getElementById('heroCarousel');
    const natalSlides = hero ? hero.querySelectorAll('.slide.natal') : [];
    check('carrossel de Natal com 4 artes embutidas', natalSlides.length === 4 && Array.prototype.every.call(natalSlides, s => { const a = s.querySelector('img.art'); return a && a.src.indexOf('data:image/webp;base64,') === 0; }));
    check('carrossel: cliques levam a loja, Viva Art e presentes', natalSlides[0].getAttribute('href') === '#/?cat=Perfumes' && natalSlides[1].getAttribute('href') === '#/perfumes-autorais' && natalSlides[2].getAttribute('href') === '#/perfumes-autorais' && /Red Blend/.test(natalSlides[2].querySelector('img.art').alt) && natalSlides[3].getAttribute('href') === '#/?cat=Kits');
    check('fotos em alta qualidade (WebP embutida otimizada)', (()=>{ const p=w.eval("PRODUCTS.find(function(x){return x.id==='golden-bee'})"); const a=w.eval("AUTORAIS[0]"); return p.photos[0].indexOf('data:image/webp;base64,')===0 && p.photos[0].length>40000 && a.imagem.indexOf('data:image/webp;base64,')===0 && a.imagem.length>30000; })());
    check('carrossel celular: arte preenche sem bordas laterais', /aspect-ratio:3\/4/.test(HTML) && /\.hero \.slide\.natal\{width:100%;height:auto;aspect-ratio:3\/4;max-height:none\}/.test(HTML) && /\.slide\.natal img\.art\{position:absolute;inset:0;width:100%;height:100%;object-fit:cover/.test(HTML));
    check('carrossel: fundo desfocado da própria arte', Array.prototype.every.call(natalSlides, s => /data:image/.test(s.querySelector('.bgBlur').style.backgroundImage)));
    check('carrossel: setinhas e bolinhas presentes', !!hero.querySelector('.heroArrow.prev') && !!hero.querySelector('.heroArrow.next') && hero.querySelectorAll('.dots button').length === 4);
    w.slide(0); hero.dispatchEvent(new w.MouseEvent('mouseenter',{bubbles:true})); w.slideGo(1); await sleep(20);
    check('carrossel: setinha avança para o banner 2', natalSlides[1].classList.contains('on') && hero.querySelectorAll('.dots button')[1].classList.contains('on'));
    w.slideGo(-1); w.slideGo(-1); await sleep(20);
    check('carrossel: setinha volta e gira para o banner 4', natalSlides[3].classList.contains('on'));
    hero.querySelectorAll('.dots button')[0].click(); await sleep(20);
    check('carrossel: bolinha volta ao banner 1', natalSlides[0].classList.contains('on'));
    hero.dispatchEvent(new w.MouseEvent('mouseenter')); await sleep(10);
    const pausedOnHover = w.eval('heroPaused');
    hero.dispatchEvent(new w.MouseEvent('mouseleave')); await sleep(10);
    check('carrossel: pausa com mouse em cima e retoma ao sair', pausedOnHover === true && w.eval('heroPaused') === false);
    const ts = new w.Event('touchstart'); ts.touches = [{ clientX: 300 }]; hero.dispatchEvent(ts);
    const te = new w.Event('touchend'); te.changedTouches = [{ clientX: 180 }]; hero.dispatchEvent(te); await sleep(20);
    check('carrossel: swipe para a esquerda avança o banner', natalSlides[1].classList.contains('on'));
    check('carrossel: título da capa oculto sobre a arte', w.document.getElementById('heroOv1').hidden === true);
    check('celular: menu hambúrguer com Entrar, Escritório e Favoritos', w.document.querySelectorAll('nav .menuOnly').length >= 4 && /Entre ou Cadastre-se/.test(w.document.querySelector('nav').textContent) && /Escritório Virtual/.test(w.document.querySelector('nav').textContent) && /Favoritos/.test(w.document.querySelector('nav').textContent));
    check('busca com lupa em SVG (sem emoji)', !!w.document.querySelector('.search button svg') && !/🔍/.test(w.document.querySelector('.search button').textContent));
    const strip = w.document.querySelector('.benefitsStrip');
    check('faixinha de benefícios em letreiro', !!strip && /3x sem juros/.test(strip.textContent) && !/10x/.test(strip.textContent) && /Frete grátis nas compras a partir de R\$ 149,99/.test(strip.textContent) && /Envio rápido para todo o Brasil/.test(strip.textContent) && !/PRIMEIRACOMPRA/.test(strip.textContent));
    check('seção Para presentear', /Para presentear/.test(w.document.getElementById('view-loja').textContent));
    check('topo mostra frete grátis dinâmico', (()=>{ const vazio=/Frete grátis a partir de/.test(w.document.getElementById('topbarText').textContent) && !w.document.getElementById('topFreteFill'); w.eval("cart=[{id:'golden-bee',qty:1}]; updateTopFrete();"); const comItem=/Faltam/.test(w.document.getElementById('topbarText').textContent) && !!w.document.getElementById('topFreteFill'); w.eval('cart=[]; updateTopFrete();'); return vazio && comItem; })());
    check('menu tem Quero ser consultor', /Quero ser consultor/.test(w.document.querySelector('nav').textContent));
    check('prateleiras com setas', w.document.querySelectorAll('.shelfArrow').length >= 2);
    check('card mostra parcelamento 3x', /em até 3x.*sem juros/.test(w.document.querySelector('#shelfPara').textContent));
    check('sem faixa conheça a linha na home', w.document.querySelectorAll('.knowLine').length === 0 && !w.document.querySelector('.catShortcuts'));
    check('cupom final com botão Aproveitar', /Aproveitar/.test(w.document.querySelector('.coupon').textContent));
    check('rodapé com central de atendimento e CNPJ', /Central de Atendimento/i.test(w.document.querySelector('footer.siteFooter').textContent) && w.document.querySelector('footer.siteFooter').textContent.includes('41.993.477/0001-00'));
    check('rodapé simplificado sem categorias repetidas', (()=>{ const f=w.document.querySelector('footer.siteFooter'); const t=f.textContent; return !!f && !/Comprar|Empreender|Institucional/.test(t) && /GOAT ONE GROUP/.test(t) && /Nossas Linhas/.test(t) && !!f.querySelector('a[href="#/consultor"]') && !!f.querySelector('a[href="#/faq"]') && !!f.querySelector('a[href="#/privacidade"]') && !!f.querySelector('a[href="#/rastrear"]') && !!f.querySelector('a[href="#/lancamentos"]') && !!f.querySelector('a[href="#/perfumes-autorais"]') && !!f.querySelector('a[href="#/body-splash"]') && !!f.querySelector('a[href="#/suplementacao"]'); })());
    check('rodapé: central amarela, WhatsApp, e-mail e chat da Vivi', (()=>{ const f=w.document.querySelector('footer.siteFooter'); return !!f.querySelector('a.centralBtn2[data-whatsapp-link]') && /chat da Vivi/.test(f.textContent) && f.textContent.includes('(51) 92001-2441') && f.textContent.includes('vivarthoficial@gmail.com'); })());
    check('rodapé: pague com Pix e bandeiras, sem boleto', (()=>{ const t=w.document.querySelector('footer.siteFooter').textContent; return /Pague com/.test(t) && /Pix/.test(t) && /VISA/.test(t) && /Mastercard/.test(t) && /elo/.test(t) && /AMEX/.test(t) && /Hipercard/.test(t) && !/Boleto/i.test(t); })());
    check('rodapé: marca, grupo, razão social e textos legais', (()=>{ const t=w.document.querySelector('footer.siteFooter').textContent; return /VIVARTH/.test(t) && /Todos os direitos reservados/.test(t) && /GOAT ONE GROUP/.test(t) && /MAICON AURELIO DO PRADO/.test(t) && /não se acumulam/.test(t) && /cookies/i.test(t); })());
    check('lançamentos: página lista recentes (letreiro não clicável)', (()=>{ const list=w.latestProducts(10); return list.length>=5 && list.length<=10 && list[0].id==='noir-detox'; })());
    w.location.hash='#/lancamentos'; w.route(); await sleep(50);
    check('página de lançamentos abre com grade de recentes', w.document.getElementById('view-lancamentos').classList.contains('on') && w.document.querySelectorAll('#launchGrid .card').length>=5 && /XPLODE/.test(w.document.getElementById('launchGrid').textContent));
    check('lançamentos: produto novo por data entra no topo', (()=>{ const before=w.latestProducts(10)[0].id; w.eval("PRODUCTS.push({id:'novo-teste',name:'Novo Teste',cat:'Perfumes',price:10,photos:[],created_at:new Date(Date.now()+86400000).toISOString()})"); const top=w.latestProducts(10)[0].id; w.eval("PRODUCTS.splice(PRODUCTS.findIndex(function(p){return p.id==='novo-teste'}),1)"); return before==='noir-detox' && top==='novo-teste'; })());
    check('banner do meio pronto e oculto', !!w.document.getElementById('midBanner') && w.document.getElementById('midBanner').hidden === true);
    check('cupom PRIMEIRACOMPRA anunciado na home', /PRIMEIRACOMPRA/.test(w.document.querySelector('.coupon').textContent));
    w.slide(0); await sleep(10);
    w.applySiteSettings({ banner_title: 'Coleção Nova', banner_subtitle: 'Sub novo', home_heading: 'Novidades', whatsapp_number: '5551988887777', free_shipping_min: 199.9, topbar_text: 'Aviso novo do topo' });
    await sleep(30);
    check('Meu site aplica capa e textos', w.document.getElementById('heroTitle1').textContent === 'Coleção Nova' && w.document.getElementById('homeHeading').textContent === 'Novidades' && w.document.getElementById('topbarText').textContent === 'Aviso novo do topo');
    check('Meu site: título editado aparece sobre a capa', w.document.getElementById('heroOv1').hidden === false);
    check('Meu site aplica WhatsApp e frete grátis', w.eval('WHATSAPP_NUMBER') === '5551988887777' && Math.abs(w.eval('FREIGHT_FREE_MIN') - 199.9) < 0.001);

    // Linha de Suplementação (2026-12-11)
    check('menu e rodapé (Nossas Linhas) têm Suplementação', !!w.document.querySelector('nav a[href="#/suplementacao"]') && !!w.document.querySelector('footer a[href="#/suplementacao"]'));
    check('Suplementação acessível por menu/rodapé/prateleira, sem faixa de linhas', !!w.document.querySelector('#shelfSuplementacao') && !w.document.querySelector('.catShortcuts'));
    w.location.hash = '#/suplementacao'; w.route(); await sleep(50);
    check('#/suplementacao abre a linha', w.document.getElementById('view-suplementacao').classList.contains('on'));
    const supTxt = w.document.getElementById('view-suplementacao').textContent;
    check('suplementação: sem aviso duplicado, sem promessa de saúde', !/Aguardando lançamento/.test(supTxt) && /não são medicamentos/.test(supTxt) && !/emagreça|perca peso|cura/i.test(supTxt));
    const supCards = w.document.querySelectorAll('#supGrid .card');
    check('suplementação lista produtos existentes em breve', supCards.length >= 3 && /Thermo Pro/.test(supTxt) && /Creatine Gummies/.test(supTxt));
    check('suplementação sem botão de compra, Lançamento em breve 1x por card', !w.document.querySelector('#supGrid button.buy') && [...w.document.querySelectorAll('#supGrid .card')].every(c=>(c.textContent.match(/Lançamento em breve/g)||[]).length===1 && !/Em breve/.test(c.textContent.replace(/Lançamento em breve/g,''))));
    check('prateleira Suplementação na home', w.document.querySelectorAll('#shelfSuplementacao .card').length >= 3);
    check('isSuplemento reconhece categoria do CMS', w.eval("isSuplemento({cat:'Suplementação'}) && isSuplemento({cat:'Suplementação / Nutrição'}) && !isSuplemento({cat:'Perfumes'})"));
    const supForm = w.adminProductFormHtml({ id: 'y', name: 'Y' });
    check('painel oferece categoria Suplementação', /Suplementação/.test(supForm));
    check('XPLODE cadastrado em breve na Suplementação', /XPLODE/.test(supTxt) && /300 g/.test(supTxt) && w.eval("!!PRODUCTS.find(function(p){return p.id==='xplode'&&p.price==null&&isSuplemento(p)})"));
    check('XPLODE na prateleira da home sem compra', /XPLODE/.test(w.document.getElementById('shelfSuplementacao').textContent));
    w.openModal('xplode'); await sleep(30);
    const xpTxt = w.document.body.textContent;
    check('modal XPLODE: descrição, aviso e sem comprar', /Exploda seu potencial/.test(xpTxt) && /não são medicamentos/.test(xpTxt) && w.document.getElementById('mPrice').textContent==='Lançamento em breve' && w.document.getElementById('mBuy').style.display==='none');
    check('XPLODE com 2 fotos WebP embutidas e distintas', w.eval("(function(){var p=PRODUCTS.find(function(x){return x.id==='xplode'});return p.photos.length===2&&p.photos[0].indexOf('data:image/webp')===0&&p.photos[1].indexOf('data:image/webp')===0&&p.photos[0]!==p.photos[1]})()"));
    check('galeria XPLODE: setinhas, contador 1/2 e miniaturas', w.document.getElementById('mGalPrev').classList.contains('on') && w.document.getElementById('mGalNext').classList.contains('on') && w.document.getElementById('mGalCount').textContent==='1 / 2' && w.document.querySelectorAll('#mThumbs img').length===2);
    w.modalGallery(1); await sleep(20);
    check('galeria XPLODE: próxima foto é a do pote com sacola (2/2)', w.document.getElementById('mGalCount').textContent==='2 / 2' && w.eval("document.getElementById('mImg').src===PRODUCTS.find(function(x){return x.id==='xplode'}).photos[1]"));
    w.openLightbox(); await sleep(20);
    check('lightbox XPLODE abre na 2ª foto com setinhas', w.document.getElementById('lightbox').classList.contains('on') && w.document.getElementById('lbCount').textContent==='2 / 2' && w.document.getElementById('lbNext').classList.contains('on'));
    w.lightboxGallery(1); await sleep(20);
    check('lightbox XPLODE volta para a 1ª foto', w.document.getElementById('lbCount').textContent==='1 / 2');
    w.closeLightbox();

    // Kits de presente (2026-12-11): sem preço até o dono definir
    const giftShelf = w.document.getElementById('shelfKits');
    const giftTxt = giftShelf.textContent;
    check('kits de presente na prateleira Para presentear', /Kit Presente Deep Freeze \+ Candy Noir/.test(giftTxt) && /Kit Presente Golden Bee \+ Cardamom Wood/.test(giftTxt));
    check('kits de presente sem preço, em breve e sem botão de compra', w.eval("['kit-gold-masculino-50','kit-presente-deep-freeze-candy-noir','kit-presente-golden-bee-cardamom-wood'].every(function(id){var p=PRODUCTS.find(function(x){return x.id===id});return p&&p.cat==='Kits'&&p.price==null&&p.photos[0].indexOf('data:image/webp')===0})") && (giftTxt.match(/Lançamento em breve/g)||[]).length === 3 && !/Em breve/.test(giftTxt.replace(/Lançamento em breve/g,'')));
    w.openModal('kit-presente-deep-freeze-candy-noir'); await sleep(30);
    check('modal kit Deep Freeze + Candy Noir: descrição e sacola', /frescor gelado/.test(w.document.body.textContent) && /sacola de presente Vivarth/.test(w.document.body.textContent));
    w.openModal('kit-presente-golden-bee-cardamom-wood'); await sleep(30);
    check('modal kit Golden Bee + Cardamom Wood: descrição e sacola', /Brilho dourado/.test(w.document.body.textContent) && /especiarias amadeiradas/.test(w.document.body.textContent));
    check('todos os produtos com descrição leve padronizada', w.eval("PRODUCTS.every(function(p){return p.desc&&p.desc.length>=80})"));
    w.openModal('gold00'); await sleep(30);
    check('modal produto comum: caixinha de descrição no padrão', /linha numerada Vivarth Gold/.test(w.document.getElementById('ptab0').textContent) && !w.document.getElementById('ptab0').classList.contains('on'));
    check('auditoria: Gold com Notas, reguinhas e Benefícios, sem Modo de Usar', w.document.getElementById('ptabBtnNotas').style.display!=='none' && /Pirâmide olfativa/.test(w.document.getElementById('ptab1').textContent) && w.document.querySelectorAll('#mFragranceProfile .regua').length===4 && /Alta fixação/.test(w.document.getElementById('ptab4').textContent) && w.document.getElementById('ptabBtnModo').style.display==='none');
    check('auditoria: todo perfume/body splash com pirâmide e reguinhas', w.eval("PRODUCTS.filter(function(p){return ['Viva Art','Body Splash Collection','Vivarth Gold','Perfume de Nicho'].indexOf(p.line)>=0}).every(function(p){return p.autoral&&p.autoral.notas&&p.autoral.reguas})"));
    check('toda fragrância abre com as 4 reguinhas visíveis', w.eval("(function(){var ids=PRODUCTS.filter(function(p){return ['Viva Art','Body Splash Collection','Vivarth Gold','Perfume de Nicho'].indexOf(p.line)>=0}).map(function(p){return p.id});return ids.length===114&&ids.every(function(id){openModal(id);var el=document.getElementById('mFragranceProfile');return el.style.display!=='none'&&el.querySelectorAll('.regua').length===4})})()"));
    w.openModal('sugar-daddy'); await sleep(30);
    check('produto sem fragrância não mostra reguinhas', w.document.getElementById('mFragranceProfile').style.display === 'none' && w.document.querySelectorAll('#mFragranceProfile .regua').length === 0);
    check('auditoria: cuidados/suplementos/kits com Benefícios e modo onde cabe', w.eval("PRODUCTS.filter(function(p){return p.line==='Cuidados Pessoais'||isSuplemento(p)||p.line==='Kits e Presentes'}).every(function(p){return p.details&&p.details.beneficios&&p.details.beneficios.length})") && w.eval("PRODUCTS.filter(function(p){return p.line==='Cuidados Pessoais'||isSuplemento(p)}).every(function(p){return p.details&&p.details.modo&&p.details.modo.length})"));
    // Sugar Daddy — Cuidados Pessoais (2026-12-11)
    check('menu e rodapé da linha Cuidados Pessoais (sem faixa de linhas)', !!w.document.querySelector('nav a[href="#/cuidados-pessoais"]') && !!w.document.querySelector('footer a[href="#/cuidados-pessoais"]') && !w.document.querySelector('.catShortcuts'));
    w.location.hash = '#/cuidados-pessoais'; w.route(); await sleep(50);
    check('#/cuidados-pessoais abre a aba com Sugar Daddy', w.document.getElementById('view-cuidados').classList.contains('on') && /Sugar Daddy/.test(w.document.getElementById('cuidGrid').textContent));
    check('Sugar Daddy sem preço, selos e sem botão de compra', w.eval("!!PRODUCTS.find(function(p){return p.id==='sugar-daddy'&&p.price==null&&p.comingSoon&&isCuidado(p)})") && /Lançamento em breve/.test(w.document.getElementById('cuidGrid').textContent) && /Edição limitada/.test(w.document.getElementById('cuidGrid').textContent));
    check('Sugar Daddy na prateleira Cuidados Pessoais da home', /Sugar Daddy/.test(w.document.getElementById('shelfCuidados').textContent));
    check('Sugar Daddy com 4 fotos WebP embutidas e distintas', w.eval("(function(){var p=PRODUCTS.find(function(x){return x.id==='sugar-daddy'});return p.photos.length===4&&p.photos.every(function(u){return u.indexOf('data:image/webp')===0})&&new Set(p.photos).size===4})()"));
    w.openModal('sugar-daddy'); await sleep(30);
    check('modal Sugar Daddy: selos, sem preço e comprar desligado', !/Lançamento em breve/.test(w.document.getElementById('mBadges').textContent) && w.document.getElementById('mPrice').textContent==='Lançamento em breve' && w.document.getElementById('mPrice').textContent==='Lançamento em breve' && /Edição limitada/.test(w.document.getElementById('mBadges').textContent) && w.document.getElementById('mBuy').style.display==='none' && w.document.getElementById('mGalCount').textContent==='1 / 4' && w.document.querySelectorAll('#mThumbs img').length===4);
    check('modal Sugar Daddy: caixinhas separadas visíveis e fechadas ao abrir', ['ptabBtnBeneficios','ptabBtnAtivos','ptabBtnOlfativa','ptabBtnModo'].every(function(id){return w.document.getElementById(id).style.display!=='none';}) && !w.document.getElementById('ptab0').classList.contains('on') && /Benefícios/.test(w.document.getElementById('ptabBtnBeneficios').textContent) && /Ativos Especiais/.test(w.document.getElementById('ptabBtnAtivos').textContent) && /Experiência Olfativa/.test(w.document.getElementById('ptabBtnOlfativa').textContent) && /Modo de Usar/.test(w.document.getElementById('ptabBtnModo').textContent));
    check('Sugar Daddy descrição profissional sem emoji', /esfoliante corporal cremoso/.test(w.document.getElementById('ptab0').textContent) && /350 g/.test(w.document.getElementById('ptab0').textContent) && !/[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u.test(w.document.getElementById('ptab0').textContent+w.document.getElementById('ptab4').textContent+w.document.getElementById('ptab5').textContent+w.document.getElementById('ptab6').textContent+w.document.getElementById('ptab7').textContent));
    check('Sugar Daddy benefícios e ativos nas caixinhas', /células mortas/.test(w.document.getElementById('ptab4').textContent) && /Niacinamida — 3%/.test(w.document.getElementById('ptab5').textContent) && /Ácido Lático — 2%/.test(w.document.getElementById('ptab5').textContent) && /Pró-vitamina B5/.test(w.document.getElementById('ptab5').textContent));
    check('Sugar Daddy olfativa e modo de usar, sem precauções', /marshmallow açucarado/.test(w.document.getElementById('ptab6').textContent) && /bolo de baunilha/.test(w.document.getElementById('ptab6').textContent) && w.document.querySelectorAll('#ptab7 li').length===5 && /2 a 3 vezes por semana/.test(w.document.getElementById('ptab7').textContent) && !/precau/i.test(w.document.getElementById('modal').textContent));
    check('Sugar Daddy aparece mesmo com catálogo do banco sem ele', w.eval("applyDbCatalog([{id:'kitb',name:'Kit Básico Vivarth',category:'Kits',price:299.99,description:'kit',extra:{}}]) && !!PRODUCTS.find(function(p){return p.id==='sugar-daddy'&&p.photos.length===4&&p.details&&p.badges.length===1})"));
    check('Date Night na aba Cuidados Pessoais sem preço e sem compra', /Date Night/.test(w.document.getElementById('cuidGrid').textContent) && w.eval("!!PRODUCTS.find(function(p){return p.id==='date-night'&&p.price==null&&p.comingSoon&&isCuidado(p)&&p.photos.length===3&&p.photos.every(function(u){return u.indexOf('data:image/webp')===0})})"));
    w.openModal('date-night'); await sleep(30);
    check('modal Date Night: selos, galeria 1/3 e comprar desligado', !/Lançamento em breve/.test(w.document.getElementById('mBadges').textContent) && w.document.getElementById('mPrice').textContent==='Lançamento em breve' && w.document.getElementById('mGalCount').textContent==='1 / 3' && w.document.getElementById('mBuy').style.display==='none');
    check('Date Night caixinhas: Benefícios, Ativos, Como Usar, Composição e Cuidados', ['ptabBtnBeneficios','ptabBtnAtivos','ptabBtnModo','ptabBtnComposicao','ptabBtnCuidados'].every(function(id){return w.document.getElementById(id).style.display!=='none';}) && w.document.getElementById('ptabBtnOlfativa').style.display==='none' && /Como Usar/.test(w.document.getElementById('ptabBtnModo').textContent) && /Ácido Glicólico — 2%/.test(w.document.getElementById('ptab5').textContent) && /Alantoína/.test(w.document.getElementById('ptab5').textContent) && w.document.querySelectorAll('#ptab7 li').length===4 && /30 a 60 segundos/.test(w.document.getElementById('ptab7').textContent) && /cristais de açúcar/.test(w.document.getElementById('ptab8').textContent) && /uso externo/.test(w.document.getElementById('ptab9').textContent) && /12 meses/.test(w.document.getElementById('ptab9').textContent));
    check('Date Night aparece mesmo com catálogo do banco sem ele', w.eval("applyDbCatalog([{id:'kitb',name:'Kit Básico Vivarth',category:'Kits',price:299.99,description:'kit',extra:{}}]) && !!PRODUCTS.find(function(p){return p.id==='date-night'&&p.photos.length===3&&p.details&&p.details.cuidados})"));
    check('Baunilha 28 na aba Cuidados Pessoais sem preço e sem compra', /Baunilha 28/.test(w.document.getElementById('cuidGrid').textContent) && w.eval("!!PRODUCTS.find(function(p){return p.id==='baunilha-28'&&p.price==null&&p.comingSoon&&isCuidado(p)&&p.photos.length===3&&p.photos.every(function(u){return u.indexOf('data:image/webp')===0})})"));
    w.openModal('baunilha-28'); await sleep(30);
    check('modal Baunilha 28: selos, galeria 1/3, caixinhas e sem outra marca', !/Lançamento em breve/.test(w.document.getElementById('mBadges').textContent) && w.document.getElementById('mPrice').textContent==='Lançamento em breve' && w.document.getElementById('mGalCount').textContent==='1 / 3' && w.document.getElementById('mBuy').style.display==='none' && ['ptabBtnBeneficios','ptabBtnAtivos','ptabBtnModo','ptabBtnComposicao'].every(function(id){return w.document.getElementById(id).style.display!=='none';}) && w.document.querySelectorAll('#ptab4 li').length===7 && w.document.querySelectorAll('#ptab7 li').length===5 && /baunilha quente e cremoso/.test(w.document.getElementById('ptab0').textContent) && !/kayali/i.test(w.document.getElementById('modal').textContent));
    check('Baunilha 28 aparece mesmo com catálogo do banco sem ele', w.eval("applyDbCatalog([{id:'kitb',name:'Kit Básico Vivarth',category:'Kits',price:299.99,description:'kit',extra:{}}]) && !!PRODUCTS.find(function(p){return p.id==='baunilha-28'&&p.photos.length===3&&p.details})"));
    check('Bikini Bottom na aba Cuidados Pessoais sem preço e sem compra', /Bikini Bottom/.test(w.document.getElementById('cuidGrid').textContent) && w.eval("!!PRODUCTS.find(function(p){return p.id==='bikini-bottom'&&p.price==null&&p.comingSoon&&isCuidado(p)&&p.photos.length===3&&p.photos.every(function(u){return u.indexOf('data:image/webp')===0})})"));
    w.openModal('bikini-bottom'); await sleep(30);
    check('modal Bikini Bottom: selos, galeria 1/3, caixinhas e linguagem cuidadosa', !/Lançamento em breve/.test(w.document.getElementById('mBadges').textContent) && w.document.getElementById('mPrice').textContent==='Lançamento em breve' && w.document.getElementById('mGalCount').textContent==='1 / 3' && w.document.getElementById('mBuy').style.display==='none' && ['ptabBtnBeneficios','ptabBtnAtivos','ptabBtnModo','ptabBtnComposicao','ptabBtnCuidados'].every(function(id){return w.document.getElementById(id).style.display!=='none';}) && /sem perfume/i.test(w.document.getElementById('ptab0').textContent) && /virilha/.test(w.document.getElementById('ptab0').textContent) && /Ajuda a uniformizar/.test(w.document.getElementById('ptab4').textContent) && /1 colher de chá de água/.test(w.document.getElementById('ptab7').textContent) && /Sem fragrância/.test(w.document.getElementById('ptab8').textContent) && !/clareamento garantido|ENQ/i.test(w.document.getElementById('modal').textContent));
    check('Bikini Bottom aparece mesmo com catálogo do banco sem ele', w.eval("applyDbCatalog([{id:'kitb',name:'Kit Básico Vivarth',category:'Kits',price:299.99,description:'kit',extra:{}}]) && !!PRODUCTS.find(function(p){return p.id==='bikini-bottom'&&p.photos.length===3&&p.details})"));
    check('Bumby em breve sem valor na aba Cuidados Pessoais', /Bumby/.test(w.document.getElementById('cuidGrid').textContent) && w.eval("!!PRODUCTS.find(function(p){return p.id==='bumby'&&p.price==null&&p.comingSoon&&isCuidado(p)})") && !w.document.querySelector('#cuidGrid button.buy'));
    w.openModal('bumby'); await sleep(30);
    check('modal Bumby: galeria 1/4, caixinhas Descrição, Benefícios e Como Usar sem emoji', w.document.getElementById('mGalCount').textContent==='1 / 4' && ['ptabBtnBeneficios','ptabBtnModo'].every(function(id){return w.document.getElementById(id).style.display!=='none';}) && w.document.getElementById('ptabBtnAtivos').style.display==='none' && /efeito térmico/.test(w.document.getElementById('ptab0').textContent) && /Ajuda a firmar/.test(w.document.getElementById('ptab4').textContent) && /uniformizar e iluminar/.test(w.document.getElementById('ptab4').textContent) && w.document.getElementById('mBuy').style.display==='none' && w.document.getElementById('mPrice').textContent==='Lançamento em breve');
    check('Bumby continua em Cuidados com linha antiga do banco', w.eval("applyDbCatalog([{id:'bumby',name:'Bumby',category:'Suplementação / Nutrição',price:null,description:'x',extra:{}}]) && !!PRODUCTS.find(function(p){return p.id==='bumby'&&p.price==null&&p.comingSoon&&isCuidado(p)&&p.details})"));
    check('Bumby com galeria de 4 fotos reais embutidas (sem a foto errada)', w.eval("!!PRODUCTS.find(function(p){return p.id==='bumby'&&p.photos.length===4&&p.photos.every(function(u){return u.indexOf('data:image/webp')===0})})") && !/img\/bumby-/.test(HTML));
    check('Bumby mantem fotos certas mesmo se banco trouxer imagem antiga', w.eval("applyDbCatalog([{id:'bumby',name:'Bumby',category:'Cuidados Pessoais / Capilar',price:59.99,description:'x',image:'img/bumby-1.jpg',extra:{}}]) && !!PRODUCTS.find(function(p){return p.id==='bumby'&&p.price==null&&p.photos.length===4&&p.photos.every(function(u){return u.indexOf('data:image/webp')===0})})"));
    check('Gel de Menta na aba Cuidados Pessoais sem preço e sem compra', /Gel de Menta/.test(w.document.getElementById('cuidGrid').textContent) && w.eval("!!PRODUCTS.find(function(p){return p.id==='gel-de-menta'&&p.price==null&&p.comingSoon&&isCuidado(p)&&p.photos.length===2&&p.photos.every(function(u){return u.indexOf('data:image/webp')===0})})"));
    w.openModal('gel-de-menta'); await sleep(30);
    check('modal Gel de Menta: selos, galeria 1/2, caixinhas e linguagem cuidadosa', !/Lançamento em breve/.test(w.document.getElementById('mBadges').textContent) && w.document.getElementById('mPrice').textContent==='Lançamento em breve' && w.document.getElementById('mGalCount').textContent==='1 / 2' && w.document.getElementById('mBuy').style.display==='none' && ['ptabBtnBeneficios','ptabBtnAtivos','ptabBtnModo','ptabBtnComposicao','ptabBtnCuidados'].every(function(id){return w.document.getElementById(id).style.display!=='none';}) && /tendência à acne/.test(w.document.getElementById('ptab0').textContent) && /Ácido Salicílico — 2%/.test(w.document.getElementById('ptab5').textContent) && /10 a 15 minutos/.test(w.document.getElementById('ptab7').textContent) && !/cura|ENQ/i.test(w.document.getElementById('modal').textContent));
    check('Gel de Menta aparece mesmo com catálogo do banco sem ele', w.eval("applyDbCatalog([{id:'kitb',name:'Kit Básico Vivarth',category:'Kits',price:299.99,description:'kit',extra:{}}]) && !!PRODUCTS.find(function(p){return p.id==='gel-de-menta'&&p.photos.length===2&&p.details})"));
    check('Noir Detox na aba Cuidados Pessoais sem preço e sem compra', /Noir Detox/.test(w.document.getElementById('cuidGrid').textContent) && w.eval("!!PRODUCTS.find(function(p){return p.id==='noir-detox'&&p.price==null&&p.comingSoon&&isCuidado(p)&&p.photos.length===3&&p.photos.every(function(u){return u.indexOf('data:image/webp')===0})})"));
    w.openModal('noir-detox'); await sleep(30);
    check('modal Noir Detox: selos, galeria 1/3, caixinhas e linguagem cuidadosa', !/Lançamento em breve/.test(w.document.getElementById('mBadges').textContent) && w.document.getElementById('mPrice').textContent==='Lançamento em breve' && w.document.getElementById('mGalCount').textContent==='1 / 3' && w.document.getElementById('mBuy').style.display==='none' && ['ptabBtnBeneficios','ptabBtnAtivos','ptabBtnModo','ptabBtnComposicao','ptabBtnCuidados'].every(function(id){return w.document.getElementById(id).style.display!=='none';}) && /carvão ativado/.test(w.document.getElementById('ptab0').textContent) && /Carvão Ativado/.test(w.document.getElementById('ptab5').textContent) && /10 a 15 minutos/.test(w.document.getElementById('ptab7').textContent) && !/cura|ENQ/i.test(w.document.getElementById('modal').textContent));
    check('Noir Detox aparece mesmo com catálogo do banco sem ele', w.eval("applyDbCatalog([{id:'kitb',name:'Kit Básico Vivarth',category:'Kits',price:299.99,description:'kit',extra:{}}]) && !!PRODUCTS.find(function(p){return p.id==='noir-detox'&&p.photos.length===3&&p.details})"));
    check('cupom ticket no celular: lado a lado menor, sem empilhar', /@media\(max-width:700px\)\{[\s\S]*?\.couponTicket\{flex-direction:row\}/.test(HTML) && !/\.couponTicket\{flex-direction:column\}/.test(HTML));
    check('Para Presentear com kit com 50 Gold + 2 kits de presente, kit Gold sem preço', w.document.querySelectorAll('#shelfKits .card').length===3 && /Kit com 50 Vivarth Gold Masculino/.test(w.document.getElementById('shelfKits').textContent) && w.eval("PRODUCTS.find(function(p){return p.id==='kit-gold-masculino-50'}).price")==null);
    check('catálogo do banco sem foto fica oculto', w.eval("applyDbCatalog([{id:'sem-foto-teste',name:'Sem Foto',category:'Perfumes',price:10,description:'x',extra:{}}]) && !PRODUCTS.find(function(p){return p.id==='sem-foto-teste'})"));
    check('kits de presente aparecem mesmo com catálogo do banco sem eles', w.eval("applyDbCatalog([{id:'kitb',name:'Kit Básico Vivarth',category:'Kits',price:299.99,description:'kit',extra:{}}]) && !!PRODUCTS.find(function(p){return p.id==='kit-presente-deep-freeze-candy-noir'}) && !!PRODUCTS.find(function(p){return p.id==='kit-presente-golden-bee-cardamom-wood'})"));
    check('sem faixa Em breve produtos chegando/ver lista', !w.document.querySelector('.soon-list') && !/produto\(s\) chegando|ver lista/.test(w.document.body.textContent) && !/soon-list/.test(HTML));
    check('card sem preço: Lançamento em breve uma vez só, embaixo', [...w.document.querySelectorAll('#cuidGrid .card')].every(c=>(c.textContent.match(/Lançamento em breve/g)||[]).length===1 && c.querySelector('.soon') && c.querySelector('.soon').textContent==='Lançamento em breve' && c.querySelector('.price').textContent===''));
    check('Cuidados: Edição limitada menor no topo do card', [...w.document.querySelectorAll('#cuidGrid .card')].filter(c=>!/Bumby/.test(c.textContent)).every(c=>{const b=c.querySelector('.ph .prodBadge');return b&&b.textContent==='Edição limitada';}) && /\.prodBadge\{[^}]*font-size:9\.5px/.test(HTML));
    check('grade principal mostra produtos sem preço como card (sem faixa)', w.eval("(function(){location.hash='#/?cat='+encodeURIComponent('Cuidados Pessoais / Capilar');route();return document.querySelectorAll('#grid .card').length>=7&&!/ver lista/.test(document.getElementById('grid').textContent)})()"));
    check('XPLODE mantém 2 fotos com catálogo do banco (sem foto no banco)', w.eval("applyDbCatalog([{id:'xplode',name:'Vivarth XPLODE',category:'Suplementação / Nutrição',price:null,description:'x',image:null,extra:{line:'Suplementação'}}]) && PRODUCTS.find(function(p){return p.id==='xplode'}).photos.length===2"));
    check('XPLODE mantém 2ª foto mesmo com foto principal do banco', w.eval("(function(){var antes=PRODUCTS.find(function(p){return p.id==='xplode'}).photos[1]; return applyDbCatalog([{id:'xplode',name:'Vivarth XPLODE',category:'Suplementação / Nutrição',price:null,description:'x',image:'https://exemplo.com/xplode.jpg',extra:{line:'Suplementação'}}]) && PRODUCTS.find(function(p){return p.id==='xplode'}).photos.length===2 && PRODUCTS.find(function(p){return p.id==='xplode'}).photos[1]===antes})()"));
    check('vídeo Black Saffron entre Body Splash Collection e Suplementação', (function(){var secs=[...w.document.querySelectorAll('#view-loja main > section')];var iBs=secs.findIndex(x=>/Body Splash Collection/.test(x.textContent));var iVid=secs.findIndex(x=>x.classList.contains('homeVideo'));var iSup=secs.findIndex(x=>/^Suplementação/.test(x.querySelector('h2')?x.querySelector('h2').textContent:''));return iBs>=0&&iVid===iBs+1&&iSup===iVid+1;})());
    check('vídeo Black Saffron em loop mudo, sem controles/texto e não clicável', (function(){var v=w.document.querySelector('.homeVideo video');return !!v&&v.getAttribute('src')==='video/black-saffron.mp4'&&v.hasAttribute('autoplay')&&v.hasAttribute('muted')&&v.hasAttribute('loop')&&v.hasAttribute('playsinline')&&!v.hasAttribute('controls')&&w.document.querySelector('.homeVideo').textContent.trim()===''&&/\.homeVideo video\{[^}]*pointer-events:none/.test(HTML);})());
    check('cupom PRIMEIRACOMPRA numa linha só no celular', /\.coupon \.code\{font-size:clamp\(9px,2\.7vw,11px\);letter-spacing:\.5px;padding:6px 3px;white-space:nowrap;word-break:normal\}/.test(HTML) && !/\.coupon \.code\{[^}]*word-break:break-all/.test(HTML));
    check('setas da capa dentro da tela no celular', /@media\(max-width:700px\)\{\.hero\{overflow:hidden\}\.heroArrow\{width:38px;height:38px;box-sizing:border-box\}\.heroArrow\.prev\{left:12px\}\.heroArrow\.next\{right:12px\}/.test(HTML));
    check('coração inteiro dentro do card no celular', /\.fav\{top:10px;right:10px;width:40px;height:40px;padding:0;box-sizing:border-box;display:flex;align-items:center;justify-content:center/.test(HTML));
    check('Montserrat no site inteiro com fallback', /family=Montserrat:wght@300;400;600;700;800/.test(HTML) && /font-family:'Montserrat',Arial,Helvetica,sans-serif/.test(HTML) && /\.card h3\{font-weight:700/.test(HTML) && /\.card \.price,\.price\{font-weight:800\}/.test(HTML));
    check('parcelamento menor regular com números em negrito', w.eval("instHtml(59.99).indexOf('<b>2x</b>')>=0&&instHtml(59.99).indexOf('<b>R$ 20,00</b>')>=0"));
    check('Thermo mantém 1 foto mesmo com banco trazendo a 2ª', w.eval("applyDbCatalog([{id:'thermo',name:'Thermo Pro+',category:'Suplementação / Nutrição',price:null,description:'x',image:'img/thermo-pro-1.jpg',extra:{photos:['img/thermo-pro-2.jpg']}}]) && PRODUCTS.find(function(p){return p.id==='thermo'}).photos.length===1"));
    check('Thermo Pro+ só com a foto dele (2ª do Bumby removida)', w.eval("!!PRODUCTS.find(function(p){return p.id==='thermo'&&p.photos.length===1&&p.photos[0]==='img/thermo-pro-1.jpg'})") );
    check('Thermo Pro+ ajuda a perder peso/acelera metabolismo sem promessa', w.eval("/ajudar a perder peso e acelerar o metabolismo/.test(PRODUCTS.find(function(p){return p.id==='thermo'}).desc)&&/não são medicamentos/.test(PRODUCTS.find(function(p){return p.id==='thermo'}).desc)") && /Ajuda a perder peso e acelera o metabolismo/.test(HTML));
    check('modal sem bloco Você também pode gostar', !/Você também pode gostar/.test(HTML) && !w.document.getElementById('mSimilar'));
    check('fotos protegidas: sem menu de contexto/arrastar, clique normal mantido', /contextmenu/.test(HTML) && /dragstart/.test(HTML) && /-webkit-touch-callout:none/.test(HTML) && w.eval("(function(){var i=document.querySelector('img');var ev=new MouseEvent('contextmenu',{bubbles:true,cancelable:true});i.dispatchEvent(ev);return ev.defaultPrevented})()"));
    check('sacola mostra Entrar e Criar cadastro antes do formulário', (function(){var b=w.document.getElementById('ckAuthBox');var nome=w.document.getElementById('ckNome');return !!b&&/Entrar com e-mail e senha/.test(b.textContent)&&/Criar cadastro/.test(b.textContent)&&(b.compareDocumentPosition(nome)&4)!==0;})());
    check('botões da sacola abrem login e cadastro', w.eval("(function(){showAuthModal('login');var a=document.getElementById('authModal').style.display==='flex'&&document.getElementById('authLoginForm').style.display!=='none';showAuthModal('register');var b=document.getElementById('authRegisterForm').style.display!=='none';closeAuthModal();return a&&b})()"));
    check('etapas kit/senha/pagamento limpas, sem marketing embaixo', (function(){ w.showLeadStep2(); var vc=w.document.getElementById('view-consultor'); var limpo=vc.classList.contains('lead-clean') && /#view-consultor\.lead-clean main>section:not\(\.lp-hero-form\)\{display:none\}/.test(HTML) && /#view-consultor\.lead-clean \.lp-hero\{display:none\}/.test(HTML); w.setLeadStep(4); var pag=w.document.getElementById('leadForm').style.display==='none' && vc.classList.contains('lead-clean'); w.showLeadStep1(); var volta=!vc.classList.contains('lead-clean') && w.document.getElementById('leadForm').style.display!=='none'; return limpo&&pag&&volta; })());
    check('miniaturas da galeria com alt do produto', /mThumbs[\s\S]{0,200}alt=/.test(HTML));
    check('kits sem selo mais escolhido/mais vendido', !/Mais escolhido|mais escolhido|kit-tag/.test(HTML));
    check('kits um em cima do outro no celular, foto reservada e sem patrocinador no card', (function(){ w.renderKits(); var g=w.document.getElementById('kitGrid'); return g.querySelectorAll('.kit-card').length===3 && g.querySelectorAll('.kit-photo').length===3 && !/patrocinador/i.test(g.textContent) && !w.document.getElementById('kitNext') && !w.document.getElementById('kitDots') && /\.kit-grid\{display:flex;flex-direction:column/.test(HTML) && /\.kit-card\{width:100%/.test(HTML) && !/kit-arrow|kitGo/.test(HTML) && /@media\(min-width:900px\)\{\.kit-grid\{display:grid;grid-template-columns:repeat\(3,1fr\)/.test(HTML); })());
    // SIGILO (2026-12-13): só vitrine na home, sem aba/produto/venda
    check('SIGILO sem aba, sem produto e sem link', !w.document.querySelector('a[href="#/sigilo"]') && !w.document.getElementById('view-sigilo') && w.eval("!PRODUCTS.some(function(p){return /sigilo/i.test(p.id+' '+p.name)})"));
    check('vitrine SIGILO na home antes de Para presentear: faixinha + 4 imagens andando contínuo sem clique', (function(){var secs=[...w.document.querySelectorAll('#view-loja main > section')];var iSig=secs.findIndex(x=>x.classList.contains('sigiloHome'));var iPres=secs.findIndex(x=>x.classList.contains('presentear'));var box=w.document.getElementById('sigiloShowcase');return iSig>=0&&iPres===iSig+1&&[...box.querySelectorAll('img')].filter(i=>/^SIGILO/.test(i.alt)).length===4&&[...box.querySelectorAll('img')].every(i=>i.src.indexOf('data:image/webp')===0)&&!box.querySelector('a,button')&&/benefitsTrack/.test(secs[iSig].innerHTML)&&/Só você conhece o segredo — Sigilo, a nova coleção da Vivarth\./.test(secs[iSig].textContent)&&/sigiloShowcaseInit/.test(HTML)&&/requestAnimationFrame\(tick\)/.test(HTML)&&/cloneNode/.test(HTML)&&!/\.sigiloShowcase\{[^}]*scroll-snap/.test(HTML);})());
    w.close();
  }

  console.log('\n' + pass + ' passaram, ' + fail + ' falharam.');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('ERRO NO TESTE:', e); process.exit(1); });
