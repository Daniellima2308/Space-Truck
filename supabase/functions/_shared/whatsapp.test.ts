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
    {id:"5",from:"5551980391396",type:"image",image:{id:"media2",mime_type:"image/jpeg",caption:"comprovante",sha256:"qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqo="}},
  ]}}]}]});
  assertEquals(msgs[0].text,"CONFIRMAR");
  assertEquals([msgs[1].mediaId,msgs[1].mediaMimeType],["media1","audio/ogg; codecs=opus"]);
  assertEquals([msgs[2].text,msgs[2].mediaId,msgs[2].mediaSha256],["comprovante","media2","aa".repeat(32)]);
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

import { proposalButtons, whatsappCancellationDecision } from "./whatsapp.ts";
Deno.test("5.0 WhatsApp: botão carrega chave/versão e antigo não age no atual",()=>{
  const proposal=parseWhatsAppProposal("gastei 50 de pedágio","trip","2026-12-28")!;
  assertEquals(proposal.version,1);
  const buttons=proposalButtons(proposal);
  assert(buttons[0].id.startsWith(`confirm:${proposal.idempotencyKey}:1`));
  assert(buttons[1].id.startsWith(`cancel:${proposal.idempotencyKey}:1`));
  const state={pending:proposal,pendingValid:true,ambiguous:"WA_COLETA:x",ambiguousValid:true};
  const button=(id:string)=>({id:"m",from:"5551980391396",type:"interactive",text:id,source:"button" as const,buttonId:id});
  assertEquals(whatsappCancellationDecision(button(buttons[0].id),state,true).kind,"confirm-current");
  assertEquals(whatsappCancellationDecision(button(buttons[1].id),state,true).kind,"cancel-current");
  assertEquals(whatsappCancellationDecision(button("confirmar"),state,true).kind,"stale-button");
  assertEquals(whatsappCancellationDecision(button("cancelar"),state,true).kind,"stale-button");
  assertEquals(whatsappCancellationDecision(
    button(`confirm:00000000-0000-4000-8000-000000000999:1`),state,true).kind,"stale-button");
  const corrected=applyProposalCorrection(proposal,"corrige para 60","2026-12-28")!;
  assertEquals(corrected.version,2);
  assertEquals(whatsappCancellationDecision(button(buttons[0].id),
    {...state,pending:corrected},true).kind,"stale-button");
  const parsed=parseMetaWebhook({entry:[{changes:[{value:{messages:[
    {id:"9",from:"5551980391396",type:"interactive",interactive:{button_reply:{id:buttons[1].id,title:"Cancelar"}}},
    {id:"10",from:"5551980391396",type:"text",text:{body:"cancelar"}},
  ]}}]}]});
  assertEquals(parsed[0].source,"button");
  assertEquals(parsed[0].buttonId,buttons[1].id);
  assertEquals(parsed[1].source,"text");
});
Deno.test("5.0 WhatsApp: texto puro limpa tudo e exceções preservam",()=>{
  const proposal=parseWhatsAppProposal("gastei 50 de pedágio","trip","2026-12-28")!;
  const text=(body:string)=>({id:"m",from:"5551980391396",type:"text",text:body,source:"text" as const});
  const withProposal={pending:proposal,pendingValid:true,ambiguous:"duvida antiga",ambiguousValid:true};
  const collection={pending:null,pendingValid:false,ambiguous:"WA_COLETA:resumo\n\nQuanto foi?",ambiguousValid:true};
  const ambiguity={pending:null,pendingValid:false,ambiguous:"como lanço 50?",ambiguousValid:true};
  for(const state of [withProposal,collection,ambiguity]){
    assertEquals(whatsappCancellationDecision(text("deixa pra lá"),state,true).kind,"clear-all");
    assertEquals(whatsappCancellationDecision(text("não cancela"),state,true).kind,"preserve-negated");
    assertEquals(whatsappCancellationDecision(text("quero cancelar minha assinatura"),state,true).kind,
      state===collection?"bypass-collection":"none");
  }
  assertEquals(whatsappCancellationDecision(text("cancela e corrige para 60"),withProposal,true).kind,"none");
  assertEquals(whatsappCancellationDecision(text("esquece isso, gastei 45 de almoço"),collection,true).kind,"bypass-collection");
  assertEquals(whatsappCancellationDecision(text("confirmar"),withProposal,true).kind,"confirm-typed");
  assertEquals(whatsappCancellationDecision(text("confirmar"),
    {...withProposal,pendingValid:false},true).kind,"confirm-expired");
  assertEquals(whatsappCancellationDecision(text("não"),withProposal,true).kind,"cancel-typed");
  assertEquals(whatsappCancellationDecision(text("cancela a multa que recebi ontem"),withProposal,true).kind,"none");
});

