export const money=(value,code)=>code+' '+(Number(value)/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
export const ref=(type,id)=>({Quote:'Q',Invoice:'INV',Receipt:'R'})[type]+'-'+String(id).padStart(5,'0');
export const salesRef=doc=>doc.kind==='Quote'&&doc.revision_of?ref('Quote',doc.revision_of)+'-R'+doc.revision_no:ref(doc.kind,doc.id);
const legacyBrand={name:'Bradz Trading Enterprises CC',bradz_logo:true,accent:'#bd4505',
  registered:'Reg. No. CC/2015/05865',contact:'Banhof Street, Rehoboth, Hardap Region, Namibia    |    Tel / WhatsApp +264-81-467-1687    |    info.btenamibia@gmail.com'};
export const rateDisclaimer='Prices are per unit. Order value will be confirmed once quantities and specifications are agreed.';
export async function salesPDF(doc,receipt){
  if(!doc.branding&&doc.kind!=='Report'&&doc.quotation_type!=='unit_price'&&!doc.preview&&!['Draft','Approved'].includes(doc.state))return legacySalesPDF(doc,receipt);
  const {PDFDocument,StandardFonts,rgb}=window.PDFLib;
  const pdf=await PDFDocument.create();
  const font=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
  const brand=doc.branding||legacyBrand;
  let logo;
  if(brand.logo){
    const image=Uint8Array.from(atob(brand.logo.split(',')[1]),c=>c.charCodeAt(0));
    logo=brand.logo.startsWith('data:image/png;')?await pdf.embedPng(image):await pdf.embedJpg(image);
  }else if(brand.bradz_logo)logo=await pdf.embedPng(await (await fetch('icons/bradz-letterhead.png')).arrayBuffer());
  const report=doc.kind==='Report',kind=receipt?'Receipt':doc.kind;
  const unit=kind==='Quote'&&doc.quotation_type==='unit_price';
  const preview=!!doc.preview||kind==='Quote'&&['Draft','Approved'].includes(doc.state);
  const number=report?doc.date:receipt?ref(kind,receipt.id):doc.id?salesRef(doc):'DRAFT';
  const heading=report?'SALES REPORT':unit?(doc.pricing_status==='indicative'?'INDICATIVE UNIT PRICE QUOTATION':'UNIT PRICE QUOTATION'):kind==='Quote'?'QUOTATION':kind.toUpperCase();
  const hex=/^#[\da-f]{6}$/i.test(brand.accent||'')?brand.accent:'#12365b';
  const ink=rgb(.09,.09,.09),accent=rgb(...hex.slice(1).match(/../g).map(x=>parseInt(x,16)/255)),muted=rgb(.31,.3,.29),light=rgb(.95,.95,.95);
  pdf.setTitle(heading+' '+number);pdf.setAuthor(brand.name||'Mukorob');
  let p,y;
  // Preserve WinAnsi symbols (m², m³, ®, em dash). Unsupported scripts are reported, not silently replaced.
  function text(x,base,t,size=10,f=font,color=ink,right=false){
    const s=String(t??'');p.drawText(s,{x:right?x-f.widthOfTextAtSize(s,size):x,y:base,size,font:f,color});
  }
  function lines(t,max,size=10,f=font){
    const out=[];
    for(const part of String(t??'').split(/\r?\n/)){
      let current='';
      for(const char of part.replace(/\s+/g,' ')){
        if(f.widthOfTextAtSize(current+char,size)>max){
          const split=current.lastIndexOf(' ');if(split>5){out.push(current.slice(0,split));current=current.slice(split+1);}
          else{out.push(current);current='';}
        }
        current+=char;
      }
      out.push(current);
    }
    return out;
  }
  function header(){
    p=pdf.addPage([595,842]);
    if(logo){const dims=logo.scaleToFit(190,76);p.drawImage(logo,{x:38,y:734+(76-dims.height)/2,width:dims.width,height:dims.height});}
    else{let by=795;for(const line of lines(brand.name,190,13,bold).slice(0,4)){text(38,by,line,13,bold,accent);by-=16;}}
    let yy=791;for(const line of lines(heading,300,unit?16:19,bold)){text(557,yy,line,unit?16:19,bold,accent,true);yy-=19;}
    text(557,yy-2,number,12,bold,ink,true);
    if(preview)text(557,735,'PREVIEW — NOT FOR ISSUE',9,bold,accent,true);
    p.drawRectangle({x:38,y:722,width:519,height:2.7,color:accent});y=695;
  }
  function space(n){if(y-n<83)header();}
  function note(value){for(const line of lines(value,514)){space(15);text(38,y,line);y-=15;}}
  function notes(title,value){if(!value)return;space(38);text(38,y,title,11,bold,accent);y-=17;note(value);y-=5;}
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
    text(557,y,'Date   '+(receipt?.created||doc.issued||doc.created||''),10,bold,ink,true);y-=18;
    if(!receipt)text(557,y,(doc.kind==='Quote'?'Valid through   ':'Due   ')+doc.valid_until,10,font,ink,true);
    for(const line of lines(doc.client+'\n'+doc.contact,304)){space(14);text(38,y,line);y-=14;}
    y-=14;
    if(receipt){
      text(38,y,'Payment received',15,bold,accent);text(557,y,cash(receipt.amount),15,bold,accent,true);y-=30;
      note('Invoice '+ref('Invoice',doc.id));note('Payment reference  '+receipt.reference);
    }else if(unit){
      const cm=doc.commercial||{};
      notes('Delivery terms',cm.delivery);
      note('Currency: '+doc.currency);y-=10;
      function headings(){
        p.drawRectangle({x:38,y:y-8,width:519,height:26,color:light});
        for(const [x,s,right] of [[46,'Product / specification',false],[412,'Unit',true],[550,'Unit rate ('+doc.currency+')',true]])text(x,y,s,10,bold,accent,right);
        y-=26;
      }
      const categories=Array.from(new Set(doc.items.map(i=>i.category||'Products')));
      for(const category of categories){
        const items=doc.items.filter(i=>(i.category||'Products')===category);
        const group=lines(category,514,11,bold);
        const rowParts=i=>lines(i.name+(i.specification?'\n'+i.specification:''),i.thumbnail?235:290);
        const groupHeader=(continued=false)=>{
          for(const part of group){text(38,y,part,11,bold,accent);y-=15;}
          if(continued){text(38,y,'Continued',9,font,muted);y-=13;}
          y-=5;headings();
        };
        const firstHeight=group.length*15+36+Math.max(rowParts(items[0]).length*13,items[0].thumbnail?50:0)+7;
        space(firstHeight);groupHeader();
        for(const item of items){
          const parts=rowParts(item),units=lines(item.unit,65,9),height=Math.max(parts.length*13,units.length*13,item.thumbnail?50:0)+7;
          if(y-height<83){header();groupHeader(true);}
          text(550,y,Number(item.price).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}),10,bold,ink,true);
          units.forEach((u,i)=>text(412,y-i*13,u,9,font,ink,true));
          if(item.thumbnail){
            const data=Uint8Array.from(atob(item.thumbnail.split(',')[1]),c=>c.charCodeAt(0));
            const image=item.thumbnail.startsWith('data:image/png;')?await pdf.embedPng(data):await pdf.embedJpg(data);
            const dims=image.scaleToFit(48,48);p.drawImage(image,{x:46,y:y+9-dims.height,width:dims.width,height:dims.height});
          }
          parts.forEach((part,i)=>text(item.thumbnail?103:46,y-i*13,part));y-=height;
        }
        y-=8;
      }
      space(45);note(rateDisclaimer);y-=10;
      notes('Tax basis',cm.tax_basis);
      notes('Commercial terms',doc.terms);
      notes('Agency disclosure',cm.disclosure);
      notes('Signatory',[cm.signatory,cm.designation].filter(Boolean).join('\n'));
    }else{
      if(doc.source){note('Quotation '+(doc.source_reference||ref('Quote',doc.source)));y-=6;}
      if(doc.rate_source){note('Rate quotation '+(doc.rate_reference||ref('Quote',doc.rate_source)));y-=6;}
      const headings=()=>{
        p.drawRectangle({x:38,y:y-8,width:519,height:26,color:light});
        for(const [x,s] of [[46,'Description'],[323,'Quantity'],[422,'Unit price'],[550,'Amount']])text(x,y,s,10,bold,accent,x!==46);
        y-=26;
      };
      headings();
      for(const item of doc.items){
        const parts=lines(item.name+[item.specification,item.unit].filter(Boolean).map(x=>'\n'+x).join(''),200);
        if(y-parts.length*14<85){header();headings();}
        text(323,y,item.qty,9,font,ink,true);
        text(422,y,Number(item.price).toFixed(2),9,font,ink,true);
        text(550,y,cash(item.amount),9,bold,ink,true);
        for(const part of parts){text(46,y,part);y-=14;}y-=9;
      }
      space(90);
      for(const [key,value] of [['Subtotal',doc.subtotal],['VAT ('+doc.vat+'%)',doc.total-doc.subtotal],['Total',doc.total]]){
        const big=key==='Total';text(300,y,key,big?13:10,bold,accent);text(550,y,cash(value),big?13:10,bold,ink,true);y-=22;
      }
      const cm=doc.commercial||{};
      notes('Delivery terms',cm.delivery);notes('Terms',doc.terms);notes('Agency disclosure',cm.disclosure);
      notes('Signatory',[cm.signatory,cm.designation].filter(Boolean).join('\n'));
    }
  }
  const pages=pdf.getPages();
  pages.forEach((page,i)=>{
    p=page;p.drawRectangle({x:38,y:68,width:519,height:1.2,color:accent});
    text(38,54,(brand.name||'Mukorob').toUpperCase().slice(0,85),8.5,bold);
    text(557,54,number+'    /    '+(i+1)+' of '+pages.length,8,bold,muted,true);
    let fy=42;
    for(const line of lines([brand.registered,brand.contact].filter(Boolean).join(' | '),514,7.7).slice(0,4)){text(38,fy,line,7.7,font,muted);fy-=10;}
  });
  return {bytes:await pdf.save(),name:(preview?'PREVIEW-':'')+(report?'Sales '+number:number)+'.pdf'};
}

async function legacySalesPDF(doc,receipt){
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
