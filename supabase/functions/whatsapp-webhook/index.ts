import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { analyzeImage,collectionQuestion,draftFromReceipt,launchFlow,receiptSummary,sanitizeText,transcribeAudio } from "../bino/index.ts";
import { buildFuelingFinancialPlan,buildTripStartKmMap,getFuelingOriginalTotalValue } from "../_shared/fueling.ts";
import { addDaysToDateKey,enforceBinoCopy,saoPauloDayStartIso,todaySaoPaulo } from "../_shared/bino/index.ts";
import { processBinoTurn } from "../_shared/bino/core.ts";
import { CANONICAL_MEDIA_CONSENT_BUTTON,CANONICAL_MEDIA_CONSENT_NOTICE,CANONICAL_MEDIA_FAILURE_NOTICE,CANONICAL_UNSUPPORTED_MEDIA_NOTICE,canonicalCardButtons,canonicalCardDetails,canonicalCardFromPayload,canonicalMediaBody,canonicalMessageChunks,canonicalReprocessTripIds,canonicalStoredResultAllowed,canonicalTypedCardRoute,canonicalTypedCommand,canonicalUndoButtons,canonicalWhatsAppEntry,decodeCanonicalButtonId,legacyHandoffFinishesExisting,deliverCanonicalPlan,formatWhatsAppText,isCanonicalWhatsAppConfirmed,isMediaConsentText,type CanonicalCardRef } from "../_shared/whatsapp-adapter.ts";
import { downloadWhatsAppMedia } from "../_shared/whatsapp-media.ts";
import { applyProposalCorrection,buildButtonsPayload,classifyCancellationText,extractLinkCode,mediaGate,parseWhatsAppProposal,proposalButtons,proposalPayloadVersion,proposalSummary,isConfirm,isUndo,parseMetaWebhook,routeIntent,supportReply,verifyMetaSignature,VISITOR_DAILY_LIMIT,whatsappCancellationDecision,type WhatsAppButton,type WhatsAppInbound,type WhatsAppProposal } from "../_shared/whatsapp.ts";

