// Local text interchange. Parse XML only. Ignore macros, external relationships and embedded objects.
const encode=s=>new TextEncoder().encode(s);
const decode=b=>new TextDecoder().decode(b);
const table=Array.from({length:256},(_,v)=>{for(let i=0;i<8;i++)v=v&1?(v>>>1)^0xedb88320:v>>>1;return v;});
function crc(bytes){let n=-1;for(const b of bytes)n=(n>>>8)^table[(n^b)&255];return (n^-1)>>>0;}
function join(...list){
  const out=new Uint8Array(list.reduce((n,p)=>n+p.length,0));let pos=0;
  for(const p of list){out.set(p,pos);pos+=p.length;}return out;
}
function words(...nums){return Uint8Array.from(nums.flatMap(x=>[x&255,(x>>>8)&255]));}
const wide=n=>[n&65535,n>>>16];
export function pack(files){
  const start=[],index=[];let offset=0;
  for(const [name,content] of Object.entries(files)){
    const n=encode(name),b=typeof content==='string'?encode(content):content;
    const head=words(20,2048,0,0,33,...wide(crc(b)),...wide(b.length),...wide(b.length),n.length,0);
    start.push(words(0x4b50,0x0403),head,n,b);
    index.push(words(0x4b50,0x0201,20),head,words(0,0,0,0,0,...wide(offset)),n);
    offset+=30+n.length+b.length;
  }
  const central=join(...index),count=index.length/4;
  return join(...start,central,words(0x4b50,0x0605,0,0,count,count,...wide(central.length),...wide(offset),0));
}
const check=(ok,msg='Unsupported, encrypted or incomplete Office file.')=>{if(!ok)throw Error(msg);};
export async function archive(file){
  check(file&&file.size<=32000000,'Choose a file up to 32 MB.');
  const buffer=await file.arrayBuffer(),v=new DataView(buffer),u=i=>v.getUint16(i,true),w=i=>v.getUint32(i,true);
  let pos=buffer.byteLength-22;
  while(pos>=0&&w(pos)!==0x06054b50)pos--;
  check(pos>=0&&u(pos+10)<=3000);
  const entries=new Map(),count=u(pos+10);
  pos=w(pos+16);let remaining=64000000;
  for(let i=0;i<count;i++){
    check(w(pos)===0x02014b50);
    const name=decode(new Uint8Array(buffer,pos+46,u(pos+28)));
    check(name&&!name.startsWith('/')&&!name.includes('\\')&&!name.includes('\0')&&!name.split('/').includes('..'));
    check(!entries.has(name));entries.set(name,pos);
    pos+=46+u(pos+28)+u(pos+30)+u(pos+32);
  }
  async function raw(name){
    const t=entries.get(name);
    check(t!==undefined&&!(u(t+8)&1));
    const loc=w(t+42),start=loc+30+u(loc+26)+u(loc+28),size=w(t+24),method=u(t+10);
    check(w(loc)===0x04034b50&&(method===8||method===0));
    check(size<=remaining,'This file is too large to expand safely.');remaining-=size;
    const compressed=new Uint8Array(buffer,start,w(t+20));
    let data=compressed;
    if(method===8){
      const reader=new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
      let n=0;data=new Uint8Array(size);
      try{
        while(true){
          const {value,done}=await reader.read();if(done)break;
          check(n+value.length<=size);data.set(value,n);n+=value.length;
        }check(n===size);
      }finally{await reader.cancel();}
    }
    check(data.length===size&&crc(data)===w(t+16));
    return data;
  }
  async function read(name,withBytes=false){
    const data=await raw(name);
    const xml=decode(data);check(!/<!DOCTYPE|<!ENTITY/i.test(xml));
    const doc=new DOMParser().parseFromString(xml,'application/xml');
    check(!doc.getElementsByTagName('parsererror').length);return withBytes?{doc,data}:doc;
  }
  return {read,entries,raw};
}
const tags=(node,k)=>Array.from(node.getElementsByTagNameNS('*',k));
const content=n=>tags(n,'t').map(s=>s.textContent).join('');
const sort=(a,b)=>a.localeCompare(b,'en',{numeric:true});
const col=n=>n<26?String.fromCharCode(n+65):col(Math.floor(n/26)-1)+col(n%26);
export async function importText(file){
  check(file&&file.size<=16000000,'Choose a document up to 16 MB.');
  const ext=file.name.split('.').pop().toLowerCase();
  if(['txt','csv','tsv','md'].includes(ext))return (await file.text()).replace(/\r\n?/g,'\n');
  const {read,entries}=await archive(file),names=[...entries.keys()].sort(sort);
  if(ext==='docx')return tags(await read('word/document.xml'),'p').map(content).join('\n');
  if(['odt','odp','ods'].includes(ext)){
    const doc=await read('content.xml');
    if(ext==='ods')return tags(doc,'table-row').map(r=>tags(r,'table-cell').map(c=>c.textContent).join('\t')).join('\n');
    return tags(doc,'p').map(p=>p.textContent).join('\n');
  }
  const pages=[];
  if(ext==='pptx'){
    for(const name of names.filter(n=>/^ppt\/slides\/slide\d+\.xml$/.test(n)))pages.push(tags(await read(name),'p').map(content).join('\n'));
  }else if(ext==='xlsx'){
    const strings=entries.has('xl/sharedStrings.xml')?tags(await read('xl/sharedStrings.xml'),'si').map(content):[];
    for(const name of names.filter(n=>/^xl\/worksheets\/sheet\d+\.xml$/.test(n))){
      const rows=tags(await read(name),'row').map(r=>{
        const cells=[];
        for(const c of tags(r,'c')){
          const addr=c.getAttribute('r')?.match(/^[A-Z]+/)?.[0],type=c.getAttribute('t');
          const j=addr?[...addr].reduce((n,a)=>26*n+a.charCodeAt(0)-64,0)-1:cells.length;
          check(j>=0&&j<512,'This sheet exceeds 512 columns.');
          const raw=tags(c,'v')[0]?.textContent??'';
          cells[j]=type==='s'?strings[+raw]:type==='inlineStr'?content(c):raw|| (tags(c,'f').length?'[formula]':'');
        }
        return cells.join('\t');
      });
      pages.push(rows.join('\n'));
    }
  }
  check(pages.length);return pages.join('\n---\n');
}
const esc=s=>String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const ns='http://schemas.openxmlformats.org/',office=ns+'officeDocument/2006/relationships';
const header='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const rels=rows=>header+'<Relationships xmlns="'+ns+'package/2006/relationships">'+rows.map(([t,target],i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+office+'/'+t+'" Target="'+target+'"/>').join('')+'</Relationships>';
export function exportText(text,ext,asParts=false){
  check(text.trim()&&text.length<=500000,'Use 1 to 500,000 characters.');
  const files={};let types='<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>';
  const part=(name,type,s)=>{
    types+='<Override PartName="/'+name+'" ContentType="application/vnd.openxmlformats-officedocument.'+type+'+xml"/>';
    files[name]=header+s;
  };
  const main=(name,type,s)=>{files['_rels/.rels']=rels([['officeDocument',name]]);part(name,type+'.main',s);};
  const rows=text.split('\n');
  if(ext==='docx'){
    const paras=rows.map(v=>v==='---'?'<w:p><w:r><w:br w:type="page"/></w:r></w:p>':'<w:p><w:r><w:t xml:space="preserve">'+esc(v).replaceAll('\t','</w:t><w:tab/><w:t>')+'</w:t></w:r></w:p>').join('');
    main('word/document.xml','wordprocessingml.document','<w:document xmlns:w="'+ns+'wordprocessingml/2006/main"><w:body>'+paras+'<w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:body></w:document>');
  }else if(ext==='xlsx'){
    const attr='xmlns="'+ns+'spreadsheetml/2006/main" xmlns:r="'+office+'"';
    main('xl/workbook.xml','spreadsheetml.sheet','<workbook '+attr+'><sheets><sheet name="Mukorob" sheetId="1" r:id="rId1"/></sheets></workbook>');
    files['xl/_rels/workbook.xml.rels']=rels([['worksheet','worksheets/sheet1.xml']]);
    const data=rows.map((v,i)=>{
      const cells=v.split(/\t| {3,}/);
      check(cells.length<=512,'Maximum 512 columns.');
      return '<row r="'+(i+1)+'">'+cells.map((s,j)=>{
        check(s.length<=32767,'Shorten cells over 32,767 characters.');
        const cell='<c r="'+col(j)+(i+1)+'"';
        return /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(s)&&s.length<16?cell+'><v>'+s+'</v></c>':cell+' t="inlineStr"><is><t xml:space="preserve">'+esc(s)+'</t></is></c>';
      }).join('')+'</row>';
    }).join('');
    part('xl/worksheets/sheet1.xml','spreadsheetml.worksheet','<worksheet '+attr+'><sheetFormatPr defaultColWidth="24" defaultRowHeight="16"/><sheetData>'+data+'</sheetData></worksheet>');
  }else if(ext==='pptx')slides(rows,main,part,files);
  
  else throw Error('Unknown format.');
  if(ext==='pptx')types+='<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>';
  files['[Content_Types].xml']=header+'<Types xmlns="'+ns+'package/2006/content-types">'+types+'</Types>';
  return asParts?files:pack(files);
}
function slides(rows,main,part,files){
  const deck=[];let page=[];
  const flush=()=>{if(page.length)deck.push(page);page=[];};
  for(const row of rows){
    if(row==='---'){flush();continue;}
    const chars=Array.from(row);
    for(let i=0;i<Math.max(chars.length,1);i+=64){
      if(page.length>=11)flush();
      page.push(chars.slice(i,i+64).join(''));
    }
  }
  flush();check(deck.length&&deck.length<=250,'Use up to 250 slides.');
  const attr='xmlns:p="'+ns+'presentationml/2006/main" xmlns:a="'+ns+'drawingml/2006/main" xmlns:r="'+office+'"';
  const tree=shapes=>'<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>'+shapes+'</p:spTree></p:cSld>';
  const types='presentationml.';
  const ids=deck.map((_,i)=>'<p:sldId id="'+(256+i)+'" r:id="rId'+(i+2)+'"/>').join('');
  main('ppt/presentation.xml',types+'presentation','<p:presentation '+attr+'><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>'+ids+'</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>');
  files['ppt/_rels/presentation.xml.rels']=rels([['slideMaster','slideMasters/slideMaster1.xml'],...deck.map((_,i)=>['slide','slides/slide'+(i+1)+'.xml'])]);
  part('ppt/slideMasters/slideMaster1.xml',types+'slideMaster','<p:sldMaster '+attr+'>'+tree('')+'<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>');
  files['ppt/slideMasters/_rels/slideMaster1.xml.rels']=rels([['slideLayout','../slideLayouts/slideLayout1.xml'],['theme','../theme/theme1.xml']]);
  part('ppt/slideLayouts/slideLayout1.xml',types+'slideLayout','<p:sldLayout '+attr+' type="blank">'+tree('')+'</p:sldLayout>');
  files['ppt/slideLayouts/_rels/slideLayout1.xml.rels']=rels([['slideMaster','../slideMasters/slideMaster1.xml']]);
  const palette=['10294A','FFFFFF','0759B5','EAF4FF','135DAD','FFA530','229968','2F637E','5846C1','9E4510','115BAB','633AC2'];
  const colors='dk1 lt1 dk2 lt2 accent1 accent2 accent3 accent4 accent5 accent6 hlink folHlink'.split(' ').map((k,i)=>'<a:'+k+'><a:srgbClr val="'+palette[i]+'"/></a:'+k+'>').join('');
  const fonts=['majorFont','minorFont'].map(k=>'<a:'+k+'><a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/></a:'+k+'>').join('');
  const fill='<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  files['ppt/theme/theme1.xml']=header+'<a:theme '+attr+' name="Mukorob"><a:themeElements><a:clrScheme name="BTE">'+colors+'</a:clrScheme><a:fontScheme name="BTE">'+fonts+'</a:fontScheme><a:fmtScheme name="BTE"><a:fillStyleLst>'+fill.repeat(3)+'</a:fillStyleLst><a:lnStyleLst>'+('<a:ln>'+fill+'</a:ln>').repeat(3)+'</a:lnStyleLst><a:effectStyleLst>'+'<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3)+'</a:effectStyleLst><a:bgFillStyleLst>'+fill.repeat(3)+'</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>';
  deck.forEach((lines,i)=>{
    const body=lines.map((s,j)=>'<a:p><a:r><a:rPr lang="en-US" sz="'+(j?1700:2000)+'" b="'+(j?0:1)+'"><a:solidFill><a:srgbClr val="'+(j?'10294A':'0759B5')+'"/></a:solidFill><a:latin typeface="Arial"/></a:rPr><a:t>'+esc(s)+'</a:t></a:r></a:p>').join('');
    const shape='<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide text"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="620000" y="510000"/><a:ext cx="10952000" cy="5838000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr><a:normAutofit/></a:bodyPr><a:lstStyle/>'+body+'</p:txBody></p:sp>';
    const f='slide'+(i+1)+'.xml';
    part('ppt/slides/'+f,types+'slide','<p:sld '+attr+'>'+tree(shape)+'</p:sld>');
    files['ppt/slides/_rels/'+f+'.rels']=rels([['slideLayout','../slideLayouts/slideLayout1.xml']]);
  });
}

