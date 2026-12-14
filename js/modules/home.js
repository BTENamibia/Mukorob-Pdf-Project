const home=document.getElementById('mkHome');
const icons=[
  ['btnCloud','Cloud','M6 18a5 5 0 0 1-1-9 7 7 0 0 1 13 1 4 4 0 0 1 0 8Z'],
  ['btnShare','Share','M3 10 21 3l-7 18-4-7Zm7 4L21 3'],
  ['toolDocumentTools','PDF tools','M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM17.5 14v7M14 17.5h7'],
  ['btnSavedDocuments','Library','M4 4v16M9 4v16M14 4l5 16']
];
for(const [id,title,path] of icons){
  const item=document.createElement('button');
  item.type='button';item.dataset.mkOpen=id;
  item.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+path+'"/></svg>';
  item.append(title);
  home.querySelector('#mkQuick').append(item);
}
home.addEventListener('click',e=>{
  const id=e.target.closest('[data-mk-open]')?.dataset.mkOpen;
  if(id)document.getElementById(id)?.click();
});
const recent=document.getElementById('recentEmptyList');
const wire=()=>{
  for(const row of recent.querySelectorAll('.recent-item')){
    row.tabIndex=0;row.setAttribute('role','button');
    row.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();row.click();}};
  }
};
new MutationObserver(wire).observe(recent,{childList:true});
wire();
const refresh=()=>{
  const data=window.MukorobApp;
  for(const btn of home.querySelectorAll('[data-mk-open="toolDocumentTools"]'))
    btn.disabled=!data.state.auth.user||!data.hasPermission('edit');
};
window.addEventListener('mukorob:auth-changed',refresh);
refresh();