// WhatsApp oficial, um número, dois modos. Desligado por padrão:
// WHATSAPP_ROBOT_ENABLED=true só depois de número/token/templates
// conferidos. Segredos: WHATSAPP_VERIFY_TOKEN, WHATSAPP_APP_SECRET,
// WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID.
const env=(k:string)=>Deno.env.get(k)?.trim()||"";
async function send(to:string,body:string,hasCard=false):Promise<boolean>{
  const token=env("WHATSAPP_ACCESS_TOKEN"), id=env("WHATSAPP_PHONE_NUMBER_ID");
  if(!token||!id)return false;
  const r=await fetch(`https://graph.facebook.com/v23.0/${id}/messages`,{method:"POST",
    headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json"},
    body:JSON.stringify({messaging_product:"whatsapp",to,type:"text",text:{body:cleanCopy(body,hasCard).slice(0,4000)}})});
  return r.ok;
}
async function sendButtons(to:string,body:string,buttons:WhatsAppButton[],hasCard=false):Promise<boolean>{
  const token=env("WHATSAPP_ACCESS_TOKEN"), id=env("WHATSAPP_PHONE_NUMBER_ID");
  if(!token||!id)return false;
  const r=await fetch(`https://graph.facebook.com/v23.0/${id}/messages`,{method:"POST",
    headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json"},
    body:JSON.stringify(buildButtonsPayload(to,cleanCopy(body,hasCard),buttons))}).catch(()=>null);
  if(r?.ok)return true;
  const labels=buttons.map(b=>b.title.toUpperCase());
  return send(to,body+"\n\nResponda: "+labels.join(" ou ")+".",hasCard);
}
async function downloadMedia(mediaId:string,kind:"audio"|"image",expectedSha256?:string):Promise<{data:string;mimeType:string}|null>{
  return downloadWhatsAppMedia(mediaId,kind,expectedSha256,{
    token:env("WHATSAPP_ACCESS_TOKEN"),
    phoneNumberId:env("WHATSAPP_PHONE_NUMBER_ID"),
  });
}
async function notifyHuman(phone:string,message:string):Promise<boolean>{
  const key=env("RESEND_API_KEY"),from=env("WAITLIST_EMAIL_FROM");
  const to=env("SUPPORT_NOTIFY_EMAIL")||"contato@spacetruckapp.com";
  if(!key||!from)return false;
  const r=await fetch("https://api.resend.com/emails",{method:"POST",
    headers:{Authorization:`Bearer ${key}`,"Content-Type":"application/json"},
    body:JSON.stringify({from,to:[to],subject:"[Space Truck] atendimento WhatsApp",
      text:`Telefone: ${phone}\n\n${message}\n\nResponder pelo canal oficial do WhatsApp dentro da janela de 24 horas.`})}).catch(()=>null); return Boolean(r?.ok);
}
// Cliente service_role sem schema gerado nesta função.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db=ReturnType<typeof createClient<any>>;
async function allRows(db:Db,table:string,ids:string[]){
  const out:Record<string,unknown>[]=[];
  for(let from=0;;from+=1000){const {data,error}=await db.from(table).select("*").in("trip_id",ids).range(from,from+999);
    if(error)throw error; out.push(...((data??[]) as Record<string,unknown>[]));
    if(!data||data.length<1000)break;}
  return out;
}
async function reprocessFuel(db:Db,userId:string,tripId:string){
  const {data:trip}=await db.from("trips").select("vehicle_id").eq("id",tripId).eq("user_id",userId).maybeSingle();
  if(!trip?.vehicle_id)return;
  const {data:trips}=await db.from("trips").select("id").eq("vehicle_id",trip.vehicle_id).eq("user_id",userId).limit(10000);
  const ids=(trips??[]).map((t:{id:string})=>t.id); if(!ids.length)return;
  const [freights,fuelings]=await Promise.all([allRows(db,"freights",ids),allRows(db,"fuelings",ids)]);
  const tripObjs=ids.map((id:string)=>({id,
    fuelings:(fuelings??[]).filter((f:Record<string,unknown>)=>f.trip_id===id).map((f:Record<string,unknown>)=>({kmCurrent:f.km_current as number})),
    freights:(freights??[]).filter((f:Record<string,unknown>)=>f.trip_id===id).map((f:Record<string,unknown>)=>({kmInitial:f.km_initial as number,status:f.status as string}))}));
  const plan=buildFuelingFinancialPlan({tripStartKmMap:buildTripStartKmMap(tripObjs),
    fuelings:(fuelings??[]).map((f:Record<string,unknown>)=>({id:f.id as string,tripId:f.trip_id as string,stationName:f.station as string,
      totalValue:getFuelingOriginalTotalValue({totalValue:f.total_value as number,originalTotalValue:f.original_total_value as number|null}),
      liters:f.liters as number,kmCurrent:f.km_current as number,fullTank:(f.full_tank as boolean)??false,date:f.date as string,
      receiptUrl:f.receipt_url as string|null,originalTotalValue:f.original_total_value as number|null}))});
  const fids=(fuelings??[]).map((f:Record<string,unknown>)=>f.id as string);
  if(fids.length){const {error}=await db.from("expenses").delete().in("source_fueling_id",fids); if(error)throw error;}
  for(const c of plan){const {error}=await db.from("fuelings").update({total_value:c.effectiveTripValue,
    price_per_liter:c.pricePerLiter,average:c.average,allocated_value:c.allocatedValue,
    original_total_value:c.originalTotalValue}).eq("id",c.id).eq("user_id",userId); if(error)throw error;}
  const rateio=plan.flatMap(c=>c.rateioExpenses.map(e=>({trip_id:e.tripId,user_id:userId,
    category:"combustivel_rateio",description:e.description,value:e.value,date:e.date,source_fueling_id:e.sourceFuelingId})));
  if(rateio.length){const {error}=await db.from("expenses").insert(rateio); if(error)throw error;}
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
  let retryBatch=false;
  for(const msg of parseMetaWebhook(payload)){
    const hash=[...new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(msg.from)))]
      .map(b=>b.toString(16).padStart(2,"0")).join("");
    const {data:claim,error:claimErr}=await db.rpc("whatsapp_claim_event",
      {p_message_id:msg.id,p_phone_hash:hash,p_lease_seconds:180});
    if(claimErr)return new Response("event store failed",{status:500});
    if(claim?.outcome==="processing"){retryBatch=true;continue;}
    if(claim?.outcome!=="claimed")continue;
    const leaseToken=claim.lease_token as string;
    const finish=async(outcome:string)=>{
      const {data,error}=await db.rpc("whatsapp_finish_event",
        {p_message_id:msg.id,p_lease_token:leaseToken,p_outcome:outcome});
      return !error&&data===true;
    };
    const receivedAt=msg.timestampSec?new Date(msg.timestampSec*1000):new Date();
    const {error:touchErr}=await db.rpc("whatsapp_touch_inbound",
      {p_phone:msg.from,p_received_at:receivedAt.toISOString()});
    if(touchErr){await finish("failed");retryBatch=true;continue;}
    // Janela de 24h da Meta: mensagem velha reentregue fora da
    // janela não gera resposta livre nem template nesta fatia, e
    // não reexecuta mutação nenhuma.
    if(Date.now()-receivedAt.getTime()>24*3600_000){
      if(!(await finish("done")))retryBatch=true;
      continue;
    }
    try{
      // Resultado já concluído e guardado: a reentrega só reenvia
      // o que faltou, sem nova chamada de IA nem nova cota.
      const stored=claim.result_payload as
        {messages?:Outbound[];sent?:number;userId?:string}|null;
      if(stored?.messages?.length){
        // Reentrega reconfere o vínculo antes de cada envio: se o
        // telefone foi revogado ou passou para outra conta, o
        // plano guardado é descartado sem mandar detalhe de
        // ninguém, e o evento fecha sem nova tentativa.
        await deliverOutbound(db,msg,leaseToken,stored.messages,
          typeof stored.sent==="number"?stored.sent:0,stored.userId);
      }else{
        const plan=await processMessage(db,msg,hash);
        if(plan?.messages.length){
          const {data:saved,error:saveErr}=await db.rpc(
            "whatsapp_save_event_result",
            {p_message_id:msg.id,p_lease_token:leaseToken,
             p_result:{messages:plan.messages,sent:0,userId:plan.userId}});
          if(saveErr||saved!==true)throw new Error("result_store_failed");
          await deliverOutbound(db,msg,leaseToken,plan.messages,0,plan.userId);
        }
      }
    }catch{
      if(!(await finish("failed")))retryBatch=true;
      retryBatch=true;continue;
    }
    if(!(await finish("done")))retryBatch=true;
  }
  // 500 faz a Meta reentregar o lote; o dedupe por wamid protege
  // quem ja concluiu e so a mensagem falha ou em lease reexecuta.
  return new Response(retryBatch?"retry":"ok",{status:retryBatch?500:200});
});
function cleanCopy(text:string,hasCard=false):string{
  return enforceBinoCopy(text.replace(/\bBora lançar\b/g,"Vamos lançar"),{hasCard});
}
function proposalFromOptionalDraft(draft:ReturnType<typeof draftFromReceipt>,tripId:string):WhatsAppProposal|null{
  if(!draft?.kind||typeof draft.value!=="number"||draft.uncertainValue!==undefined)return null;
  const base={idempotencyKey:crypto.randomUUID(),version:1,tripId,tripLabel:"Viagem aberta",value:draft.value,
    date:draft.date??addDaysToDateKey(todaySaoPaulo(),draft.dateOffsetDays??0)};
  if(draft.kind==="abastecimento")return {...base,kind:"abastecimento",station:draft.station,liters:draft.liters,
    kmCurrent:draft.kmCurrent??0,fullTank:draft.fullTank??false,
    informed:{station:Boolean(draft.station),liters:draft.liters!==undefined,kmCurrent:draft.kmCurrent!==undefined,fullTank:draft.fullTank!==undefined}};
  if(draft.kind==="frete")return {...base,kind:"frete",origin:draft.origin??"Não informado",
    destination:draft.destination??"Não informado",informed:{origin:Boolean(draft.origin),destination:Boolean(draft.destination)}};
  const labels:Record<string,string>={pedagio:"Pedágio",estacionamento:"Estacionamento",alimentacao:"Alimentação",hospedagem:"Hospedagem",multa:"Multa",manutencao:"Manutenção",outros:"Outros"};
  const category=draft.category??"outros";
  return {...base,kind:"despesa",category,categoryLabel:labels[category]??"Outros",description:draft.description};
}
async function knownKm(db:Db,userId:string):Promise<number>{
  const {data:trip}=await db.from("trips").select("vehicle_id").eq("user_id",userId).eq("status","open")
    .order("created_at",{ascending:false}).limit(1).maybeSingle();
  if(trip?.vehicle_id){
    const {data:vehicle}=await db.from("vehicles").select("current_km").eq("id",trip.vehicle_id).eq("user_id",userId).maybeSingle();
    if(vehicle&&Number(vehicle.current_km)>0)return Number(vehicle.current_km);
    const {data}=await db.from("fuelings").select("km_current").eq("user_id",userId).eq("vehicle_id",trip.vehicle_id).gt("km_current",0)
      .order("created_at",{ascending:false}).limit(1).maybeSingle();
    if(data&&Number(data.km_current)>0)return Number(data.km_current);
  }
  return 0;
}
async function protectFuelingKm(db:Db,userId:string,_trip:unknown,proposal:WhatsAppProposal){
  if(proposal.kind==="abastecimento"&&!proposal.informed?.kmCurrent){
    proposal.kmCurrent=await knownKm(db,userId); if(proposal.kmCurrent>0){proposal.informed={...(proposal.informed??{}),kmCurrent:true};}
  }
}

