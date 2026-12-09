import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state=vi.hoisted(()=>({
  owner:"user-1" as string|null,
  compress:vi.fn(),
  load:vi.fn(),
  toast:vi.fn(),
}));
vi.mock("@/context/auth-context",()=>({useAuth:()=>({user:state.owner?{id:state.owner}:null})}));
vi.mock("@/lib/imageCompression",()=>({compressImage:state.compress}));
vi.mock("@/lib/receiptStorage",()=>({loadReceipt:state.load}));
vi.mock("@/hooks/use-toast",()=>({toast:state.toast}));

import { ReceiptUpload } from "@/components/ReceiptUpload";

function selectFile(container: HTMLElement, size=3) {
  const input=container.querySelector("input")!;
  fireEvent.change(input,{target:{files:[new File([new Uint8Array(size)],"receipt.jpg",{type:"image/jpeg"})]}});
}

describe("anexo de comprovante",()=>{
  beforeEach(()=>{
    state.owner="user-1";
    state.compress.mockReset().mockResolvedValue(new Blob(["abc"],{type:"image/jpeg"}));
    state.load.mockReset();
    state.toast.mockReset();
  });
  afterEach(cleanup);

  it("prepara base64 local e sinaliza ocupação até concluir",async()=>{
    const change=vi.fn(),busy=vi.fn();
    const view=render(<ReceiptUpload onChange={change} onBusyChange={busy}/>);
    selectFile(view.container);
    expect(busy).toHaveBeenCalledWith(true);
    await waitFor(()=>expect(change).toHaveBeenCalledWith("data:image/jpeg;base64,YWJj"));
    expect(busy).toHaveBeenLastCalledWith(false);
    expect(state.load).not.toHaveBeenCalled();
  });

  it("rejeita arquivo acima de 5 MB sem comprimir",()=>{
    const change=vi.fn();
    const view=render(<ReceiptUpload onChange={change}/>);
    selectFile(view.container,5*1024*1024+1);
    expect(state.compress).not.toHaveBeenCalled();
    expect(change).not.toHaveBeenCalled();
    expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({variant:"destructive"}));
  });

  it("mantém o anexo anterior ao falhar a preparação",async()=>{
    state.compress.mockRejectedValueOnce(new Error("Falha"));
    const change=vi.fn(),busy=vi.fn();
    const view=render(<ReceiptUpload onChange={change} onBusyChange={busy}/>);
    selectFile(view.container);
    await waitFor(()=>expect(busy).toHaveBeenLastCalledWith(false));
    expect(change).not.toHaveBeenCalled();
    expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({variant:"destructive"}));
  });

  it("descarta uma captura iniciada antes da troca de conta",async()=>{
    let finish!: (blob:Blob)=>void;
    state.compress.mockReturnValueOnce(new Promise<Blob>(resolve=>{finish=resolve;}));
    const change=vi.fn(),busy=vi.fn();
    const view=render(<ReceiptUpload onChange={change} onBusyChange={busy}/>);
    selectFile(view.container);
    state.owner="user-2";
    view.rerender(<ReceiptUpload onChange={change} onBusyChange={busy}/>);
    await act(async()=>{finish(new Blob(["abc"],{type:"image/jpeg"}));});
    await waitFor(()=>expect(busy).toHaveBeenLastCalledWith(false));
    expect(change).not.toHaveBeenCalled();
  });

  it("carrega imagem autenticada, revoga a anterior e permite remover",async()=>{
    const revoke=vi.fn(),change=vi.fn();
    state.load.mockResolvedValueOnce({src:"blob:one",revoke});
    const view=render(<ReceiptUpload value="user-1/one.jpg" onChange={change}/>);
    await waitFor(()=>expect(screen.getByAltText("Recibo")).toHaveAttribute("src","blob:one"));
    expect(state.load).toHaveBeenCalledWith("user-1/one.jpg","user-1");
    state.load.mockResolvedValueOnce({src:"blob:two",revoke:vi.fn()});
    view.rerender(<ReceiptUpload value="user-1/two.jpg" onChange={change}/>);
    await waitFor(()=>expect(screen.getByAltText("Recibo")).toHaveAttribute("src","blob:two"));
    expect(revoke).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button",{name:"Remover comprovante"}));
    expect(change).toHaveBeenCalledWith(undefined);
  });

  it("descarta download atrasado após trocar de conta",async()=>{
    let finish!: (result:{src:string;revoke:()=>void})=>void;
    const revoke=vi.fn();
    state.load.mockReturnValueOnce(new Promise(resolve=>{finish=resolve;})).mockRejectedValueOnce(new Error("Acesso negado"));
    const change=vi.fn();
    const view=render(<ReceiptUpload value="user-1/one.jpg" onChange={change}/>);
    state.owner="user-2";
    view.rerender(<ReceiptUpload value="user-1/one.jpg" onChange={change}/>);
    await act(async()=>{finish({src:"blob:private",revoke});});
    expect(revoke).toHaveBeenCalledTimes(1);
    expect(screen.queryByAltText("Recibo")).toBeNull();
    await waitFor(()=>expect(screen.getByText("Comprovante indisponível.")).toBeInTheDocument());
  });

  it("permite tentar de novo sem exibir a URL remota diretamente",async()=>{
    state.load.mockRejectedValueOnce(new Error("Offline")).mockResolvedValueOnce({src:"blob:retry",revoke:vi.fn()});
    render(<ReceiptUpload value="user-1/one.jpg" onChange={vi.fn()}/>);
    await waitFor(()=>expect(screen.getByText("Comprovante indisponível.")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button",{name:"Tentar novamente"}));
    await waitFor(()=>expect(screen.getByAltText("Recibo")).toHaveAttribute("src","blob:retry"));
    expect(state.load).toHaveBeenCalledTimes(2);
  });

  it("desabilita a seleção durante gravação externa",()=>{
    render(<ReceiptUpload disabled onChange={vi.fn()}/>);
    expect(screen.getByRole("button",{name:"Anexar Recibo (Opcional)"})).toBeDisabled();
  });
});
