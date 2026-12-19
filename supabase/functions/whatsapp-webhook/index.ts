import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { parseProposal } from "../bino/index.ts";
import { extractLinkCode,isCancel,isConfirm,isUndo,parseMetaWebhook,routeIntent,supportReply,verifyMetaSignature } from "../_shared/whatsapp.ts";

// WhatsApp oficial, um número, dois modos. Desligado por padrão:
// WHATSAPP_ROBOT_ENABLED=true só depois de número/token/templates
// conferidos. Segredos: WHATSAPP_VERIFY_TOKEN, WHATSAPP_APP_SECRET,
// WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID.
const env=(k:string)=>Deno.env.get(k)?.trim()||"";
async function send(to:string,body:string):Promise<boolean>{
  const token=env("WHATSAPP_ACCESS_TOKEN"), id=env("WHATSAPP_PHONE_NUMBER_ID");
  if(!token||!id)return false;
  const r=await fetch(`https://graph.facebook.com/v23.0/${id}/messages`,{method:"POST",
    headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json"},
    body:JSON.stringify({messaging_product:"whatsapp",to,type:"text",text:{body:body.slice(0,4000)}})});
  return r.ok;
}
async function notifyHuman(phone:string,message:string){
  const key=env("RESEND_API_KEY"),from=env("WAITLIST_EMAIL_FROM");
  const to=env("SUPPORT_NOTIFY_EMAIL")||"contato@spacetruckapp.com";
  if(!key||!from)return;
  await fetch("https://api.resend.com/emails",{method:"POST",
    headers:{Authorization:`Bearer ${key}`,"Content-Type":"application/json"},
    body:JSON.stringify({from,to:[to],subject:"[Space Truck] atendimento WhatsApp",
      text:`Telefone: ${phone}\n\n${message}\n\nResponder pelo WhatsApp Business oficial.`})}).catch(()=>null);
}
Deno.serve(async(req)=>{
  const url=new URL(req.url);
  if(req.method==="GET"){
    const ok=url.searchParams.get("hub.mode")==="subscribe" &&
      env("WHATSAPP_VERIFY_TOKEN") &&
      url.searchParams.get("hub.verify_token")===env("WHATSAPP_VERIFY_TOKEN");
    return new Response(ok?url.searchParams.get("hub.challenge")??"":"forbidden",{status:ok?200:403});
  }
  if(req.method!=="POST")return new Response("method",{status:405});
  const raw=await req.text();
  if(!(await verifyMetaSignature(raw,req.headers.get("x-hub-signature-256"),env("WHATSAPP_APP_SECRET"))))
    return new Response("invalid signature",{status:401});
  if(env("WHATSAPP_ROBOT_ENABLED")!=="true")return new Response("disabled",{status:200});
  let payload:unknown; try{payload=JSON.parse(raw);}catch{return new Response("bad json",{status:400});}
  const db=createClient(env("SUPABASE_URL"),env("SUPABASE_SERVICE_ROLE_KEY"));
  for(const msg of parseMetaWebhook(payload)){
    const hash=[...new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(msg.from)))]
      .map(b=>b.toString(16).padStart(2,"0")).join("");
    const {error:dup}=await db.from("whatsapp_events").insert({message_id:msg.id,phone_hash:hash});
    if(dup)continue; // Meta reentrega: idempotente por message_id.
    const code=extractLinkCode(msg.text);
    if(code){
      const {data}=await db.rpc("claim_whatsapp_link",{p_phone:msg.from,p_code:code});
      await send(msg.from,data?"Telefone vinculado. Agora manda o lançamento, por exemplo: gastei 200 de pedágio. Eu confirmo contigo antes de gravar. Pra dúvida, manda AJUDA.":"Código inválido ou vencido. Gera outro no app e tenta de novo.");
      continue;
    }
    const {data:ctxRows}=await db.rpc("whatsapp_context",{p_phone:msg.from});
    const ctx=Array.isArray(ctxRows)?ctxRows[0]:ctxRows;
    const linkedCommand=Boolean(ctx?.user_id&&ctx?.plan==="command");
    if(ctx?.pending_proposal&&isConfirm(msg.text)){
      const {data}=await db.rpc("whatsapp_confirm_launch",{p_phone:msg.from});
      await send(msg.from,data?.outcome==="inserted"?"Lançado na viagem. Se foi erro, responde DESFAZER.":"Não lancei: a confirmação venceu ou a viagem fechou. Manda o lançamento de novo.");
      continue;
    }
    if(ctx?.pending_proposal&&isCancel(msg.text)){
      await db.from("whatsapp_sessions").update({pending_proposal:null,pending_expires_at:null,updated_at:new Date().toISOString()}).eq("phone_e164",msg.from);
      await send(msg.from,"Cancelado. Nada foi lançado."); continue;
    }
    if(linkedCommand&&isUndo(msg.text)){
      const {data}=await db.rpc("whatsapp_undo_last",{p_phone:msg.from});
      await send(msg.from,data?.outcome==="undone"?"Desfeito. Apaguei o último lançamento do WhatsApp.":"Não achei lançamento recente pra desfazer.");
      continue;
    }
    const humanActive=ctx?.human_until&&new Date(ctx.human_until)>new Date();
    const mode=humanActive?"human":routeIntent(msg.text,linkedCommand);
    if(mode==="human"){
      await db.from("whatsapp_sessions").upsert({phone_e164:msg.from,user_id:ctx?.user_id??null,mode:"human",
        pending_proposal:null,pending_expires_at:null,
        human_until:new Date(Date.now()+24*3600_000).toISOString(),updated_at:new Date().toISOString()});
      await db.from("whatsapp_support_tickets").insert({user_id:ctx?.user_id??null,phone_e164:msg.from,message:msg.text||`[${msg.type}]`});
      await notifyHuman(msg.from,msg.text||`[${msg.type}]`);
      await send(msg.from,"Chamei atendimento humano. Nada foi lançado. Pra voltar ao Bino depois, responde BINO.");
      continue;
    }
    if(msg.text.trim().toLowerCase()==="bino"){
      await db.from("whatsapp_sessions").upsert({phone_e164:msg.from,user_id:ctx?.user_id??null,mode:linkedCommand?"bino":"support",human_until:null,updated_at:new Date().toISOString()});
      await send(msg.from,linkedCommand?"Modo Bino. Manda o lançamento da viagem.":"Modo dúvida. Lançamento no WhatsApp é do Command vinculado.");
      continue;
    }
    if(mode==="ambiguous"){
      await send(msg.from,"Quer lançar na viagem ou tirar dúvida? Responde LANÇAMENTO ou DÚVIDA. Não gravei nada.");
      continue;
    }
    if(mode==="bino"){
      const {data:trip}=await db.from("trips").select("id").eq("user_id",ctx.user_id).eq("status","open")
        .order("created_at",{ascending:false}).limit(1).maybeSingle();
      if(!trip){await send(msg.from,"Não achei viagem aberta. Abre a viagem no app e manda de novo.");continue;}
      const proposal=parseProposal(msg.text,{tripId:trip.id,tripLabel:"Viagem aberta"});
      if(!proposal){await send(msg.from,"Não fechei esse lançamento com segurança. Manda valor e tipo, por exemplo: gastei 200 de pedágio. Abastecimento precisa litros/km e tanque cheio ou parcial.");continue;}
      await db.from("whatsapp_sessions").upsert({phone_e164:msg.from,user_id:ctx.user_id,mode:"bino",
        pending_proposal:proposal,pending_expires_at:new Date(Date.now()+10*60_000).toISOString(),
        updated_at:new Date().toISOString()});
      await send(msg.from,`Confere: ${proposal.kind} de R$ ${proposal.value.toFixed(2).replace(".",",")} na viagem aberta. Responde CONFIRMAR pra gravar ou CANCELAR.`);
      continue;
    }
    await send(msg.from,supportReply(msg.text));
  }
  return new Response("ok",{status:200});
});