interface WhatsAppContext{
  user_id:string;plan?:string;mode?:string;
  pending_proposal:WhatsAppProposal|null;pending_expires_at:string|null;
  pending_ambiguous_text:string|null;pending_ambiguous_expires_at:string|null;
  last_record_table:string|null;last_record_id:string|null;
  last_record_at:string|null;
  human_until:string|null;session_updated_at:string;media_consent_at?:string|null;
}
const pendingClearFields=()=>({pending_proposal:null,pending_expires_at:null,
  pending_ambiguous_text:null,pending_ambiguous_expires_at:null,
  updated_at:new Date().toISOString()});
async function clearPendingAtomic(db:Db,msg:WhatsAppInbound,ctx:WhatsAppContext|null):Promise<boolean>{
  const pending=ctx?.pending_proposal??null;
  const {data,error}=await db.rpc("whatsapp_clear_pending",{
    p_phone:msg.from,
    p_idempotency_key:pending?.idempotencyKey??null,
    p_version:pending?proposalPayloadVersion(pending as unknown as Record<string,unknown>):null,
    p_ambiguous_text:ctx?.pending_ambiguous_text??null,
  });
  if(error)throw error;
  return data?.outcome==="cleared"||data?.outcome==="no_pending";
}
async function confirmPending(db:Db,msg:WhatsAppInbound,ctx:WhatsAppContext,pending:WhatsAppProposal){
  const {data}=await db.rpc("whatsapp_confirm_launch",{
    p_phone:msg.from,p_idempotency_key:pending.idempotencyKey,
    p_version:proposalPayloadVersion(pending as unknown as Record<string,unknown>),
  });
  if(data?.outcome==="inserted"&&data?.table==="fuelings"&&pending.tripId&&ctx.user_id)
    await reprocessFuel(db,ctx.user_id,pending.tripId);
  if(data?.outcome==="inserted")await sendButtons(msg.from,"Salvo na viagem. Se foi erro, toque em Desfazer.",
    [{id:"desfazer",title:"Desfazer"},{id:"atendimento",title:"Atendimento"}]);
  else if(data?.outcome==="stale"||data?.outcome==="no_pending")
    await send(msg.from,"Esse cartão já saiu de cena, então não salvei nada por ele. Envie o lançamento de novo se ainda quiser lançar.");
  else await send(msg.from,"Não salvei. A confirmação venceu ou a viagem fechou. Envie o lançamento de novo.");
}
/**
 * Portão de cancelamento do WhatsApp (PR 5.0), sem virar o cérebro
 * unificado: a decisão pura mora em _shared/whatsapp.ts e aqui só
 * executa limpar/confirmar/responder curto.
 */
async function cancellationGate(db:Db,msg:WhatsAppInbound,ctx:WhatsAppContext|null,linkedCommand:boolean):Promise<{handled:boolean;bypassCollection?:boolean}>{
  const pending=ctx?.pending_proposal??null;
  const pendingValid=Boolean(pending&&ctx?.pending_expires_at&&new Date(ctx.pending_expires_at)>new Date());
  const ambiguous=ctx?.pending_ambiguous_text??null;
  const ambiguousValid=Boolean(ambiguous&&ctx?.pending_ambiguous_expires_at&&new Date(ctx.pending_ambiguous_expires_at)>new Date());
  const hasState=Boolean(pending||ambiguous);
  const decision=whatsappCancellationDecision(msg,{pending,pendingValid,ambiguous,ambiguousValid},linkedCommand);
  switch(decision.kind){
    case "confirm-current":
    case "confirm-typed":
      if(pending&&ctx)await confirmPending(db,msg,ctx,pending);
      return {handled:true};
    case "cancel-current":
    case "cancel-typed": {
      const cleared=await clearPendingAtomic(db,msg,ctx);
      await send(msg.from,cleared
        ?"Cancelado. Nada foi salvo."
        :"O pendente mudou agora há pouco, então não limpei o cartão novo. Confira o cartão atual e responda CANCELAR se quiser descartar.");
      return {handled:true};
    }
    case "stale-button":
      if(decision.clearExpired)await clearPendingAtomic(db,msg,ctx).catch(()=>false);
      await send(msg.from,pendingValid
        ?"Esse botão é de um cartão antigo, então não mexi em nada. Se o cartão atual estiver certo, responda CONFIRMAR. Para descartar o atual, responda CANCELAR."
        :"Esse cartão já saiu de cena, então não salvei nem cancelei nada por ele.");
      return {handled:true};
    case "preserve-negated":
      if(pending&&pendingValid){
        await sendButtons(msg.from,`Beleza, não cancelei nada. ${proposalSummary(pending)}`,proposalButtons(pending),true);
      }else if(ambiguous&&ambiguousValid&&ambiguous.startsWith("WA_COLETA:")){
        await send(msg.from,`Beleza, não cancelei nada. ${cleanCopy(ambiguous.slice(10))}`);
      }else if(ambiguous&&ambiguousValid){
        await sendButtons(msg.from,"Beleza, não cancelei nada. Você quer lançar na viagem ou tirar uma dúvida? Nada foi salvo.",
          [{id:"lancamento",title:"Lançamento"},{id:"duvida",title:"Dúvida"},{id:"atendimento",title:"Atendimento"}]);
      }else if(hasState){
        await clearPendingAtomic(db,msg,ctx).catch(()=>false);
        await send(msg.from,"Beleza, não tinha cartão válido pendente para cancelar.");
      }else{
        await send(msg.from,"Beleza, não cancelei nada.");
      }
      return {handled:true};
    case "clear-all":{
      const cleared=hasState?await clearPendingAtomic(db,msg,ctx):true;
      await send(msg.from,!cleared
        ?"O pendente mudou agora há pouco, então não limpei o cartão novo. Confira o cartão atual e responda CANCELAR se quiser descartar."
        :hasState?"Cancelado. Nada foi salvo.":"Beleza, não tinha nada pendente para cancelar aqui.");
      return {handled:true};
    }
    case "confirm-expired":
      if(ambiguousValid){
        // Coleta/ambiguidade válida coexiste com a proposta
        // vencida: não limpa o estado válido junto.
        await send(msg.from,"Esse cartão já venceu, então não salvei nada por ele. O que você estava montando continua aí.");
      }else{
        await clearPendingAtomic(db,msg,ctx).catch(()=>false);
        await send(msg.from,"Esse cartão já venceu, então não salvei nada por ele. Envie o lançamento de novo se ainda quiser lançar.");
      }
      return {handled:true};
    case "bypass-collection":
      return {handled:false,bypassCollection:true};
    default:
      return {handled:false};
  }
}

