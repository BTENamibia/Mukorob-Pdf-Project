// Private Cloud files must be authorised by Storage on each open, not served
// from a previous recipient's browser/CDN cache after a share is revoked.
export async function fetchPrivateCloudPdf({baseUrl,apiKey,auth,expectedUser,path,fetcher=fetch,nonce=()=>crypto.randomUUID()}){
  if(!expectedUser||typeof path!=='string'||path.split('/').length!==2||!path.endsWith('.pdf')||path.split('/').some(s=>!s||s==='.'||s==='..'||s.includes('\\')))throw Error('Invalid private PDF reference.');
  const {data,error}=await auth.getSession(),session=data?.session;
  if(error||session?.user?.id!==expectedUser||!session.access_token)throw Error('Central account changed. Reconnect and retry.');
  const key=path.split('/').map(encodeURIComponent).join('/');
  // A unique, supported download query avoids stale shared-object CDN entries,
  // including existing uploads whose cache-control was set by older clients.
  const url=new URL('/storage/v1/object/authenticated/mukorob-cloud/'+key,baseUrl);
  url.searchParams.set('download','mukorob-'+nonce()+'.pdf');
  const response=await fetcher(url.href,{cache:'no-store',redirect:'error',headers:{apikey:apiKey,Authorization:'Bearer '+session.access_token}});
  if(!response.ok)throw Error('Private PDF unavailable. Check access, expiry or revocation.');
  return response.blob();
}
