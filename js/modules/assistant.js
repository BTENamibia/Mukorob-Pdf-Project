import {actions} from './ai-actions.js';
import {A,panel,el,field} from './suite.js';
import {pagesOf} from './documents.js';
import {classify,analyse,difference} from './local-analysis.mjs';
function assistant(){
  if(!A.requirePermission('open'))return;
  const ui=panel('Mukorob AI','Local document analysis');
  const {btn,page,nav,body,run,ensure,status,d}=ui;
  const original=A.state.pdfDoc;
  if(!original){
    page('Open','Choose a PDF to analyse');
    el(body,'p','Find relevant passages, summarise a document, check dates and compare two PDFs. Analysis runs locally. Scans need a searchable OCR layer.');
    const f=field(body,'PDF document','','file');f.accept='.pdf';
    f.onchange=()=>run(async()=>{
      if(!f.files[0])return;
      await A.openFile(f.files[0]);ensure();d.close();if(A.state.pdfDoc)assistant();
    });
    return;
  }
  let range='all';
  function view(mode){
    page(mode,mode==='Ask'?'Ask about this PDF':mode==='Summary'?'Key passages':mode==='Details'?'Amounts, dates and time periods':mode==='Clauses'?'Clauses to review':'Compare text');
    el(body,'p','On-device analysis uses the PDF text layer. Review each result against the original. No upload or model training.','muted');
    const pages=field(body,'Pages',range);pages.onchange=()=>{range=pages.value;};
    const input=mode==='Ask'?field(body,'Question'):mode==='Compare'?field(body,'Second PDF','','file'):null;
    if(mode==='Ask')input.placeholder='When is payment due?';
    if(mode==='Compare'){input.accept='.pdf';el(body,'p','Compares text lines in the same page range. Formatting, images and moved lines are ignored.','muted');}
    if(mode==='Clauses')el(body,'p','English keyword matches only. Ask a qualified professional to review the agreement.','muted');
    const action=btn(body,mode==='Ask'?'Find answers':mode==='Compare'?'Compare PDFs':'Analyse PDF',async()=>{
      if(input&&mode==='Ask'&&!input.value.trim())throw Error('Enter a question.');
      if(A.state.pdfDoc!==original)throw Error('Open the assistant again for the new document.');
      results.replaceChildren();
      const source=await pagesOf(original,pages.value);ensure();let rows;
      if(mode==='Compare'){
        const f=input.files[0];if(!f)throw Error('Choose a second PDF.');
        const other=await pdfjsLib.getDocument({data:await f.arrayBuffer()}).promise;
        try{rows=difference(source,await pagesOf(other,pages.value));}finally{await other.destroy();}
      }else rows=analyse(source,mode,input?.value);
      ensure();if(A.state.pdfDoc!==original)throw Error('Document changed.');
      el(results,'h4','Suggested document type · '+classify(source.map(p=>p.text).join('\n')));
      if(!rows.length)el(results,'p',mode==='Compare'?'No text differences found.':'No matching passage found. Try different words or pages.');
      if(rows.length>100)el(results,'p','Showing the first 100 of '+rows.length+' differences.');
      for(const r of rows.slice(0,100)){
        const card=el(results,'article');
        el(card,'small',[r.value,'Page '+r.page].filter(Boolean).join(' · '));el(card,'p',r.text);
        if(r.value!=='Only in second PDF')btn(card,'Go to page '+r.page,()=>{d.close();A.state.pageEls[r.page-1]?.wrap.scrollIntoView({block:'start'});});
      }
      status.textContent=mode==='Ask'?'Closest source passages · check the cited pages.':'';
    },'primary');
    if(mode==='Ask')input.onkeydown=e=>{if(e.key==='Enter')action.click();};
    const results=el(body,'div');
  }
  for(const label of ['Ask','Summary','Details','Clauses','Compare'])btn(nav,label,()=>view(label));
  btn(nav,'Workspace',()=>actions(ui,original,pagesOf,range));
  view('Ask');
}
A.$('#homeAI').onclick=assistant;
A.$('#toolAI').onclick=()=>{A.$('#toolsMenu').hidden=true;assistant();};
