import { renderHook, cleanup } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "@supabase/supabase-js";
import type { AppData, Expense, Fueling } from "@/types";

const state=vi.hoisted(()=>({
  online:true,
  persist:vi.fn(),
  insert:vi.fn(),
  update:vi.fn(),
  confirm:vi.fn(),
  failure:vi.fn(),
  addFuel:vi.fn(),
  updateFuel:vi.fn(),
  queue:vi.fn(),
  success:vi.fn(),
}));
vi.mock("@/lib/receiptStorage",()=>({persistReceipt:state.persist}));
vi.mock("@/lib/offlineQueue",()=>({isOnline:()=>state.online,addToOfflineQueue:state.queue,getOfflineQueue:()=>[]}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{from:()=>({insert:state.insert,update:state.update})}}));
vi.mock("@/lib/operationalFeedback",()=>({confirmOperationalWrite:state.confirm,showOperationalFailure:state.failure}));
vi.mock("@/context/mutations/helpers",()=>({
  showActionSuccess:state.success,showActionError:state.failure,showOfflineSaved:vi.fn(),showWarnings:vi.fn(),
  getVehicleTimelineKms:vi.fn(),persistFuelingAdd:state.addFuel,persistFuelingUpdate:state.updateFuel,persistFuelingDelete:vi.fn(),
}));

import { useExpenseMutations } from "@/context/mutations/useExpenseMutations";
import { useFuelingMutations } from "@/context/mutations/useFuelingMutations";

const receipt="data:image/jpeg;base64,/9j/2Q==";
const remote="user-1/receipt.jpg";
const expense={category:"pedagio",description:"Pedágio",value:50,date:"2026-12-08",receiptUrl:receipt} as Omit<Expense,"id"|"tripId">;
const fueling={stationName:"Posto",totalValue:300,liters:50,kmCurrent:600,fullTank:true,date:"2026-12-08",receiptUrl:receipt} as Omit<Fueling,"id"|"tripId"|"pricePerLiter"|"average">;
function setup(){
  const params={user:{id:"user-1"} as User,data:{trips:[]} as AppData,fetchData:vi.fn().mockResolvedValue(undefined)};
  const e=renderHook(()=>useExpenseMutations(params)).result.current;
  const f=renderHook(()=>useFuelingMutations(params)).result.current;
  return {e,f};
}
describe("persistência de comprovantes nas mutações",()=>{
  beforeEach(()=>{
    vi.clearAllMocks();
    state.online=true;
    state.persist.mockReset().mockResolvedValue(remote);
    state.insert.mockReset().mockResolvedValue({error:null});
    const chain={eq:()=>chain,select:()=>Promise.resolve({error:null,data:[{id:"e"}]})};
    state.update.mockReset().mockReturnValue(chain);
    state.confirm.mockReset().mockImplementation(async(p:Promise<unknown>)=>p);
    state.addFuel.mockReset().mockResolvedValue(true);
    state.updateFuel.mockReset().mockResolvedValue(true);
    state.queue.mockReset().mockResolvedValue(undefined);
  });
  afterEach(cleanup);
  it("converte comprovante em referência nas quatro gravações online",async()=>{
    const {e,f}=setup();
    await e.addExpense("trip",expense);
    await e.updateExpense("trip","e",expense);
    await f.addFueling("trip",fueling);
    await f.updateFueling("trip","f",fueling);
    expect(state.persist).toHaveBeenCalledTimes(4);
    expect(state.persist).toHaveBeenCalledWith(receipt,"user-1");
    expect(state.insert).toHaveBeenCalledWith(expect.objectContaining({receipt_url:remote}));
    expect(state.update).toHaveBeenCalledWith(expect.objectContaining({receipt_url:remote}));
    expect(state.addFuel).toHaveBeenCalledWith(expect.objectContaining({fueling:expect.objectContaining({receiptUrl:remote})}));
    expect(state.updateFuel).toHaveBeenCalledWith(expect.objectContaining({fueling:expect.objectContaining({receiptUrl:remote})}));
  });
  it("não grava nem indica sucesso se o comprovante falhar",async()=>{
    state.persist.mockRejectedValue(new Error("Falha de upload"));
    const {e,f}=setup();
    await expect(e.addExpense("trip",expense)).rejects.toThrow();
    await expect(e.updateExpense("trip","e",expense)).rejects.toThrow();
    await expect(f.addFueling("trip",fueling)).rejects.toThrow();
    await expect(f.updateFueling("trip","f",fueling)).rejects.toThrow();
    for(const write of [state.insert,state.update,state.addFuel,state.updateFuel,state.success]) expect(write).not.toHaveBeenCalled();
  });
  it("preserva base64 na fila nas quatro operações offline",async()=>{
    state.online=false;
    const {e,f}=setup();
    await e.addExpense("trip",expense);
    await e.updateExpense("trip","e",expense);
    await f.addFueling("trip",fueling);
    await f.updateFueling("trip","f",fueling);
    expect(state.persist).not.toHaveBeenCalled();
    expect(state.queue).toHaveBeenCalledTimes(4);
    for(const type of ["addExpense","updateExpense","addFueling","updateFueling"]) expect(state.queue).toHaveBeenCalledWith(expect.objectContaining({type,payload:expect.objectContaining({receipt_url:receipt})}),"user-1");
  });
  it("não indica sucesso se a gravação do registro falha depois do upload",async()=>{
    state.insert.mockResolvedValue({error:{message:"Falha"}});
    state.confirm.mockRejectedValue(new Error("Falha"));
    state.addFuel.mockRejectedValue(new Error("Falha"));
    state.updateFuel.mockRejectedValue(new Error("Falha"));
    const {e,f}=setup();
    await expect(e.addExpense("trip",expense)).rejects.toThrow();
    await expect(e.updateExpense("trip","e",expense)).rejects.toThrow();
    await expect(f.addFueling("trip",fueling)).rejects.toThrow();
    await expect(f.updateFueling("trip","f",fueling)).rejects.toThrow();
    expect(state.success).not.toHaveBeenCalled();
  });
});
