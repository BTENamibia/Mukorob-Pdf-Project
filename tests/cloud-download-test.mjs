import assert from 'node:assert/strict';
import {fetchPrivateCloudPdf} from '../js/modules/cloud-download.mjs';

const requests=[];
let allowed=true;
let serial=0;
const args={
  baseUrl:'https://fixture.example.invalid',
  apiKey:'synthetic-public-key',expectedUser:'recipient',path:'owner/quote #1.pdf',
  auth:{getSession:async()=>({data:{session:{user:{id:'recipient'},access_token:'synthetic-token'}}})},
  nonce:()=>String(++serial),
  fetcher:async(url,options)=>{
    requests.push({url,options});return new Response(allowed?'%PDF-1.4':'denied',{status:allowed?200:403});
  }
};
assert.equal(await (await fetchPrivateCloudPdf(args)).text(),'%PDF-1.4');
assert.equal(new URL(requests[0].url).pathname,'/storage/v1/object/authenticated/mukorob-cloud/owner/quote%20%231.pdf');
assert.equal(requests[0].options.cache,'no-store');
assert.equal(requests[0].options.redirect,'error');
assert.equal(requests[0].options.headers.Authorization,'Bearer synthetic-token');
allowed=false;
await assert.rejects(fetchPrivateCloudPdf(args),/revocation/);
assert.notEqual(requests[0].url,requests[1].url,'a stale CDN entry must never be reused');
await assert.rejects(fetchPrivateCloudPdf({...args,expectedUser:'different'}),/account changed/i);
await assert.rejects(fetchPrivateCloudPdf({...args,path:'owner/../bad.pdf'}),/reference/);
assert.equal(requests.length,2,'invalid or mismatched requests must not reach storage');
console.log('Private Cloud download: fresh authenticated URL, account and path guards, cache-bypass and revocation rejection PASS');
