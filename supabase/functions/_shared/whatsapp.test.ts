import { assert, assertEquals } from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { extractLinkCode,isCancel,isConfirm,isUndo,normalizePhone,parseMetaWebhook,routeIntent,verifyMetaSignature } from "./whatsapp.ts";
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
