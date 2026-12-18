import {test as base} from '@playwright/test';
export const test=base.extend({page:async({page},use)=>{
  // Test external dependencies deterministically; never contact real accounts.
  for(const domain of ['cdnjs.cloudflare.com','esm.sh','cdn.jsdelivr.net'])
    await page.route('https://'+domain+'/**',route=>route.abort());
  await page.route('https://*.supabase.co/**',route=>route.abort());
  await page.route('https://raw.githubusercontent.com/**',route=>route.abort());
  await use(page);
}});
export {expect} from '@playwright/test';
export async function openTestPdf(page,bytes,url=process.env.MUKOROB_BASE_URL||'http://127.0.0.1:4173') {
  await page.goto(url);
  await page.waitForFunction(()=>window.MukorobTestHooks&&window.MukorobPdfEngine);
  await page.waitForTimeout(500);
  await page.evaluate(async data=>{
    const A=window.MukorobApp;A.state.auth.user={id:'test-bte',fullName:'Bradz test',role:'superadmin',permissions:{}};
    window.dispatchEvent(new CustomEvent('mukorob:auth-changed'));
    document.querySelector('#authModal').hidden=true;document.querySelector('#accessGate').hidden=true;
    await A.openFile(new File([new Uint8Array(data)],'Fixture.pdf',{type:'application/pdf'}));
    A.saveBytesAs=async(bytes,name)=>{window.__saved={bytes:Array.from(new Uint8Array(bytes)),name};return true;};
  },Array.from(bytes));
}
