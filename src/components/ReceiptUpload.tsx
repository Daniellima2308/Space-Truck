import { useEffect, useState, useRef } from "react";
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

export function ReceiptUpload({value,onChange,onBusyChange,disabled}: ReceiptUploadProps) {
  const {user} = useAuth();
  const owner = user?.id;
  const [uploading,setUploading] = useState(false);
  const [preview,setPreview] = useState<{owner:string; value:string; src:string} | null>(null);
  const [failed,setFailed] = useState(false);
  const [retry,setRetry] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const currentOwner = useRef(owner);
  currentOwner.current = owner;
  const alive = useRef(true);
  useEffect(() => { alive.current=true; return () => {alive.current=false;}; },[]);
  useEffect(() => {
    setPreview(null);
    setFailed(false);
    if(!value || !owner) return;
    let active=true;
    let revoke: (()=>void)|undefined;
    loadReceipt(value,owner).then(result=>{
      if(!active){result.revoke();return;}
      revoke=result.revoke;
      setPreview({owner,value,src:result.src});
    }).catch(()=>{if(active)setFailed(true);});
    return ()=>{active=false;revoke?.();};
  },[value,owner,retry]);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file=e.target.files?.[0];
    if(!file || !owner || uploading || disabled) return;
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
      if(alive.current && currentOwner.current===owner){
        onChange(data);
        toast({title:"Comprovante selecionado",description:"Salve o registro para confirmar o anexo."});
      }
    } catch {
      if(alive.current && currentOwner.current===owner)toast({title:"Não foi possível anexar a imagem",description:"Tente selecionar novamente.",variant:"destructive"});
    } finally {
      if(alive.current){setUploading(false);onBusyChange?.(false);}
      if(fileRef.current)fileRef.current.value="";
    }
  };
  const visible=preview?.owner===owner && preview?.value===value ? preview.src : undefined;
  return (
    <div className="space-y-2">
      <input ref={fileRef} type="file" accept="image/*" className="hidden" disabled={disabled||uploading} onChange={handleUpload}/>
      {value ? <div className="relative inline-block">
        {visible ? <img src={visible} alt="Recibo" className="w-20 h-20 rounded-lg object-cover border border-border"/> :
          <div className="text-xs text-muted-foreground" role="status">{failed?"Comprovante indisponível.":"Carregando comprovante..."}</div>}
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
