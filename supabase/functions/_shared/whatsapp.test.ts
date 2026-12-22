import { assert, assertEquals } from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { extractLinkCode,isCancel,isConfirm,isUndo,normalizePhone,parseMetaWebhook,routeIntent,verifyMetaSignature,VISITOR_DAILY_LIMIT } from "./whatsapp.ts";
Deno.test("roteador separa dúvida, lançamento e humano",()=>{
  assertEquals(routeIntent("gastei 200 de pedágio",true),"bino");
  assertEquals(routeIntent("como lanço 200 de pedágio?",true),"ambiguous");
  assertEquals(routeIntent("preciso atendimento",true),"human");
  assertEquals(routeIntent("gastei 200 de pedágio",false),"support");
});
Deno.test("telefone e código",()=>{
  assertEquals(normalizePhone("(51) 98039-1396"),"5551980391396");
  assertEquals(extractLinkCode("VINCULAR 123456"),"123456");
  assert(isConfirm("Sim!")); assert(isCancel("cancelar.")); assert(isUndo("desfazer"));
});
Deno.test("payload Meta texto e botão",()=>{
  const msgs=parseMetaWebhook({entry:[{changes:[{value:{messages:[
    {id:"1",from:"5551980391396",type:"text",text:{body:"oi"}},
    {id:"2",from:"5551980391396",type:"interactive",interactive:{button_reply:{id:"confirmar",title:"Confirmar"}}},
    {id:"3",from:"5551980391396",type:"text",text:{body:"constructor"}},
    {id:"4",from:"5551980391396",type:"text",text:{body:"LANÇAR NO BINO"}},
  ]}}]}]});
  assertEquals(msgs.map(m=>m.text),["oi","CONFIRMAR","constructor","BINO"]);
});
Deno.test("assinatura HMAC",async()=>{
  const raw='{"x":1}', secret="segredo-teste";
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const sig=[...new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(raw)))]
    .map(b=>b.toString(16).padStart(2,"0")).join("");
  assert(await verifyMetaSignature(raw,`sha256=${sig}`,secret));
  assertEquals(await verifyMetaSignature(raw,"sha256="+"0".repeat(64),secret),false);
});
import { buildButtonsPayload } from "./whatsapp.ts";
Deno.test("botões viram comando e mídia traz id/mime",()=>{
  const msgs=parseMetaWebhook({entry:[{changes:[{value:{messages:[
    {id:"3",from:"5551980391396",type:"interactive",interactive:{button_reply:{id:"confirmar",title:"Confirmar"}}},
    {id:"4",from:"5551980391396",type:"audio",audio:{id:"media1",mime_type:"audio/ogg; codecs=opus"}},
    {id:"5",from:"5551980391396",type:"image",image:{id:"media2",mime_type:"image/jpeg",caption:"notinha"}},
  ]}}]}]});
  assertEquals(msgs[0].text,"CONFIRMAR");
  assertEquals([msgs[1].mediaId,msgs[1].mediaMimeType],["media1","audio/ogg; codecs=opus"]);
  assertEquals([msgs[2].text,msgs[2].mediaId],["notinha","media2"]);
  const payload=buildButtonsPayload("5551980391396","Confere?",[
    {id:"confirmar",title:"Confirmar"},{id:"cancelar",title:"Cancelar"}]);
  assertEquals(payload.interactive.action.buttons.length,2);
  assertEquals(payload.interactive.action.buttons[0].reply.id,"confirmar");
});
import { mediaGate, validateMediaMeta } from "./whatsapp.ts";
Deno.test("mídia: tipo, tamanho string e portão por vínculo",()=>{
  assertEquals(validateMediaMeta("audio","audio/ogg; codecs=opus","1234"),"audio/ogg");
  assertEquals(validateMediaMeta("audio","audio/ogg","9999999"),null);
  assertEquals(validateMediaMeta("image","image/gif",10),null);
  assertEquals(validateMediaMeta("image","image/jpeg",null),null);
  assertEquals(validateMediaMeta("image","image/jpeg",""),null);
  assertEquals(mediaGate(false,false,""),"support");
  assertEquals(mediaGate(true,false,""),"download");
  assertEquals(mediaGate(true,true,""),"human");
  assertEquals(mediaGate(false,false,"preciso atendimento"),"human");
});
import { applyProposalCorrection, isGreetingOnly, parseWhatsAppProposal, proposalSummary, supportReply } from "./whatsapp.ts";
Deno.test("visitante: saudação abre menu e pergunta clara responde direto",()=>{
  assert(isGreetingOnly("Bom dia"));
  assert(supportReply("oi").includes("O que você precisa agora?"));
  assert(supportReply("como entro na fila?").includes("acesso antecipado"));
  assert(!supportReply("quanto custa?").includes("O que você precisa agora?"));
});
Deno.test("motorista: campos opcionais não bloqueiam e correção natural altera campo",()=>{
  const fuel=parseWhatsAppProposal("abasteci 300 de diesel","trip","2026-12-22");
  assert(fuel); assertEquals(fuel.kind,"abastecimento"); assertEquals(fuel.value,300);
  const corrected=applyProposalCorrection(fuel,"foi tanque cheio, 80 litros, km 412380","2026-12-22");
  assert(corrected); assertEquals(corrected.liters,80); assertEquals(corrected.fullTank,true); assertEquals(corrected.kmCurrent,412380);
  assert(proposalSummary(corrected).startsWith("Montei assim:"));
  const freight=parseWhatsAppProposal("frete de 5400","trip","2026-12-22");
  assert(freight); assertEquals(freight.kind,"frete");
});
Deno.test("copy pública sem lista negra",()=>{
  const texts=[supportReply("oi"),supportReply("quanto custa?"),supportReply("como entro na fila?"),
    proposalSummary(parseWhatsAppProposal("gastei 47,60 de pedágio","trip","2026-12-22")!)];
  for(const text of texts) assert(!/\b(tu|teu|tua|contigo)\b|notinha|antes de gravar|Modo Bino|Modo dúvida|pra ti/i.test(text),text);
});
Deno.test("revisores: dinheiro não confunde litros, painel nem negação",()=>{
  const p=parseWhatsAppProposal("abasteci 80 litros por R$ 480, não encheu, km 412380","trip","2026-12-22");
  assert(p); assertEquals(p.value,480); assertEquals(p.liters,80); assertEquals(p.fullTank,false);
  const c=applyProposalCorrection(p,"foi no painel 412500","2026-12-22");
  assert(c); assertEquals(c.value,480); assertEquals(c.kmCurrent,412500);
});

Deno.test("revisores cubic: categoria negada, erro bloqueante e rota sem valor",()=>{
  const p=parseWhatsAppProposal("gastei 50 no restaurante","trip","2026-12-22"); assert(p);
  assertEquals(p.category,"alimentacao");
  const c=applyProposalCorrection(p,"não foi pedágio, foi alimentação","2026-12-22"); assert(c);
  assertEquals(c.category,"alimentacao");
  assertEquals(routeIntent("deu um erro que impede o uso",false),"human");
  const f=parseWhatsAppProposal("frete de 5400 de Osório para Curitiba","trip","2026-12-22"); assert(f);
  assertEquals(f.origin,"Osório"); assertEquals(f.destination,"Curitiba");
});

Deno.test("visitante tem limite diário rígido de 20 respostas",()=>{assertEquals(VISITOR_DAILY_LIMIT,20);});
