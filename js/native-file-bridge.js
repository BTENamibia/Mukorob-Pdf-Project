/* Android content:// PDF handoff. No local file paths or secrets cross the bridge. */
(()=>{
  let processing=false;
  async function acceptNativePdf(){
    if(processing||!window.__mukorobNativeLaunch)return;
    processing=true;
    const item=window.__mukorobNativeLaunch;
    window.__mukorobNativeLaunch=null;
    try{
      for(let attempts=0;attempts<100 && !window.MukorobApp?.openFile;attempts++)
        await new Promise(resolve=>setTimeout(resolve,100));
      const app=window.MukorobApp;
      if(!app?.openFile)throw new Error('The PDF reader did not initialise.');
      if(!/^\/native\/document\/[a-z0-9-]+$/.test(item.url))throw new Error('Invalid document handoff.');
      const response=await fetch(item.url,{cache:'no-store'});
      if(!response.ok)throw new Error('Android could not read the selected PDF.');
      const blob=await response.blob();
      const name=(String(item.name||'Document.pdf').split(/[\\/]/).pop()||'Document.pdf');
      const file=new File([blob],name.endsWith('.pdf')?name:name+'.pdf',{type:'application/pdf'});
      if(!app.state.auth.user){
        app.state.pendingLaunchFiles.push(file);
        const modal=document.querySelector('#authModal');
        if(modal)modal.hidden=false;
      }else await app.openFile(file);
    }catch(e){
      console.error('[Mukorob Android PDF handoff]',e);
      window.MukorobApp?.toast?.(e.message||'Could not open this PDF.');
    }finally{processing=false;if(window.__mukorobNativeLaunch)acceptNativePdf();}
  }
  window.addEventListener('mukorob-native-pdf',acceptNativePdf);
  window.addEventListener('load',acceptNativePdf);
})();

// Android System WebView does not handle <a download> blob URLs.
// Use a user-selected destination and one bounded message per acknowledgement.
if(location.hostname==='appassets.androidplatform.net'){
  let saving=false;
  window.mukorobNativeSave=(blob,name)=>transfer(blob,name,false);
  window.mukorobNativeShare=(blob,name,valid)=>transfer(blob,name,true,valid);
  async function transfer(blob,name,share,valid){
    const bridge=window.MukorobSave;
    if(!bridge)throw Error('Update Android System WebView to save files.');
    if(saving)throw Error('Finish the current save first.');
    saving=true;
    let offset=0;
    try{
      return await new Promise((resolve,reject)=>{
        bridge.onmessage=async({data})=>{
          try{
            if(data===(share?'shared':'saved')&&offset===blob.size)return resolve(true);
            if(data==='cancelled')return resolve(false);
            if(data!=='next'||offset>=blob.size)throw Error('Android could not write the complete file.');
            const chunk=new Uint8Array(await blob.slice(offset,offset+98304).arrayBuffer());
            if(share&&valid&&!valid()){bridge.postMessage('cancel');return;}
            offset+=chunk.length;
            let str='';
            for(let i=0;i<chunk.length;i+=8192)str+=String.fromCharCode(...chunk.subarray(i,i+8192));
            bridge.postMessage(btoa(str));
          }catch(e){reject(e);}
        };
        bridge.postMessage(JSON.stringify({size:blob.size,name,mime:blob.type.split(';')[0],...(share?{share:true}:{})}));
      });
    }finally{bridge.onmessage=null;saving=false;}
  };
}