// Adaptador fino 5.2: identidade é o vínculo Command já conferido
// (zero JWT de usuário), eventKey é o wamid, GPS nunca entra no
// corpo e teto/telemetria são os únicos do núcleo, canal whatsapp.
// O caminho canônico não envia direto: monta o plano de saída, o
// loop guarda o plano no evento antes de enviar e a reentrega só
// reenvia o que faltou, sem repetir turno, IA ou cota.
interface Outbound{body:string;buttons?:WhatsAppButton[];hasCard?:boolean}
async function linkedUserId(db:Db,phone:string):Promise<string|null>{
  const {data,error}=await db.rpc("whatsapp_context",{p_phone:phone});
  if(error)throw error;
  const row=(Array.isArray(data)?data[0]:data) as
    {user_id?:string|null}|null;
  return row?.user_id??null;
}
async function deliverOutbound(db:Db,msg:WhatsAppInbound,leaseToken:string,
  plan:Outbound[],sent:number,userId?:string){
  // Progresso conferido a cada mensagem: erro ou false (lease
  // perdido) para a entrega na hora. Vínculo reconferido antes de
  // cada envio: telefone revogado ou de outra conta descarta o
  // resto do plano em vez de receber detalhe financeiro alheio.
  await deliverCanonicalPlan(plan,sent,{
    stillAllowed:async()=>
      canonicalStoredResultAllowed(userId,await linkedUserId(db,msg.from)),
    send:(item)=>item.buttons?.length
      ?sendButtons(msg.from,item.body,item.buttons,item.hasCard)
      :send(msg.from,item.body,item.hasCard),
    saveProgress:async(next)=>{
      const {data,error}=await db.rpc("whatsapp_save_event_result",
        {p_message_id:msg.id,p_lease_token:leaseToken,
         p_result:{messages:plan,sent:next,userId}});
      return !error&&data===true;
    },
  });
}
function canonicalTurn(userId:string,msg:WhatsAppInbound,body:Record<string,unknown>){
  return processBinoTurn({channel:"whatsapp",
    identity:{userId,source:"whatsapp_link"},eventKey:msg.id,body});
}
function planCanonical(payload:Record<string,unknown>,
  confirmedCard:CanonicalCardRef|null,fallbackText:string):Outbound[]{
  const card=canonicalCardFromPayload(payload);
  const reply=typeof payload.reply==="string"&&payload.reply.trim()
    ?payload.reply
    :typeof payload.reason==="string"&&payload.reason.trim()
    ?payload.reason:fallbackText;
  const details=card?canonicalCardDetails(payload):null;
  const full=formatWhatsAppText(cleanCopy(
    details?`${reply}\n\n${details}`:reply,Boolean(card)));
  const buttons=card?canonicalCardButtons(card)
    :canonicalUndoButtons(payload,confirmedCard);
  if(!buttons.length)
    return canonicalMessageChunks(full).map(body=>({body}));
  // Botão interativo corta o corpo em 1024: texto que não cabe
  // vai inteiro em mensagens antes, e o botão fecha com o pedido.
  if(full.length<=900)return [{body:full,buttons,hasCard:Boolean(card)}];
  const prompt=card
    ?"Confira os detalhes acima. Se estiver tudo certo, toque em Confirmar. Para descartar, toque em Cancelar."
    :"Se foi erro, toque em Desfazer.";
  return [...canonicalMessageChunks(full).map(body=>({body})),
    {body:prompt,buttons,hasCard:Boolean(card)}];
}
interface PendingRow{payload:Record<string,unknown>;status:string;
  expires_at:string;action_type:string;idempotency_key:string;
  channel?:string;updated_at?:string}
