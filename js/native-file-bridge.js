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
