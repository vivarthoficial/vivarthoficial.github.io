/* Vivarth — Pix manual (Banco do Brasil), confirmação pelo administrador.
   CONFIGURAÇÃO: preencher chave/nome/cidade reais quando Maicon passar.
   Enquanto a chave for o placeholder, a tela avisa que está em ativação
   e o código gerado NÃO deve ser pago. Sem backend: pedidos e status
   ficam no localStorage deste aparelho (protótipo). */
window.VIVARTH_PIX_MANUAL = {
  chave: 'CHAVE-PIX-A-CONFIGURAR',
  nome: 'VIVARTH',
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
  function loadQrLib(cb){
    if(window.QRCode) return cb();
    var s=document.createElement('script');
    s.src='https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js';
    s.onload=cb; s.onerror=cb; document.head.appendChild(s);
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
    var m=document.createElement('div'); m.id='pixManualModal';
    m.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.72);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px;overflow-y:auto';
    m.innerHTML='<div style="background:#fff;border-radius:18px;max-width:460px;width:100%;padding:26px;text-align:center;box-shadow:0 18px 50px rgba(0,0,0,.35)">'
      +'<p style="margin:0;font-size:14px;letter-spacing:3px;color:#8a6d00;font-weight:800">VIVARTH</p>'
      +'<h3 style="margin:6px 0 2px;font-size:24px">Pagamento via Pix</h3>'
      +'<p style="margin:0 0 12px"><span style="display:inline-block;background:#ffd600;color:#003da5;font-weight:800;font-size:14px;padding:4px 12px;border-radius:999px">Pix</span></p>'
      +'<p style="font-size:15px;margin:0 0 2px">'+esc(opts.label||'')+'</p>'
      +'<p style="font-size:26px;margin:0 0 14px">Total: <b>'+br(opts.total)+'</b></p>'
      +(placeholder?'<p style="background:#fff3cd;border:1px solid #e6c65c;border-radius:10px;padding:10px;font-size:14px;margin:0 0 14px"><b>Pix em ativação:</b> esta é a tela de teste. Não pague este código ainda.</p>':'')
      +'<div id="pixManualQr" style="display:flex;justify-content:center;margin:0 auto 12px;min-height:220px;align-items:center"></div>'
      +'<p style="font-size:14px;margin:0 0 6px">Escaneie o QR Code com o aplicativo do seu banco, ou copie o código abaixo:</p>'
      +'<p id="pixManualCode" style="font-size:13px;word-break:break-all;background:#f5f5f5;padding:12px;border-radius:10px;text-align:left;margin:0 0 12px">'+esc(code)+'</p>'
      +'<p style="margin:0 0 8px"><button class="btn gold" id="pixManualCopy" style="width:100%;padding:14px;font-size:16px">Copiar código Pix</button></p>'
      +'<p id="pixManualCopyOk" style="font-size:14px;color:#137333;min-height:18px;margin:0 0 8px"></p>'
      +'<p style="margin:0 0 8px"><button class="btn" id="pixManualPaid" style="width:100%;padding:14px;font-size:16px;background:#137333;color:#fff;border:none;border-radius:10px;cursor:pointer">Já realizei meu pagamento</button></p>'
      +'<p style="margin:0"><button class="btn" id="pixManualClose">Fechar</button></p></div>';
    document.body.appendChild(m);
    loadQrLib(function(){
      var box=document.getElementById('pixManualQr'); if(!box) return;
      if(window.QRCode){ box.innerHTML=''; new QRCode(box,{text:code,width:240,height:240,correctLevel:QRCode.CorrectLevel.M}); }
      else box.innerHTML='<p style="font-size:14px;color:#666">QR Code indisponível — use o código copia e cola abaixo.</p>';
    });
    document.getElementById('pixManualCopy').addEventListener('click',function(){
      var done=function(){ document.getElementById('pixManualCopyOk').textContent='Código copiado. Cole no aplicativo do seu banco.'; };
      if(navigator.clipboard&&navigator.clipboard.writeText) navigator.clipboard.writeText(code).then(done,done);
      else { var ta=document.createElement('textarea'); ta.value=code; document.body.appendChild(ta); ta.select(); try{document.execCommand('copy');}catch(e){} ta.remove(); done(); }
    });
    document.getElementById('pixManualClose').addEventListener('click',function(){ m.remove(); });
    document.getElementById('pixManualPaid').addEventListener('click',function(){
      setStatus(opts.id,'aguardando_confirmacao');
      m.innerHTML='<div style="background:#fff;border-radius:18px;max-width:460px;width:100%;padding:30px;text-align:center;box-shadow:0 18px 50px rgba(0,0,0,.35)">'
        +'<p style="margin:0;font-size:14px;letter-spacing:3px;color:#8a6d00;font-weight:800">VIVARTH</p>'
        +'<div style="font-size:52px;margin:14px 0 4px">⏳</div>'
        +'<h3 style="margin:0 0 8px;font-size:24px">Aguardando confirmação</h3>'
        +'<p style="font-size:16px;margin:0 0 6px">'+esc(opts.label||'')+' · <b>'+br(opts.total)+'</b></p>'
        +'<p style="font-size:15px;color:#444;margin:0 0 18px">Recebemos seu aviso de pagamento. Assim que o Pix for confirmado na nossa conta, seu pedido é aprovado e você recebe a confirmação por WhatsApp e e-mail.</p>'
        +'<p style="margin:0"><button class="btn gold" id="pixManualDone" style="width:100%;padding:14px;font-size:16px">Entendi</button></p></div>';
      document.getElementById('pixManualDone').addEventListener('click',function(){ m.remove(); if(opts.onWaiting) opts.onWaiting(); });
    });
  };
  window.vivarthPixManualPayload=payload;
})();
