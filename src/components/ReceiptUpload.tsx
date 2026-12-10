import { useEffect, useLayoutEffect, useMemo, useState, useRef } from "react";
import { useAuth } from "@/context/auth-context";
import { compressImage } from "@/lib/imageCompression";
import { toast } from "@/hooks/use-toast";
import { loadReceipt } from "@/lib/receiptStorage";
import { FontAwesomeIcon, iconCamera, iconLoader2, iconX } from "@/lib/icons";

interface ReceiptUploadProps {
  value?: string;
  onChange: (url: string | undefined) => void;
  onBusyChange?: (busy: boolean) => void;
  disabled?: boolean;
}

export function ReceiptUpload({value,onChange,onBusyChange,disabled}: Readonly<ReceiptUploadProps>) {
  const {user} = useAuth();
  const owner = user?.id;
  const [uploading,setUploading] = useState(false);
  const [preview,setPreview] = useState<{request: {owner:string; value:string; retry:number}; src?:string} | null>(null);
  const [retry,setRetry] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const scopeRef = useRef<AbortController | null>(null);
  const alive = useRef(false);
  const request = useMemo(() => owner && value ? {owner,value,retry} : null,[owner,value,retry]);
  useLayoutEffect(() => {
    alive.current=true;
    return () => {alive.current=false;};
  },[]);
  useLayoutEffect(() => {
    const scope=new AbortController();
    scopeRef.current=scope;
    return () => {scope.abort();scopeRef.current=null;};
  },[owner]);
  useEffect(() => {
    if(!request) return;
    let active=true;
    let revoke: (()=>void)|undefined;
    loadReceipt(request.value,request.owner).then(result=>{
      if(!active){result.revoke();return;}
      revoke=result.revoke;
      setPreview({request,src:result.src});
    }).catch(()=>{if(active)setPreview({request});});
    return ()=>{active=false;revoke?.();};
  },[request]);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file=e.target.files?.[0];
    const scope=scopeRef.current;
    if(!file || !owner || !scope || scope.signal.aborted || uploading || disabled) return;
    if(file.size>5*1024*1024){toast({title:"Imagem muito grande",description:"Máximo 5MB.",variant:"destructive"});return;}
    setUploading(true);
    onBusyChange?.(true);
    try {
      const compressed=await compressImage(file);
      const data=await new Promise<string>((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>typeof reader.result==="string"?resolve(reader.result):reject(new Error("Imagem inválida"));
        reader.onerror=()=>reject(new Error("Não foi possível ler a imagem."));
        reader.onabort=()=>reject(new Error("Leitura interrompida."));
        reader.readAsDataURL(compressed);
      });
      if(alive.current && !scope.signal.aborted){
        onChange(data);
        toast({title:"Comprovante selecionado",description:"Salve o registro para confirmar o anexo."});
      }
    } catch {
      if(alive.current && !scope.signal.aborted)toast({title:"Não foi possível anexar a imagem",description:"Tente selecionar novamente.",variant:"destructive"});
    } finally {
      if(alive.current){setUploading(false);onBusyChange?.(false);}
      if(fileRef.current)fileRef.current.value="";
    }
  };
  const currentPreview=preview?.request===request?preview:null;
  const visible=currentPreview?.src;
  const failed=Boolean(value && (!owner || (currentPreview && !visible)));
  return (
    <div className="space-y-2">
      <input ref={fileRef} type="file" accept="image/*" className="hidden" disabled={disabled||uploading} onChange={handleUpload}/>
      {value ? <div className="relative inline-block">
        {visible ? <img src={visible} alt="Recibo" className="w-20 h-20 rounded-lg object-cover border border-border"/> :
          <output className="block text-xs text-muted-foreground">{failed?"Comprovante indisponível.":"Carregando comprovante..."}</output>}
        {failed && <button type="button" disabled={disabled} onClick={()=>setRetry(n=>n+1)} className="text-xs underline">Tentar novamente</button>}
        <button type="button" aria-label="Remover comprovante" disabled={disabled||uploading} onClick={()=>onChange(undefined)}
          className="absolute -top-2 -right-2 w-5 h-5 rounded-full bg-expense flex items-center justify-center">
          <FontAwesomeIcon icon={iconX} className="w-3 h-3 text-expense-foreground"/>
        </button>
      </div> : <button type="button" onClick={()=>fileRef.current?.click()} disabled={disabled||uploading}
        className="flex items-center gap-2 px-3 py-2 rounded-lg border border-dashed border-border text-muted-foreground hover:text-foreground hover:border-primary/50 transition-colors text-xs">
        <FontAwesomeIcon icon={uploading?iconLoader2:iconCamera} className={uploading?"w-4 h-4 animate-spin":"w-4 h-4"}/>
        {uploading?"Preparando...":"Anexar Recibo (Opcional)"}
      </button>}
    </div>
  );
}
