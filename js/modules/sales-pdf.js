export const money=(value,code)=>code+' '+(Number(value)/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
export const ref=(type,id)=>({Quote:'Q',Invoice:'INV',Receipt:'R'})[type]+'-'+String(id).padStart(5,'0');
export async function salesPDF(doc,receipt){
  const {PDFDocument,StandardFonts,rgb}=window.PDFLib;
  const pdf=await PDFDocument.create();
  const font=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
  const logo=await pdf.embedPng(await (await fetch('icons/launcher-blue-192.png')).arrayBuffer());
  const kind=receipt?'Receipt':doc.kind,number=ref(kind,receipt?.id||doc.id);
  const navy=rgb(.04,.14,.27),blue=rgb(.02,.32,.65),muted=rgb(.30,.39,.5),light=rgb(.92,.95,.99);
  pdf.setTitle(kind+' '+number);pdf.setAuthor('Bradz Trading Enterprises CC');
  let p,y;
  function text(x,base,t,size=10,f=font,color=navy,right=false){
    const s=String(t);p.drawText(s,{x:right?x-f.widthOfTextAtSize(s,size):x,y:base,size,font:f,color});
  }
  function header(){
    p=pdf.addPage([595,842]);p.drawImage(logo,{x:38,y:753,width:51,height:51});
    text(100,785,'Bradz Trading Enterprises CC',15,bold);
    text(100,768,'CC/2015/05865  |  Banhof Street, Rehoboth, Namibia',9,font,muted);
    text(100,754,'+264-81-467-1687  |  info.btenamibia@gmail.com',9,font,muted);
    text(557,784,kind==='Quote'?'QUOTATION':kind.toUpperCase(),16,bold,blue,true);
    text(557,763,number,12,bold,navy,true);
    p.drawRectangle({x:38,y:737,width:519,height:2,color:blue});
    y=712;
  }
  function lines(t,max,size=10){
    const out=[];
    for(const part of t.split(/\r?\n/)){
      let row='';
      for(const char of part.replace(/\s+/g,' ')){
        if(font.widthOfTextAtSize(row+char,size)>max){
          const split=row.lastIndexOf(' ');if(split>5){out.push(row.slice(0,split));row=row.slice(split+1);}
          else{out.push(row);row='';}
        }
        row+=char;
      }
      out.push(row);
    }
    return out;
  }
  function space(n){if(y-n<65)header();}
  function note(value){for(const line of lines(value,514)){space(15);text(38,y,line);y-=15;}}
  const cash=v=>money(v,doc.currency);
  header();
  text(38,y,receipt?'RECEIVED FROM':'CUSTOMER',9,bold,blue);
  text(557,y,'Date   '+(receipt?.created||doc.issued),10,bold,navy,true);y-=18;
  if(!receipt)text(557,y,(doc.kind==='Quote'?'Valid through   ':'Due   ')+doc.valid_until,10,font,navy,true);
  for(const line of lines(doc.client+'\n'+doc.contact,304)){text(38,y,line);y-=14;}
  y-=14;
  if(receipt){
    text(38,y,'Payment received',15,bold,blue);text(557,y,cash(receipt.amount),15,bold,blue,true);y-=30;
    note('Invoice '+ref('Invoice',doc.id));note('Payment reference  '+receipt.reference);
  }else{
    if(doc.source){note('Quotation '+ref('Quote',doc.source));y-=6;}
    const headings=()=>{
      p.drawRectangle({x:38,y:y-8,width:519,height:26,color:light});
      for(const [x,s] of [[46,'Description'],[323,'Quantity'],[422,'Unit price'],[550,'Amount']])text(x,y,s,10,bold,blue,x!==46);
      y-=26;
    };
    headings();
    for(const item of doc.items){
      const parts=lines(item.name,200);
      if(y-parts.length*14<70){header();headings();}
      text(323,y,item.qty,9,font,navy,true);
      text(422,y,item.price.toFixed(2),9,font,navy,true);
      text(550,y,cash(item.amount),9,bold,navy,true);
      for(const part of parts){text(46,y,part);y-=14;}y-=9;
    }
    space(90);
    for(const [key,value] of [['Subtotal',doc.subtotal],['VAT ('+doc.vat+'%)',doc.total-doc.subtotal],['Total',doc.total]]){
      const big=key==='Total';text(300,y,key,big?13:10,bold,blue);text(550,y,cash(value),big?13:10,bold,navy,true);y-=22;
    }
    if(doc.terms){space(45);text(38,y,'Terms',11,bold,blue);y-=19;note(doc.terms);}
  }
  const pages=pdf.getPages();
  pages.forEach((page,i)=>{p=page;text(38,35,number+'   /   Bradz Trading Enterprises CC',9,font,muted);text(557,35,(i+1)+' / '+pages.length,9,font,muted,true);});
  return {bytes:await pdf.save(),name:number+'.pdf'};
}
