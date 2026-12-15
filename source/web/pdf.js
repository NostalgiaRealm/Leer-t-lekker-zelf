// Portable A4 PDF made from the same unscaled RGB pixels as the print preview.
// One lossless image per page. No page text, names, links or user identifiers.
const ascii=new TextEncoder();
async function pixels(canvas){
  const {width:w,height:h}=canvas;
  const rgb=new Uint8Array(3*w*h),ctx=canvas.getContext('2d');
  // Bound transient readback memory even for 300 dpi GDI pages.
  for(let row=0;row<h;row+=96){
    const rgba=ctx.getImageData(0,row,w,Math.min(96,h-row)).data;
    for(let i=0,o=3*w*row;i<rgba.length;i+=4){
      rgb[o++]=rgba[i];rgb[o++]=rgba[i+1];rgb[o++]=rgba[i+2];
    }
  }
  if(typeof CompressionStream==='undefined') return {bytes:rgb,filter:''};
  const stream=new Blob([rgb]).stream().pipeThrough(new CompressionStream('deflate'));
  return {bytes:new Uint8Array(await new Response(stream).arrayBuffer()),filter:' /Filter /FlateDecode'};
}
export async function makePdf(pages){
  if(!pages.length) throw Error('Empty print job');
  const chunks=[],offsets=[0];
  let length=0;
  function put(value){
    const bytes=typeof value==='string'?ascii.encode(value):value;
    chunks.push(bytes);length+=bytes.length;
  }
  function object(id,body,stream){
    offsets[id]=length;
    put(id+' 0 obj\n<< '+body);
    if(stream){
      put(' /Length '+stream.length+' >>\nstream\n');
      put(stream);put('\nendstream');
    }else put(' >>');
    put('\nendobj\n');
  }
  put('%PDF-1.4\n%');put(new Uint8Array([226,227,207,211,10]));
  object(1,'/Type /Catalog /Pages 2 0 R');
  object(2,'/Type /Pages /Count '+pages.length+' /Kids ['+pages.map((_,i)=>(3+3*i)+' 0 R').join(' ')+']');
  for(const [i,page] of pages.entries()){
    const n=3+i*3,{width:w,height:h}=page;
    const [pw,ph]=w>h?[842,595]:[595,842];
    const scale=Math.min((pw-60)/w,(ph-60)/h),width=w*scale,height=h*scale;
    const matrix=[width,0,0,height,(pw-width)/2,(ph-height)/2].map(x=>x.toFixed(5)).join(' ');
    const {bytes,filter}=await pixels(page);
    object(n,'/Type /Page /Parent 2 0 R /MediaBox [0 0 '+pw+' '+ph+'] /Resources << /XObject << /Im '+(n+1)+' 0 R >> >> /Contents '+(n+2)+' 0 R');
    object(n+1,'/Type /XObject /Subtype /Image /Width '+w+' /Height '+h+' /ColorSpace /DeviceRGB /BitsPerComponent 8'+filter,bytes);
    object(n+2,'',ascii.encode('q\n'+matrix+' cm\n/Im Do\nQ'));
  }
  const start=length;
  put('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');
  for(const pos of offsets.slice(1))put(String(pos).padStart(10,'0')+' 00000 n \n');
  put('trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n');
  const pdf=new Uint8Array(length);
  let i=0;
  for(const chunk of chunks){pdf.set(chunk,i);i+=chunk.length;}
  return pdf;
}
