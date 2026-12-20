/* Vivarth — Pix manual (Banco do Brasil), confirmação pelo administrador.
   Chave Pix real (aleatória, Banco do Brasil) configurada em 19/12/2026:
   o código copia e cola/QR gerados são pagáveis de verdade. Sem backend: pedidos e status
   ficam no localStorage deste aparelho (protótipo). */
window.VIVARTH_PIX_MANUAL = {
  chave: '31aaeed5-1303-4d94-8d52-a0afb752fdce',
  nome: '41.993.477_MAICON_AURELIO',
  cidade: 'JOINVILLE'
};
(function(){
  var KEY='vivarth_pix_manual_orders';
  function ls(k,d){ try{ return JSON.parse(localStorage.getItem(k)||JSON.stringify(d)); }catch(e){ return d; } }
  function lsSet(k,v){ localStorage.setItem(k,JSON.stringify(v)); }
  function esc(s){ return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];}); }
  function br(v){ return Number(v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}); }
  function emv(id,val){ val=String(val); return id+(val.length<10?'0':'')+val.length+val; }
  function crc16(str){ var crc=0xFFFF; for(var i=0;i<str.length;i++){ crc^=str.charCodeAt(i)<<8; for(var j=0;j<8;j++){ crc=(crc&0x8000)?((crc<<1)^0x1021):(crc<<1); crc&=0xFFFF; } } return crc.toString(16).toUpperCase().padStart(4,'0'); }
  function payload(total,txid){
    var cfg=window.VIVARTH_PIX_MANUAL;
    var gui=emv('00','br.gov.bcb.pix')+emv('01',cfg.chave);
    var p=emv('00','01')+emv('26',gui)+emv('52','0000')+emv('53','986')
      +emv('54',Number(total||0).toFixed(2))+emv('58','BR')
      +emv('59',cfg.nome.slice(0,25))+emv('60',cfg.cidade.slice(0,15))
      +emv('62',emv('05',String(txid||'***').replace(/[^A-Za-z0-9]/g,'').slice(0,25)||'***'))+'6304';
    return p+crc16(p);
  }
  function saveOrder(o){
    var list=ls(KEY,[]); var i=list.findIndex(function(x){return x.id===o.id;});
    if(i>=0) list[i]=Object.assign(list[i],o); else list.push(o);
    lsSet(KEY,list); return o;
  }
  function setStatus(id,status){
    var list=ls(KEY,[]); var o=list.find(function(x){return x.id===id;});
    if(o){ o.status=status; o.updated_at=new Date().toISOString(); lsSet(KEY,list); }
    return o;
  }
  function drawQr(box,code){
    if(!box) return;
    try{
      if(!window.QRCode) throw new Error('qr');
      box.innerHTML='';
      new QRCode(box,{text:code,width:232,height:232,correctLevel:QRCode.CorrectLevel.M});
      var img=box.querySelector('img,canvas,table,svg');
      if(img){ img.style.maxWidth='100%'; img.style.height='auto'; }
    }catch(e){
      var wrap=document.getElementById('pixManualQrWrap');
      if(wrap) wrap.style.display='none';
    }
  }
  /* opts: {id,label,total,nome,email,whatsapp,itemsText,onWaiting} */
  window.vivarthPixManualShow=function(opts){
    var cfg=window.VIVARTH_PIX_MANUAL;
    var placeholder=cfg.chave==='CHAVE-PIX-A-CONFIGURAR';
    var code=payload(opts.total,opts.id);
    saveOrder({id:opts.id,label:opts.label||opts.id,total:Number(opts.total||0),
      nome:opts.nome||'',email:opts.email||'',whatsapp:opts.whatsapp||'',
      items:opts.itemsText||'',status:'pendente',created_at:new Date().toISOString()});
    var old=document.getElementById('pixManualModal'); if(old) old.remove();
    document.body.style.overflow='hidden';
    var m=document.createElement('div'); m.id='pixManualModal';
    m.setAttribute('role','dialog'); m.setAttribute('aria-modal','true'); m.setAttribute('aria-label','Pagamento via Pix');
    m.style.cssText='position:fixed;inset:0;background:rgba(12,10,6,.78);backdrop-filter:blur(3px);z-index:9999;display:flex;align-items:flex-start;justify-content:center;padding:14px;overflow-y:auto;-webkit-overflow-scrolling:touch';
    m.innerHTML='<div style="background:#fff;border-radius:22px;max-width:440px;width:100%;margin:auto;padding:28px 24px 24px;text-align:center;box-shadow:0 24px 60px rgba(0,0,0,.4);box-sizing:border-box">'
      +'<p style="margin:0;font-size:13px;letter-spacing:4px;color:#8a6d00;font-weight:800">VIVARTH</p>'
      +'<h3 style="margin:8px 0 4px;font-size:26px;line-height:1.2;color:#141414">Pagamento via Pix</h3>'
      +'<p style="font-size:15px;color:#555;margin:0 0 2px">'+esc(opts.label||'')+'</p>'
      +'<p style="font-size:30px;margin:0 0 6px;color:#141414"><b>'+br(opts.total)+'</b></p>'
      +'<p style="margin:0 0 16px"><span style="background:#fff3cd;color:#7a5b00;font-size:13px;font-weight:800;padding:4px 14px;border-radius:999px">Aguardando pagamento</span></p>'
      +'<p style="font-size:13px;color:#777;margin:0 0 16px">Recebedor: '+esc(cfg.nome)+'</p>'
      +(placeholder?'<p style="background:#fff8e6;border:1px solid #e6c65c;border-radius:12px;padding:10px;font-size:14px;margin:0 0 14px">Pagamento em configuração. Não pague este código ainda.</p>':'')
      +'<div style="text-align:left;background:#faf7ef;border:1px solid #ece2c8;border-radius:16px;padding:16px;margin:0 0 14px">'
      +'<p style="margin:0 0 10px;font-size:15px;color:#333"><b>1.</b> Copie o código de pagamento</p>'
      +'<button type="button" id="pixManualCopy" style="width:100%;padding:17px;font-size:17px;font-weight:800;border:none;border-radius:13px;background:#141414;color:#f5c400;cursor:pointer;box-shadow:0 8px 20px rgba(0,0,0,.18)">Copiar código Pix</button>'
      +'<p id="pixManualCopyOk" aria-live="polite" style="font-size:14px;color:#137333;font-weight:700;min-height:19px;margin:9px 0 0;text-align:center"></p>'
      +'<p style="margin:2px 0 0;font-size:14px;color:#555"><b>2.</b> Cole no aplicativo do seu banco e confirme o pagamento</p>'
      +'</div>'
      +'<div id="pixManualQrWrap" style="margin:0 0 16px">'
      +'<p style="font-size:14px;color:#666;margin:0 0 10px">Ou escaneie o QR Code</p>'
      +'<div id="pixManualQr" style="display:flex;justify-content:center;align-items:center;width:248px;height:248px;max-width:100%;margin:0 auto;padding:8px;border:1px solid #eee;border-radius:16px;background:#fff;box-sizing:border-box"></div>'
      +'</div>'
      +'<p style="margin:0 0 10px;font-size:14px;color:#555"><b>3.</b> Depois de pagar, confirme aqui</p>'
      +'<p style="margin:0 0 8px"><button type="button" id="pixManualPaid" style="width:100%;padding:17px;font-size:17px;font-weight:800;background:#137333;color:#fff;border:none;border-radius:13px;cursor:pointer;box-shadow:0 8px 20px rgba(19,115,51,.25)">Realizei o pagamento</button></p>'
      +'<p style="margin:0"><button type="button" id="pixManualClose" style="background:none;border:none;color:#666;font-size:15px;padding:10px;cursor:pointer;text-decoration:underline">Pagar depois</button></p></div>';
    document.body.appendChild(m);
    drawQr(document.getElementById('pixManualQr'),code);
    document.getElementById('pixManualCopy').addEventListener('click',function(){
      var done=function(){ document.getElementById('pixManualCopyOk').textContent='Código copiado. Cole no aplicativo do seu banco.'; };
      if(navigator.clipboard&&navigator.clipboard.writeText) navigator.clipboard.writeText(code).then(done,done);
      else { var ta=document.createElement('textarea'); ta.value=code; document.body.appendChild(ta); ta.select(); try{document.execCommand('copy');}catch(e){} ta.remove(); done(); }
    });
    document.getElementById('pixManualClose').addEventListener('click',function(){ m.remove(); document.body.style.overflow=''; });
    document.getElementById('pixManualPaid').addEventListener('click',function(){
      setStatus(opts.id,'aguardando_confirmacao');
      try{ if(window.sb&&sb.rpc){ sb.rpc('customer_claim_pix_paid',{p_order_no:opts.id}).catch(function(){}); sb.rpc('customer_claim_kit_pix_paid').catch(function(){}); } }catch(e){}
      m.innerHTML='<div style="background:#fff;border-radius:22px;max-width:440px;width:100%;margin:auto;padding:30px 24px;box-sizing:border-box;text-align:center;box-shadow:0 18px 50px rgba(0,0,0,.35)">'
        +'<p style="margin:0;font-size:14px;letter-spacing:3px;color:#8a6d00;font-weight:800">VIVARTH</p>'
        +'<div style="font-size:52px;margin:14px 0 4px">⏳</div>'
        +'<h3 style="margin:0 0 8px;font-size:24px">Aguardando confirmação</h3>'
        +'<p style="font-size:16px;margin:0 0 6px">'+esc(opts.label||'')+' · <b>'+br(opts.total)+'</b></p>'
        +'<p style="font-size:15px;color:#444;margin:0 0 18px">Recebemos seu aviso de pagamento. Assim que o pagamento for confirmado, seu pedido é aprovado e você recebe a confirmação por WhatsApp e e-mail.</p>'
        +'<p style="margin:0 0 8px"><button class="btn gold" id="pixManualMyOrders" style="width:100%;padding:16px;font-size:17px;font-weight:800">Ver Minhas compras</button></p>'
        +'<p style="margin:0"><button class="btn" id="pixManualDone" style="width:100%;padding:14px;font-size:16px">Entendi</button></p></div>';
      document.getElementById('pixManualDone').addEventListener('click',function(){ m.remove(); document.body.style.overflow=''; if(opts.onWaiting) opts.onWaiting(); });
      document.getElementById('pixManualMyOrders').addEventListener('click',function(){ m.remove(); document.body.style.overflow=''; if(opts.onWaiting) opts.onWaiting(); if(typeof toggleCart==='function') toggleCart(false); location.hash='#/minhas-compras'; });
    });
  };
  window.vivarthPixManualPayload=payload;
  /* Minhas compras: lista os pedidos Pix deste aparelho. Se houver
     e-mail da conta, mostra só os pedidos daquele e-mail. */
  window.vivarthMinhasComprasRender=function(email){ try{ if(window.sb&&sb.rpc){ sb.rpc('my_orders').then(function(r){ if(r&&r.data&&r.data.length){ var list=ls(KEY,[]); r.data.forEach(function(o){ var i=list.findIndex(function(x){return x.id===o.order_no;}); var st=o.status==='pago'?'aprovado':o.status==='aguardando confirmação'?'aguardando_confirmacao':'pendente'; var rec={id:o.order_no,label:'Pedido '+o.order_no,total:o.total,items:'',status:st,created_at:o.created_at,email:email||''}; if(i>=0) list[i]=Object.assign(list[i],rec); else list.push(rec); }); lsSet(KEY,list); window.__vivarthMcAgain&&window.__vivarthMcAgain(); } }).catch(function(){}); } }catch(e){}
    var box=document.getElementById('minhasComprasList'); if(!box) return;
    var list=ls(KEY,[]).slice().reverse();
    if(email){ var f=list.filter(function(o){ return String(o.email||'').toLowerCase()===String(email).toLowerCase(); }); if(f.length) list=f; }
    if(!list.length){ box.innerHTML='<p class="note">Você ainda não tem compras aqui. Quando fizer um pedido e pagar com Pix, ele aparece nesta lista com o status.</p>'; return; }
    var label=function(s){ return s==='aprovado'?'Pagamento aprovado':s==='aguardando_confirmacao'?'Aguardando confirmação':'Aguardando pagamento'; };
    var color=function(s){ return s==='aprovado'?'background:#137333;color:#fff':s==='aguardando_confirmacao'?'background:#003da5;color:#fff':'background:#fff3cd;color:#7a5b00'; };
    box.innerHTML=list.map(function(o){
      return '<div style="border:1px solid #e5e0d0;border-radius:14px;padding:16px;margin:0 0 12px;background:#fff">'
        +'<p style="margin:0 0 4px;display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><b>'+esc(o.label||o.id)+'</b>'
        +'<span style="font-size:13px;font-weight:800;padding:3px 12px;border-radius:999px;'+color(o.status)+'">'+label(o.status)+'</span></p>'
        +(o.items?'<p style="margin:0 0 4px">'+esc(o.items)+'</p>':'')
        +'<p style="margin:0">Total: <b>'+br(o.total)+'</b> · Pix</p>'
        +(o.created_at?'<p style="margin:4px 0 0;font-size:14px;color:#666">'+new Date(o.created_at).toLocaleString('pt-BR')+'</p>':'')
        +(o.status==='aguardando_confirmacao'?'<p style="margin:8px 0 0;font-size:14px;color:#444">Assim que o pagamento for confirmado, o status muda para <b>Pagamento aprovado</b> e você recebe a confirmação por WhatsApp e e-mail.</p>':'')
        +'</div>';
    }).join('');
  };
})();