async function pendingCardPayload(db:Db,userId:string,key:string){
  const {data}=await db.from("bino_pending_actions")
    .select("payload,status,expires_at,action_type,idempotency_key")
    .eq("user_id",userId).eq("idempotency_key",key)
    .order("created_at",{ascending:false}).limit(1).maybeSingle();
  return data as PendingRow|null;
}
async function latestPendingCard(db:Db,userId:string,status:string,
  sinceHours?:number,channel?:string){
  let query=db.from("bino_pending_actions")
    .select("payload,status,expires_at,action_type,idempotency_key,channel,updated_at")
    .eq("user_id",userId).eq("status",status);
  if(channel)query=query.eq("channel",channel);
  if(sinceHours)
    query=query.gte("updated_at",
      new Date(Date.now()-sinceHours*3600_000).toISOString());
  const {data}=await query
    .order("updated_at",{ascending:false}).limit(1).maybeSingle();
  return data as PendingRow|null;
}
const STALE_CARD:Outbound[]=[{body:"Esse cartão já saiu de cena, então não salvei nada por ele. Envie o lançamento de novo se ainda quiser lançar."}];
async function executeCardAction(db:Db,msg:WhatsAppInbound,userId:string,
  action:"confirm"|"undobatch"|"undoskill",key:string,
  version:number|null):Promise<Outbound[]>{
  const pending=await pendingCardPayload(db,userId,key);
  const payload=pending?.payload??{};
  const {preservedLaunch:_preserved,stationLocation:_gps,...restPayload}=payload;
  const cardPayload=Array.isArray(restPayload.items)
    ?{...restPayload,items:(restPayload.items as Record<string,unknown>[])
        .map(({stationLocation:_itemGps,...item})=>item)}
    :restPayload;
  const isBatch=Array.isArray(payload.items);
  const isSkill=typeof payload.name==="string";
  const card:CanonicalCardRef={kind:isBatch?"batch":isSkill?"skill":"proposal",
    idempotencyKey:key,
    version:typeof payload.version==="number"?payload.version:1};
  if(action==="confirm"){
    // Confirmado não é cartão morto: a resposta pode ter se
    // perdido depois de salvar, e o núcleo devolve o registro já
    // gravado sem lançar de novo. Cancelado, vencido ou versão
    // trocada não salva nada.
    const dead=!pending||pending.status==="cancelled"||
      pending.status==="expired"||
      (pending.status==="pending"&&
        new Date(pending.expires_at)<=new Date())||
      (version!==null&&card.version!==version);
    if(dead)return STALE_CARD;
  }
  const body=action==="undobatch"
    ?{action:"desfazer_lote",records:((payload.items??[]) as Record<string,unknown>[]).map(item=>({
        table:item.kind==="abastecimento"?"fuelings":item.kind==="frete"?"freights":"expenses",
        id:item.idempotencyKey}))}
    :action==="undoskill"
    ?{action:"desfazer_habilidade",record:{table:"trips",id:key},
        skill:payload.name==="fechar_viagem"?"fechar_viagem":"abrir_viagem"}
    :isBatch?{action:"confirmar_lote",batchProposal:cardPayload}
    :isSkill?{action:"confirmar_habilidade",skillProposal:cardPayload}
    :{action:"confirmar_lancamento",proposal:cardPayload};
  const result=await canonicalTurn(userId,msg,body);
  // Média e rateio recalculam aqui, como no app, antes de guardar
  // o plano: se falhar, a reentrega confirma de novo sem lançar
  // duplicado e tenta o recálculo outra vez.
  if(action!=="undoskill"){
    for(const tripId of canonicalReprocessTripIds(
      {action,cardPayload:payload,resultPayload:result.payload}))
      await reprocessFuel(db,userId,tripId);
  }
  const ok=result.payload.ok===true;
  const fallback=!ok
    ?"Não consegui concluir agora. Tenta de novo em alguns minutos."
    :action==="confirm"
    ?(canonicalCardFromPayload(result.payload)
      ?"Salvo. Montei o próximo cartão para você conferir e confirmar."
      :"Salvo na viagem. Se foi erro, toque em Desfazer.")
    :"Desfeito. Apaguei esse lançamento.";
  return planCanonical(result.payload,card,fallback);
}
async function undoSingle(db:Db,msg:WhatsAppInbound,userId:string,
  table:string,id:string):Promise<Outbound[]>{
  // A viagem do abastecimento se lê antes de apagar: depois do
  // desfazer não há linha para achar onde recalcular a média.
  let tripId:string|null=null;
  if(table==="fuelings"){
    const {data}=await db.from("fuelings").select("trip_id")
      .eq("id",id).eq("user_id",userId).maybeSingle();
    tripId=(data as {trip_id?:string}|null)?.trip_id??null;
  }
  const result=await canonicalTurn(userId,msg,
    {action:"desfazer_lancamento",record:{table,id}});
  if(result.payload.ok===true&&tripId)
    await reprocessFuel(db,userId,tripId);
  return planCanonical(result.payload,null,result.payload.ok
    ?"Desfeito. Apaguei esse lançamento."
    :"Não consegui desfazer agora. Tenta de novo em alguns minutos.");
}
async function typedUndo(db:Db,msg:WhatsAppInbound,userId:string):Promise<Outbound[]>{
  // Só o último lançamento do WhatsApp: cartão confirmado criado
  // no aplicativo não é apagado por DESFAZER digitado aqui.
  const pending=await latestPendingCard(db,userId,"confirmed",24,"whatsapp");
  const payload=pending?.payload??{};
  const key=pending?.idempotency_key??"";
  const notFound:Outbound[]=[{body:"Não achei lançamento recente para desfazer."}];
  if(!pending||!isCanonicalWhatsAppConfirmed(pending)||
    !/^[0-9a-f-]{36}$/i.test(key))return notFound;
  if(Array.isArray(payload.items)){
    const ids=(payload.items as Record<string,unknown>[])
      .map(item=>item.idempotencyKey).filter(id=>typeof id==="string");
    const {data}=await db.from("expenses").select("id")
      .eq("user_id",userId).in("id",ids).limit(1);
    const {data:fuel}=await db.from("fuelings").select("id")
      .eq("user_id",userId).in("id",ids).limit(1);
    const {data:freight}=await db.from("freights").select("id")
      .eq("user_id",userId).in("id",ids).limit(1);
    if(!data?.length&&!fuel?.length&&!freight?.length)return notFound;
    return executeCardAction(db,msg,userId,"undobatch",key,null);
  }
  if(typeof payload.name==="string")
    return executeCardAction(db,msg,userId,"undoskill",key,null);
  const table=payload.kind==="abastecimento"?"fuelings"
    :payload.kind==="frete"?"freights":"expenses";
  const {data}=await db.from(table).select("id")
    .eq("id",key).eq("user_id",userId).maybeSingle();
  if(!data)return notFound;
  return undoSingle(db,msg,userId,table,key);
}
async function processCanonical(db:Db,msg:WhatsAppInbound,userId:string,
  options:{mediaConsent?:boolean;retireLegacy?:()=>Promise<boolean>}={}):Promise<Outbound[]>{
  if(msg.type==="audio"||msg.type==="image"){
    // Só chega aqui Command vinculado: visitante, suporte e
    // humano foram desviados antes, sem download. Sem o
    // consentimento explícito registrado, a mídia nem baixa:
    // o arquivo bruto vai para a IA ler, como no aplicativo.
    if(!options.mediaConsent)
      return [{body:CANONICAL_MEDIA_CONSENT_NOTICE,
        buttons:[CANONICAL_MEDIA_CONSENT_BUTTON]}];
    if(!msg.mediaId)return [{body:CANONICAL_MEDIA_FAILURE_NOTICE}];
    const media=await downloadMedia(msg.mediaId,msg.type,msg.mediaSha256);
    if(!media)return [{body:CANONICAL_MEDIA_FAILURE_NOTICE}];
    // Download deu certo: aposenta a pendência legada antes de o
    // núcleo criar a proposta nova, senão o próximo CONFIRMAR
    // digitado salvaria o lançamento antigo. Se a limpeza não
    // confirmar, não cria proposta canônica por cima.
    if(options.retireLegacy&&!(await options.retireLegacy()))
      return [{body:CANONICAL_MEDIA_FAILURE_NOTICE}];
    // Legenda original: o núcleo extrai CNPJ/chave antes de
    // mascarar; sanitizar aqui apagava o dado informado.
    const result=await canonicalTurn(userId,msg,canonicalMediaBody({
      kind:msg.type,media,
      caption:msg.type==="image"?msg.text:undefined,
    }));
    return planCanonical(result.payload,null,
      "Não consegui ler essa mídia agora. Tenta de novo em alguns minutos ou digite o lançamento.");
  }
  if(msg.type!=="text"&&msg.source!=="button")
    return [{body:CANONICAL_UNSUPPORTED_MEDIA_NOTICE}];
  const button=msg.source==="button"?decodeCanonicalButtonId(msg.buttonId):null;
  if(msg.source==="button"&&!button)
    return [{body:"Esse botão já saiu de cena, então não mexi em nada. Envie o lançamento de novo se ainda quiser lançar."}];
  if(button?.kind==="cancel"){
    const result=await canonicalTurn(userId,msg,
      {action:"cancelar_proposta",idempotencyKey:button.idempotencyKey,version:button.version});
    return [{body:result.payload.cancelled
      ?"Cancelado. Nada foi salvo."
      :"Esse cartão já saiu de cena, então não cancelei nada por ele."}];
  }
  if(button?.kind==="undo")
    return undoSingle(db,msg,userId,button.table,button.id);
  if(button?.kind==="confirm"||button?.kind==="undobatch"||button?.kind==="undoskill")
    return executeCardAction(db,msg,userId,button.kind,
      button.idempotencyKey,
      button.kind==="confirm"?button.version:null);
  // Botão que não chegou vira palavra digitada: CONFIRMAR,
  // CANCELAR e DESFAZER agem no cartão atual, sem passar pela IA.
  const typed=msg.type==="text"?canonicalTypedCommand(msg.text):null;
  if(typed==="undo")return typedUndo(db,msg,userId);
  if(typed==="confirm"||typed==="cancel"){
    const pending=await latestPendingCard(db,userId,"pending");
    const route=canonicalTypedCardRoute(pending);
    if(route==="missing")
      return [{body:"Não achei cartão pendente para confirmar ou cancelar. Envie o lançamento de novo se ainda quiser lançar."}];
    if(route==="card"&&pending&&typed==="cancel"){
      const version=typeof pending.payload.version==="number"
        ?pending.payload.version:1;
      const result=await canonicalTurn(userId,msg,
        {action:"cancelar_proposta",
         idempotencyKey:pending.idempotency_key,version});
      return [{body:result.payload.cancelled
        ?"Cancelado. Nada foi salvo."
        :"Esse cartão já saiu de cena, então não cancelei nada por ele."}];
    }
    if(route==="card"&&pending)
      return executeCardAction(db,msg,userId,"confirm",
        pending.idempotency_key,null);
    // Pendente que não é cartão (ex.: lançamento preservado): a
    // palavra segue para a conversa abaixo, que sabe cancelar o
    // rascunho pelo contexto em vez de confirmar proposta vazia.
  }
  const result=await canonicalTurn(userId,msg,
    {role:"chat",text:msg.text.slice(0,4000),history:[]});
  return planCanonical(result.payload,null,
    "Não consegui responder agora. Tenta de novo em alguns minutos.");
}
async function processMessage(db:Db,msg:WhatsAppInbound,phoneHash:string):Promise<{messages:Outbound[];userId:string}|undefined>{
    const code=extractLinkCode(msg.text);
    if(code){
      const {data}=await db.rpc("claim_whatsapp_link",{p_phone:msg.from,p_code:code});
      await send(msg.from,data?"Telefone vinculado. Agora você pode mandar o lançamento, por exemplo: gastei 200 de pedágio. Eu mostro a proposta e só salvo depois da sua confirmação.":"Esse código não vale mais. Gere outro no aplicativo e envie de novo.");
      return;
    }
    const {data:ctxRows}=await db.rpc("whatsapp_context",{p_phone:msg.from});
    const ctx=(Array.isArray(ctxRows)?ctxRows[0]:ctxRows) as WhatsAppContext;
    const linkedCommand=Boolean(ctx?.user_id&&ctx?.plan==="command");
    // Command vinculado fala com o núcleo canônico e nunca
    // escreve no legado, sem lista em variável de ambiente: a
    // lista fechada derrubava o teste real no legado em silêncio
    // quando o UUID não estava preenchido. Visitante,
    // não-Command, humano, suporte e retorno "bino" continuam
    // determinísticos.
    const humanAlreadyActive=Boolean(ctx?.human_until&&new Date(ctx.human_until)>new Date());
    const wantsHuman=humanAlreadyActive||routeIntent(msg.text,linkedCommand)==="human"||
      (msg.source==="button"&&(msg.buttonId??"").toLowerCase()==="atendimento");
    const wantsSupport=msg.source!=="button"&&msg.type==="text"&&
      routeIntent(msg.text,linkedCommand)==="support";
    // Transição segura do deploy: proposta/coleta legada válida
    // termina no fluxo antigo (expira em 10 minutos) e DESFAZER
    // digitado do último lançamento legado dentro de 24 horas só
    // cai no legado se ele for mais novo que qualquer cartão
    // canônico confirmado. Sem isso, CONFIRMAR/DESFAZER de quem
    // tinha estado pré-deploy quebrava no canônico.
    const legacyPendingValid=Boolean(
      (ctx?.pending_proposal&&ctx.pending_expires_at&&
        new Date(ctx.pending_expires_at)>new Date())||
      (ctx?.pending_ambiguous_text&&ctx.pending_ambiguous_expires_at&&
        new Date(ctx.pending_ambiguous_expires_at)>new Date()));
    let legacyHandoff=legacyPendingValid&&legacyHandoffFinishesExisting({
      type:msg.type,source:msg.source,buttonId:msg.buttonId,text:msg.text,
      collection:Boolean(ctx?.pending_ambiguous_text?.startsWith("WA_COLETA:"))});
    if(linkedCommand&&!legacyHandoff&&isUndo(msg.text)&&
      (msg.source!=="button"||msg.buttonId==="desfazer")&&
      ctx?.last_record_id&&ctx.last_record_at&&
      new Date(ctx.last_record_at)>new Date(Date.now()-24*3600_000)){
      const canonical=await latestPendingCard(db,ctx.user_id,"confirmed",24,"whatsapp");
      legacyHandoff=!canonical?.updated_at||
        new Date(ctx.last_record_at)>new Date(canonical.updated_at);
    }
    if(linkedCommand&&((msg.source==="button"&&msg.buttonId==="media_consent")||(!ctx?.media_consent_at&&msg.type==="text"&&isMediaConsentText(msg.text)))){
      const {data:consented,error:consentErr}=await db.rpc(
        "whatsapp_set_media_consent",{p_phone:msg.from});
      if(consentErr)throw consentErr;
      return {messages:[{body:consented
        ?"Pronto, registrei. Envie o áudio ou a foto de novo que eu leio e monto a proposta para você confirmar."
        :"Não consegui registrar agora. Envie a mídia de novo em alguns minutos."}],
        userId:ctx.user_id};
    }
    if(canonicalWhatsAppEntry({linkedCommand,wantsHuman,wantsSupport,
      text:msg.text,type:msg.type,legacyHandoff})){
      // Serializa o turno do número: CANCELAR digitado enquanto a
      // mídia processa espera a reentrega e enxerga a proposta
      // criada, em vez de responder que não há nada e a proposta
      // nascer depois do cancelamento.
      const {data:turn,error:turnErr}=await db.rpc("whatsapp_claim_turn",
        {p_phone_hash:phoneHash,p_lease_seconds:300});
      if(turnErr)throw turnErr;
      if(turn?.outcome!=="claimed")throw new Error("whatsapp_turn_busy");
      const turnToken=turn.lease_token as string;
      const renew=setInterval(()=>{void db.rpc("whatsapp_renew_turn",
        {p_phone_hash:phoneHash,p_lease_token:turnToken,
         p_lease_seconds:300});},60_000);
      try{
        if(legacyPendingValid&&msg.type==="text"&&
          !(await clearPendingAtomic(db,msg,ctx)))
          throw new Error("legacy_pending_changed");
        // A conta dona do plano vai junto: a reentrega só reenvia
        // se o telefone continuar vinculado a ela.
        return {messages:await processCanonical(db,msg,ctx.user_id,{
          mediaConsent:Boolean(ctx?.media_consent_at),
          retireLegacy:legacyPendingValid
            ?()=>clearPendingAtomic(db,msg,ctx):undefined,
        }),userId:ctx.user_id};
      }finally{
        clearInterval(renew);
        await db.rpc("whatsapp_release_turn",
          {p_phone_hash:phoneHash,p_lease_token:turnToken})
          .then(()=>undefined,()=>undefined);
      }
    }
    let cancelGate=await cancellationGate(db,msg,ctx,linkedCommand);
    if(cancelGate.handled)return;
    let bypassCollection=Boolean(cancelGate.bypassCollection);
    if(!linkedCommand&&!(msg.text.trim().toLowerCase()==="bino"&&ctx?.human_until&&new Date(ctx.human_until)>new Date())&&routeIntent(msg.text,false)!=="human"){
      const dayStart=saoPauloDayStartIso(todaySaoPaulo());
      const {count,error:countErr}=await db.from("whatsapp_events").select("message_id",{count:"exact",head:true})
        .eq("phone_hash",phoneHash).gte("created_at",dayStart);
      if(countErr)return; if((count??0)>VISITOR_DAILY_LIMIT+1)return;
      if((count??0)===VISITOR_DAILY_LIMIT+1){
        await sendButtons(msg.from,"Você já usou o limite de respostas de hoje por aqui. Para continuar agora, toque em Atendimento.",
          [{id:"atendimento",title:"Atendimento"}]);
        return;
      }
    }
    if((msg.type==="audio"||msg.type==="image")&&msg.mediaId){
      const gate=mediaGate(linkedCommand,Boolean(ctx?.human_until&&new Date(ctx.human_until)>new Date()),msg.text);
      if(gate==="human"){
        msg={...msg,type:"text",text:msg.text||`[${msg.type}]`};
      }else if(gate==="support"){
        await sendButtons(msg.from,"Recebi sua mídia. Áudio e foto para lançamento são do Command vinculado. Sem vínculo, eu não baixo nem leio a mídia. Para dúvida, envie texto. Para falar com uma pessoa, toque em Atendimento.",
          [{id:"atendimento",title:"Atendimento"},{id:"duvida",title:"Dúvida"}]);
        return;
      }else if(msg.type==="audio"){
        const media=await downloadMedia(msg.mediaId,"audio");
        const heard=media?await transcribeAudio(media):null;
        if(!heard?.ok||!heard.text||heard.text.trim()==="[sem fala]"){
          await send(msg.from,"Não consegui ouvir esse áudio com segurança. Envie de novo, mais curto, ou digite o lançamento. Nada foi salvo.");
          return;
        }
        msg={...msg,type:"text",source:"text",text:sanitizeText(heard.text).text.slice(0,4000)};
        cancelGate=await cancellationGate(db,msg,ctx,linkedCommand);
        if(cancelGate.handled)return;
        bypassCollection=Boolean(cancelGate.bypassCollection);
      }else{
        const media=await downloadMedia(msg.mediaId,"image");
        const seen=media?await analyzeImage(media,{caption:sanitizeText(msg.text).text||undefined}):null;
        if(!seen?.ok){
          await send(msg.from,"Não consegui ler essa foto com segurança. Envie uma foto nítida do comprovante ou digite o valor e o tipo. Nada foi salvo.");
          return;
        }
        if(!seen.receipt){
          const {error:clearErr}=await db.from("whatsapp_sessions").update({
            pending_proposal:null,pending_expires_at:null,
            pending_ambiguous_text:null,pending_ambiguous_expires_at:null,
            updated_at:new Date().toISOString()}).eq("phone_e164",msg.from)
            .eq("updated_at",ctx.session_updated_at);
          if(clearErr)throw clearErr;
          await sendButtons(msg.from,cleanCopy(sanitizeText(seen.text||"Olhei a foto, mas não achei comprovante de despesa ou abastecimento.").text).slice(0,900),
            [{id:"atendimento",title:"Atendimento"},{id:"bino",title:"Lançar no Bino"}]);
          return;
        }
        const {data:trip}=await db.from("trips").select("id").eq("user_id",ctx.user_id).eq("status","open")
          .order("created_at",{ascending:false}).limit(1).maybeSingle();
        if(!trip){
          const {error:clearErr}=await db.from("whatsapp_sessions").update({
            pending_proposal:null,pending_expires_at:null,
            pending_ambiguous_text:null,pending_ambiguous_expires_at:null,
            updated_at:new Date().toISOString()}).eq("phone_e164",msg.from)
            .eq("updated_at",ctx.session_updated_at);
          if(clearErr)throw clearErr;
          await send(msg.from,"Li o comprovante, mas não achei viagem aberta. Abra a viagem no aplicativo e envie a foto de novo.");return;
        }
        const draft=draftFromReceipt(seen.receipt);
        const proposal=proposalFromOptionalDraft(draft,trip.id);
        if(!proposal){
          const question=cleanCopy(collectionQuestion(draft)??"Confira os dados e envie o lançamento completo por texto.");
          const seed=`WA_COLETA:${receiptSummary(draft)}\n\n${question}`;
          const {error:seedErr}=await db.from("whatsapp_sessions").upsert({phone_e164:msg.from,user_id:ctx.user_id,mode:"bino",
            pending_proposal:null,pending_expires_at:null,
            pending_ambiguous_text:seed,
            pending_ambiguous_expires_at:new Date(Date.now()+10*60_000).toISOString(),
            updated_at:new Date().toISOString()});
          if(seedErr)throw seedErr;
          await send(msg.from,`Li o comprovante. ${cleanCopy(receiptSummary(draft))} ${question} Nada foi salvo ainda.`);
          return;
        }
        await protectFuelingKm(db,ctx.user_id,null,proposal);
        const {error:upErr}=await db.from("whatsapp_sessions").upsert({phone_e164:msg.from,user_id:ctx.user_id,mode:"bino",
          pending_proposal:proposal,pending_expires_at:new Date(Date.now()+10*60_000).toISOString(),
          pending_ambiguous_text:null,pending_ambiguous_expires_at:null,
          updated_at:new Date().toISOString()});
        if(upErr)throw upErr;
        await sendButtons(msg.from,proposalSummary(proposal),
          proposalButtons(proposal),true);
        return;
      }
    }
    if(!bypassCollection&&linkedCommand&&ctx?.pending_ambiguous_text?.startsWith("WA_COLETA:")&&
       ctx?.pending_ambiguous_expires_at&&new Date(ctx.pending_ambiguous_expires_at)>new Date()&&msg.type==="text"){
      const flow=launchFlow(msg.text,[{role:"bino",text:ctx.pending_ambiguous_text.slice(10)}]);
      if(flow.kind==="cancelled"){
        await db.from("whatsapp_sessions").update(pendingClearFields()).eq("phone_e164",msg.from);
        await send(msg.from,cleanCopy(flow.reply)); return;
      }
      if(flow.kind==="question"){
        const seed=`WA_COLETA:${receiptSummary(flow.draft)}\n\n${flow.reply}`;
        await db.from("whatsapp_sessions").update({pending_proposal:null,pending_expires_at:null,pending_ambiguous_text:seed,
          pending_ambiguous_expires_at:new Date(Date.now()+10*60_000).toISOString()}).eq("phone_e164",msg.from);
        await send(msg.from,`${cleanCopy(receiptSummary(flow.draft))} ${cleanCopy(flow.reply)} Nada foi salvo ainda.`); return;
      }
      if(flow.kind==="complete"){
        const {data:trip}=await db.from("trips").select("id").eq("user_id",ctx.user_id).eq("status","open")
          .order("created_at",{ascending:false}).limit(1).maybeSingle();
        const proposal=trip?proposalFromOptionalDraft(flow.draft,trip.id):null;
        if(!proposal){await send(msg.from,"Não fechei esse lançamento com segurança. Abra a viagem no aplicativo e envie de novo.");return;}
        await protectFuelingKm(db,ctx.user_id,null,proposal);
        const {error:upErr}=await db.from("whatsapp_sessions").upsert({phone_e164:msg.from,user_id:ctx.user_id,mode:"bino",
          pending_proposal:proposal,pending_expires_at:new Date(Date.now()+10*60_000).toISOString(),
          pending_ambiguous_text:null,pending_ambiguous_expires_at:null,updated_at:new Date().toISOString()});
        if(upErr)throw upErr;
        await sendButtons(msg.from,proposalSummary(proposal),
          proposalButtons(proposal),true);
        return;
      }
    }
    if(ctx?.pending_proposal&&ctx.pending_expires_at&&new Date(ctx.pending_expires_at)>new Date()&&linkedCommand&&msg.type==="text"&&!isConfirm(msg.text)&&classifyCancellationText(msg.text)!=="withdrawal"&&classifyCancellationText(msg.text)!=="negated"&&classifyCancellationText(msg.text)!=="subscription"){
      const corrected=applyProposalCorrection(ctx.pending_proposal as WhatsAppProposal,msg.text,todaySaoPaulo());
      if(corrected){
        const {error}=await db.from("whatsapp_sessions").update({pending_proposal:corrected,
          pending_expires_at:new Date(Date.now()+10*60_000).toISOString(),
          pending_ambiguous_text:null,pending_ambiguous_expires_at:null,
          updated_at:new Date().toISOString()}).eq("phone_e164",msg.from);
        if(error)throw error;
        await sendButtons(msg.from,proposalSummary(corrected),proposalButtons(corrected),true);
        return;
      }
    }
    if(linkedCommand&&isUndo(msg.text)){
      const {data}=await db.rpc("whatsapp_undo_last",{p_phone:msg.from});
      await send(msg.from,data?.outcome==="undone"?"Desfeito. Apaguei o último lançamento feito pelo WhatsApp.":"Não achei lançamento recente para desfazer.");
      return;
    }
    if(msg.text.trim().toLowerCase()==="bino"){
      await db.from("whatsapp_sessions").upsert({phone_e164:msg.from,user_id:ctx?.user_id??null,mode:linkedCommand?"bino":"support",human_until:null,
        ...(ctx?.pending_proposal||ctx?.pending_ambiguous_text?{}:{pending_ambiguous_text:null,pending_ambiguous_expires_at:null}),
        updated_at:new Date().toISOString()});
      await send(msg.from,linkedCommand?"Voltei. Pode mandar o lançamento da viagem.":"Voltei. Posso explicar a fila, ajudar você a vincular sua conta ou chamar atendimento.");
      return;
    }
    const humanActive=ctx?.human_until&&new Date(ctx.human_until)>new Date();
    const mode=humanActive?"human":routeIntent(msg.text,linkedCommand);
    if(mode==="human"){
      const alreadyHuman=Boolean(humanActive);
      const preserveForSubscription=classifyCancellationText(msg.text)==="subscription";
      await db.from("whatsapp_sessions").upsert({phone_e164:msg.from,user_id:ctx?.user_id??null,mode:"human",
        ...(preserveForSubscription?{}:pendingClearFields()),
        human_until:new Date(Date.now()+24*3600_000).toISOString(),updated_at:new Date().toISOString()});
      await db.from("whatsapp_support_tickets").insert({user_id:ctx?.user_id??null,phone_e164:msg.from,message:msg.text||`[${msg.type}]`});
      const notified=alreadyHuman?true:await notifyHuman(msg.from,msg.text||`[${msg.type}]`);
      await sendButtons(msg.from,alreadyHuman?"Sua mensagem ficou registrada para o atendimento. Quando quiser voltar para mim, toque em Voltar ao Bino ou responda BINO.":notified?"Chamei atendimento humano e registrei sua mensagem. Quando quiser voltar para mim, toque em Voltar ao Bino ou responda BINO.":"Registrei seu pedido de atendimento. Quando quiser voltar para mim, toque em Voltar ao Bino ou responda BINO.",
        [{id:"bino",title:"Voltar ao Bino"}]);
      return;
    }
    const choice=msg.text.trim().toLowerCase();
    const ambValid=ctx?.pending_ambiguous_text&&ctx?.pending_ambiguous_expires_at&&new Date(ctx.pending_ambiguous_expires_at)>new Date();
    if(ambValid&&linkedCommand&&(choice==="lançamento"||choice==="lancamento")){
      msg={...msg,text:(ctx.pending_ambiguous_text??"").replace(/^(como|onde|quando|quanto|qual|quais|por que|porque)\s+/i,"")};
      await db.from("whatsapp_sessions").update({pending_ambiguous_text:null,pending_ambiguous_expires_at:null}).eq("phone_e164",msg.from);
      // cai no modo bino abaixo com a mensagem original
    } else if(ambValid&&(choice==="dúvida"||choice==="duvida")){
      await db.from("whatsapp_sessions").update({pending_ambiguous_text:null,pending_ambiguous_expires_at:null}).eq("phone_e164",msg.from);
      await send(msg.from,supportReply(ctx.pending_ambiguous_text??"")); return;
    } else if(mode==="ambiguous"){
      await db.from("whatsapp_sessions").upsert({phone_e164:msg.from,user_id:ctx?.user_id??null,mode:"ambiguous",pending_proposal:null,pending_expires_at:null,pending_ambiguous_text:msg.text,pending_ambiguous_expires_at:new Date(Date.now()+10*60_000).toISOString(),updated_at:new Date().toISOString()});
      await sendButtons(msg.from,"Você quer lançar na viagem ou tirar uma dúvida? Nada foi salvo.",
        [{id:"lancamento",title:"Lançamento"},{id:"duvida",title:"Dúvida"},{id:"atendimento",title:"Atendimento"}]);
      return;
    }
    const effectiveMode=(ambValid&&linkedCommand&&(choice==="lançamento"||choice==="lancamento"))?"bino":mode;
    if(effectiveMode==="bino"){
      const {data:trip}=await db.from("trips").select("id").eq("user_id",ctx.user_id).eq("status","open")
        .order("created_at",{ascending:false}).limit(1).maybeSingle();
      if(!trip){await send(msg.from,"Não achei viagem aberta. Abra a viagem no aplicativo e envie de novo.");return;}
      const proposal=parseWhatsAppProposal(msg.text,trip.id,todaySaoPaulo());
      if(!proposal){await send(msg.from,"Não fechei esse lançamento com segurança. Envie o tipo e o valor, por exemplo: gastei 200 de pedágio.");return;}
      await protectFuelingKm(db,ctx.user_id,trip,proposal);
      const {error:upErr}=await db.from("whatsapp_sessions").upsert({phone_e164:msg.from,user_id:ctx.user_id,mode:"bino",
        pending_proposal:proposal,pending_expires_at:new Date(Date.now()+10*60_000).toISOString(),
        pending_ambiguous_text:null,pending_ambiguous_expires_at:null,
        updated_at:new Date().toISOString()});
      if(upErr)throw upErr;
      await sendButtons(msg.from,proposalSummary(proposal),
        proposalButtons(proposal),true);
      return;
    }
    await send(msg.from,supportReply(msg.text));
}