Deno.test("5.0 WhatsApp: vencido coexistindo com válido não é limpo por botão antigo",()=>{
  const proposal=parseWhatsAppProposal("gastei 50 de pedágio","trip","2026-12-28")!;
  const text=(body:string)=>({id:"m",from:"5551980391396",type:"text",text:body,source:"text" as const});
  const button=(id:string)=>({id:"m",from:"5551980391396",type:"interactive",text:id,source:"button" as const,buttonId:id});
  const validProposalExpiredAmbiguity={pending:proposal,pendingValid:true,ambiguous:"duvida vencida",ambiguousValid:false};
  const expiredProposalValidCollection={pending:proposal,pendingValid:false,ambiguous:"WA_COLETA:resumo",ambiguousValid:true};
  for(const state of [validProposalExpiredAmbiguity,expiredProposalValidCollection]){
    const decision=whatsappCancellationDecision(button("cancelar"),state,true);
    assertEquals(decision.kind,"stale-button");
    if(decision.kind==="stale-button")assertEquals(decision.clearExpired,false);
  }
  const bothExpired=whatsappCancellationDecision(button("cancelar"),
    {pending:proposal,pendingValid:false,ambiguous:"duvida vencida",ambiguousValid:false},true);
  assertEquals(bothExpired.kind,"stale-button");
  if(bothExpired.kind==="stale-button")assertEquals(bothExpired.clearExpired,true);
  assertEquals(whatsappCancellationDecision(text("não cancela"),
    {pending:null,pendingValid:false,ambiguous:null,ambiguousValid:false},true).kind,"preserve-negated");
  // Visitante sem vínculo e sem pendência cai no teto diário dele.
  assertEquals(whatsappCancellationDecision(text("não cancela"),
    {pending:null,pendingValid:false,ambiguous:null,ambiguousValid:false},false).kind,"none");
  assertEquals(whatsappCancellationDecision(button("cancelar"),
    {pending:null,pendingValid:false,ambiguous:null,ambiguousValid:false},false).kind,"none");
});

Deno.test("5.0 WhatsApp: assinatura natural vai ao humano sem criar ambiguidade",()=>{
  for(const phrase of ["quero cancelar minha assinatura","cancela a assinatura do Command","cancelar assinatura"]){
    assertEquals(routeIntent(phrase,true),"human",phrase);
    assertEquals(routeIntent(phrase,false),"human",phrase);
  }
  const text=(body:string)=>({id:"m",from:"5551980391396",type:"text",text:body,source:"text" as const});
  const collection={pending:null,pendingValid:false,ambiguous:"WA_COLETA:resumo",ambiguousValid:true};
  assertEquals(whatsappCancellationDecision(text("quero cancelar minha assinatura"),collection,true).kind,"bypass-collection");
  const proposal=parseWhatsAppProposal("gastei 50 de pedágio","trip","2026-12-28")!;
  assertEquals(whatsappCancellationDecision(text("cancela a assinatura do Command"),
    {pending:proposal,pendingValid:true,ambiguous:null,ambiguousValid:false},true).kind,"none");
});
