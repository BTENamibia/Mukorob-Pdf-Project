// Local, extractive analysis. Fit label centroids to synthetic examples only.
// Queries are ranked against the current PDF with BM25 and limited English aliases.
const stop=new Set('what is which who will how must should could tell me show my by to if you do when where were was in and or for the an that there this of it not under has can shall are have from with about does a on be please much'.split(' '));
const tokens=s=>(s.toLowerCase().match(/[\p{L}\p{N}]+/gu)||[]).filter(t=>!stop.has(t)).map(t=>t.replace(/(?<=\w{4})s$/,''));
const labels={
 'Invoice':['Invoice number payment balance due account','Tax invoice billed amount payable VAT subtotal','Invoice reference outstanding charges total'],
 'Quotation':['Quotation estimate quoted rates validity','Quote offer unit price terms quotation valid until','Quotation customer price estimate'],
 'Agreement':['Agreement between parties obligations confidentiality','Contract shall terminate liability signatures governing law','Signed agreement indemnity termination clause'],
 'Receipt':['Receipt payment received from customer','Payment confirmation receipt paid amount cash','Receipt received transaction reference'],
 'Report':['Report results findings summary recommendations','Report analysis findings research conclusion review']
};
function frequencies(words){
  const map=new Map();for(const t of words)map.set(t,(map.get(t)||0)+1);return map;
}
function normal(map){
  let size=0;for(const n of map.values())size+=n*n;
  return new Map([...map].map(([t,n])=>[t,n/Math.sqrt(size)]));
}
function dot(a,b){
  let n=0;for(const [k,v] of a)n+=v*(b.get(k)||0);return n;
}
const models=Object.entries(labels).map(([k,examples])=>[k,normal(frequencies(tokens(examples.join(' '))))]);
export function classify(text){
  const input=normal(frequencies(tokens(text.slice(0,1400)+' '+text.slice(0,80))));
  const [best,score]=models.map(([name,v])=>[name,dot(v,input)]).sort((a,b)=>b[1]-a[1])[0];
  return score>.17?best:'Unclassified';
}
const aliases=[['pay','payment','payable','due','balance','paid'],['deadline','expiry','expire','valid','date','due'],['cancel','terminate','termination','cancellation'],['price','cost','amount','total'],['danger','risk','penalty','liability']];
const risk=/\b(terminat\w*|liabilit\w*|indemn\w*|penalt\w*|renew\w*|cancel\w*|confidential\w*|interest|notice|breach|dispute|warrant\w*|governing law|non[- ]compete)\b/i;
const facts=/(?:\b(?:NAD|USD|ZAR|EUR|GBP)\b|N?\$|€|£)\s*[\d,.]+|\b\d{1,4}[-/]\d{1,2}[-/]\d{1,4}\b|\b\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\w*\s+\d{4}|\b\d+(?:\.\d+)?\s*(?:%|days?|months?|years?)/gi;
export function analyse(pages,mode,question=''){
  const parts=[],seen=new Set();
  for(const {text,page} of pages){
    for(const line of text.split(/\n+|(?<=[.!?])\s+(?=[A-Z])/)){
      for(const segment of line.match(/.{1,550}/gu)||[]){
        const s=segment.trim();
        if(s.length<2||seen.has(s))continue;seen.add(s);
        const words=tokens(s);
        parts.push({page,text:s,index:parts.length,words,counts:frequencies(words)});
      }
    }
  }
  const n=parts.length,avg=parts.reduce((v,p)=>v+p.words.length,0)/(n||1)||1;
  if(mode==='Details')return parts.flatMap(p=>(p.text.match(facts)||[]).map(value=>({page:p.page,text:p.text,value}))).slice(0,80);
  if(mode==='Clauses')return parts.filter(p=>risk.test(p.text)).slice(0,50);
  const df=new Map();
  for(const p of parts)for(const t of p.counts.keys())df.set(t,(df.get(t)||0)+1);
  const terms=new Set(tokens(question));
  const expand=new Set(aliases.filter(a=>a.some(w=>terms.has(w))).flat());
  const centroid=new Map();
  for(const p of parts){
    let score=0,hits=0;const weighted=new Map();
    for(const [word,f] of p.counts){
      const count=df.get(word),idf=Math.log(1+(n-count+.5)/(count+.5));
      const w=(1+Math.log(f))*idf;
      weighted.set(word,w);centroid.set(word,(centroid.get(word)||0)+w);
      if(terms.has(word)||expand.has(word)){
        if(terms.has(word))hits++;
        score+=(terms.has(word)?1:.25)*idf*f*2.2/(f+1.2*(.25+.75*p.words.length/avg));
      }
    }
    p.score=score*(1+hits);p.vector=normal(weighted);
  }
  if(mode==='Ask')return parts.filter(p=>p.score>0).sort((a,b)=>b.score-a.score).slice(0,5);
  const center=normal(centroid),chosen=[];
  for(const p of parts)p.score=dot(p.vector,center)+.13/(1+p.index)+.1*Math.min(1,p.words.length/9)+(risk.test(p.text)?.05:0);
  for(const p of parts.sort((a,b)=>b.score-a.score)){
    if(!chosen.some(c=>dot(c.vector,p.vector)>.8))chosen.push(p);
    if(chosen.length===6)break;
  }
  return chosen.sort((a,b)=>a.index-b.index);
}
export function difference(before,after){
  const lines=pages=>pages.flatMap(p=>p.text.split('\n').map(s=>({page:p.page,text:s.trim()})).filter(x=>x.text));
  function missing(first,second,value){
    const counts=frequencies(second.map(s=>s.text));
    return first.filter(s=>{
      const n=counts.get(s.text)||0;if(!n)return true;counts.set(s.text,n-1);return false;
    }).map(s=>({...s,value}));
  }
  const a=lines(before),b=lines(after);
  return [...missing(a,b,'Only in open PDF'),...missing(b,a,'Only in second PDF')];
}
