export const money=(value,code)=>code+' '+(Number(value)/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
export const ref=(type,id)=>({Quote:'Q',Invoice:'INV',Receipt:'R'})[type]+'-'+String(id).padStart(5,'0');
export async function salesPDF(doc,receipt){
  const {PDFDocument,StandardFonts,rgb}=window.PDFLib;
  const pdf=await PDFDocument.create();
  const font=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
  const logo=await pdf.embedPng(await (await fetch('icons/bradz-letterhead.png')).arrayBuffer());
  const report=doc.kind==='Report',kind=receipt?'Receipt':doc.kind,number=report?doc.date:ref(kind,receipt?.id||doc.id);
  const ink=rgb(.09,.09,.09),accent=rgb(.74,.27,.02),muted=rgb(.31,.3,.29),light=rgb(1,.945,.88),orange=rgb(1,.47,.065);
  pdf.setTitle(kind+' '+number);pdf.setAuthor('Bradz Trading Enterprises CC');
  let p,y;
  function text(x,base,t,size=10,f=font,color=ink,right=false){
    const s=String(t);p.drawText(s,{x:right?x-f.widthOfTextAtSize(s,size):x,y:base,size,font:f,color});
  }
  function header(){
    p=pdf.addPage([595,842]);p.drawImage(logo,{x:36,y:734,width:204,height:204*380/961});
    text(557,784,report?'SALES REPORT':kind==='Quote'?'QUOTATION':kind.toUpperCase(),19,bold,accent,true);
    text(557,759,number,12,bold,ink,true);
    p.drawRectangle({x:38,y:722,width:519,height:2.7,color:orange});
    y=695;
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
  if(report){
    text(38,y,'Invoicing and payments',15,bold);y-=24;
    note('Totals by currency for issued invoices and recorded payments.');y-=26;
    for(const r of doc.rows){
      space(158);text(38,y,r.currency+'  /  '+r.invoices+(Number(r.invoices)===1?' invoice':' invoices'),12,bold,accent);y-=26;
      for(const key of ['Billed','Paid','Outstanding','Overdue']){
        text(38,y,key);text(550,y,money(r[key.toLowerCase()],r.currency),11,bold,ink,true);y-=22;
      }y-=15;
    }
  }else{
  text(38,y,receipt?'RECEIVED FROM':'CUSTOMER',9,bold,accent);
  text(557,y,'Date   '+(receipt?.created||doc.issued),10,bold,ink,true);y-=18;
  if(!receipt)text(557,y,(doc.kind==='Quote'?'Valid through   ':'Due   ')+doc.valid_until,10,font,ink,true);
  for(const line of lines(doc.client+'\n'+doc.contact,304)){text(38,y,line);y-=14;}
  y-=14;
  if(receipt){
    text(38,y,'Payment received',15,bold,accent);text(557,y,cash(receipt.amount),15,bold,accent,true);y-=30;
    note('Invoice '+ref('Invoice',doc.id));note('Payment reference  '+receipt.reference);
  }else{
    if(doc.source){note('Quotation '+ref('Quote',doc.source));y-=6;}
    const headings=()=>{
      p.drawRectangle({x:38,y:y-8,width:519,height:26,color:light});
      for(const [x,s] of [[46,'Description'],[323,'Quantity'],[422,'Unit price'],[550,'Amount']])text(x,y,s,10,bold,accent,x!==46);
      y-=26;
    };
    headings();
    for(const item of doc.items){
      const parts=lines(item.name,200);
      if(y-parts.length*14<70){header();headings();}
      text(323,y,item.qty,9,font,ink,true);
      text(422,y,item.price.toFixed(2),9,font,ink,true);
      text(550,y,cash(item.amount),9,bold,ink,true);
      for(const part of parts){text(46,y,part);y-=14;}y-=9;
    }
    space(90);
    for(const [key,value] of [['Subtotal',doc.subtotal],['VAT ('+doc.vat+'%)',doc.total-doc.subtotal],['Total',doc.total]]){
      const big=key==='Total';text(300,y,key,big?13:10,bold,accent);text(550,y,cash(value),big?13:10,bold,ink,true);y-=22;
    }
    if(doc.terms){space(45);text(38,y,'Terms',11,bold,accent);y-=19;note(doc.terms);}
  }
  }
  const pages=pdf.getPages();
  pages.forEach((page,i)=>{
    p=page;p.drawRectangle({x:38,y:58,width:519,height:1.2,color:orange});
    text(38,41,'BRADZ TRADING ENTERPRISES CC   |   Reg. No. CC/2015/05865',8.5,bold);
    text(557,41,number+'    /    '+(i+1)+' of '+pages.length,8,bold,muted,true);
    text(38,26,'Banhof Street, Rehoboth, Hardap Region, Namibia    |    Tel / WhatsApp +264-81-467-1687    |    info.btenamibia@gmail.com',8.2,font,muted);
  });
  return {bytes:await pdf.save(),name:(report?'Bradz sales '+number:number)+'.pdf'};
}
