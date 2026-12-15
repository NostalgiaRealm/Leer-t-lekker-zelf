import {makePdf} from './pdf.js';

const labels={
  nl:['Afdrukvoorbeeld','Afdrukken','Opslaan als PDF','Afdrukken mislukt. Probeer het opnieuw of sla een PDF op.'],
  en:['Print preview','Print','Save as PDF','Printing failed. Try again or save a PDF.'],
  es:['Vista previa','Imprimir','Guardar como PDF','No se pudo imprimir. Vuelve a intentarlo o guarda un PDF.'],
  it:['Anteprima di stampa','Stampa','Salva come PDF','Stampa non riuscita. Riprova o salva un PDF.'],
  ru:['Предпросмотр','Печать','Сохранить в PDF','Ошибка печати. Повторите попытку или сохраните PDF.'],
  el:['Προεπισκόπηση','Εκτύπωση','Αποθήκευση PDF','Η εκτύπωση απέτυχε. Δοκιμάστε ξανά ή αποθηκεύστε το PDF.'],
  pl:['Podgląd wydruku','Drukuj','Zapisz jako PDF','Błąd wydruku. Spróbuj ponownie lub zapisz PDF.'],
  'pt-PT':['Pré-visualizar','Imprimir','Guardar como PDF','A impressão falhou. Tente novamente ou guarde um PDF.'],
  'pt-BR':['Visualizar impressão','Imprimir','Salvar como PDF','Falha na impressão. Tente novamente ou salve um PDF.']
};
const $=id=>document.getElementById(id);
function sheet(w,h){
  const c=document.createElement('canvas');
  c.width=w;c.height=h;c.classList.toggle('wide',w>h);
  return c;
}
function rendered({w,h,rgba}){
  const c=sheet(w,h);
  c.getContext('2d',{alpha:false}).putImageData(new ImageData(new Uint8ClampedArray(rgba.buffer,rgba.byteOffset,w*h*4),w,h),0,0);
  return c;
}
function download(data,name){
  const href=URL.createObjectURL(new Blob([data],{type:'application/pdf'}));
  const link=document.createElement('a');
  link.href=href;link.download=name;
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(href),60000);
}
export function printer({profile,t,signal,source,overlay,freeze,acknowledge}){
  const [title,print,save,fail]=labels[profile.language]||labels.en;
  const dialog=$('printPreview'),proofs=$('proofs'),output=$('printPages'),status=$('printStatus');
  const button=$('print'),send=$('sendPrint'),pdf=$('savePdf'),close=$('closePrint');
  const file='Learning-Land-'+profile.language+'-'+String(profile.issue).replace(/[^a-zA-Z0-9-]/g,'')+'.pdf';
  const desktop=window.learningLandDesktop;
  const on=(target,event,fn,capture=false)=>target.addEventListener(event,fn,{signal,capture});
  let incoming=null,openJob=null,automatic=false,busy=false;
  const queue=[];
  button.title=print;button.setAttribute('aria-label',print);button.disabled=true;
  close.title=t.close;close.setAttribute('aria-label',t.close);
  pdf.textContent=save;send.textContent=print;
  send.hidden=!desktop?.print && typeof window.print!=='function';
  function screen(){
    const {width:w,height:h}=source,c=sheet(w,h),ctx=c.getContext('2d',{alpha:false});
    ctx.drawImage(source,0,0);
    overlay(ctx,{x:0,y:0,sw:w,sh:h});
    return c;
  }
  function show(pages,native=false){
    if(!pages.length){if(native)acknowledge();return;}
    if(openJob){queue.push([pages,native]);return;}
    openJob={pages,native};
    freeze(true);
    output.replaceChildren(...pages);
    $('printTitle').textContent=title+(pages.length>1?' ('+pages.length+')':'');
    status.textContent='';
    for(const page of pages){
      const scale=Math.min(1,1100/Math.max(page.width,page.height));
      const proof=sheet(Math.round(page.width*scale),Math.round(page.height*scale));
      const ctx=proof.getContext('2d');
      ctx.imageSmoothingQuality='high';
      ctx.drawImage(page,0,0,proof.width,proof.height);
      proofs.append(proof);
    }
    dialog.showModal();proofs.scrollTop=0;
  }
  function clear(){
    dialog.close();
    for(const canvas of [...output.children,...proofs.children])canvas.width=canvas.height=0;
    output.replaceChildren();proofs.replaceChildren();
    openJob=null;automatic=false;
  }
  function dismiss(){
    if(!openJob||busy)return;
    const native=openJob.native;
    clear();
    if(queue.length)show(...queue.shift());
    else {freeze(false);$('screen').focus({preventScroll:true});}
    if(native)acknowledge();
  }
  async function run(printing){
    if(!openJob||busy||signal.aborted)return;
    busy=send.disabled=pdf.disabled=close.disabled=true;
    const job=openJob;
    status.textContent='';
    try{
      if(printing && !desktop?.print)window.print();
      else {
        const data=await (job.data??=makePdf(job.pages));
        if(signal.aborted||openJob!==job)return;
        if(!desktop?.savePdf)download(data,file);
        else {
          const result=await (printing?desktop.print(data,file,job.pages[0].width>job.pages[0].height):desktop.savePdf(data,file));
          if(result?.status==='error')throw Error('Print service failed');
        }
      }
    }catch{
      if(!signal.aborted){status.textContent=fail;delete job.data;}
    }finally{
      if(!signal.aborted)busy=send.disabled=pdf.disabled=close.disabled=false;
    }
  }
  function current(){
    if(!button.disabled && !openJob && !$('message').open)show([screen()]);
  }
  on(button,'click',current);
  on(window,'keydown',e=>{
    if((e.ctrlKey||e.metaKey) && !e.shiftKey && !e.altKey && e.code==='KeyP'){
      e.stopImmediatePropagation();e.preventDefault();
      if(!e.repeat){if(openJob)run(true);else current();}
    }
  },true);
  on(window,'beforeprint',()=>{
    if(!openJob && !button.disabled){output.replaceChildren(screen());automatic=true;}
  });
  on(window,'afterprint',()=>{if(automatic && !openJob)clear();});
  on(dialog,'cancel',e=>{e.preventDefault();dismiss();});
  on(close,'click',dismiss);
  on(send,'click',()=>run(true));
  on(pdf,'click',()=>run(false));
  send.disabled=pdf.disabled=close.disabled=false;
  signal.addEventListener('abort',()=>{incoming=null;queue.length=0;button.disabled=true;clear();},{once:true});
  return {
    ready(){button.disabled=false;},
    message(msg){
      if(msg.op==='start')incoming=[];
      else if(msg.op==='abort')incoming=null;
      else if(msg.op==='end'){
        const pages=incoming;
        incoming=null;
        if(pages?.length)show(pages,true);
        else acknowledge();
      }else if(msg.rgba){
        const page=rendered(msg);
        if(incoming)incoming.push(page);else show([page]);
      }
    }
  };
}
