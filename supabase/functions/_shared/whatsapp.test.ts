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
  ]}}]}]});
  assertEquals(msgs.map(m=>m.text),["oi","confirmar"]);
});
Deno.test("assinatura HMAC",async()=>{
  const raw='{"x":1}', secret="segredo-teste";
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const sig=[...new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(raw)))]
    .map(b=>b.toString(16).padStart(2,"0")).join("");
  assert(await verifyMetaSignature(raw,`sha256=${sig}`,secret));
  assertEquals(await verifyMetaSignature(raw,"sha256="+"0".repeat(64),secret),false);
});
