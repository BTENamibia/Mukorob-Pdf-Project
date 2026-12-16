import { test, expect } from './browser-fixtures.mjs';
const baseURL = process.env.MUKOROB_BASE_URL || 'http://127.0.0.1:4173';

test.describe('Mukorob App v0.15.1 smoke flows', () => {
  test('loads the branded shell and exposes core controls', async ({ page }) => {
    await page.goto(baseURL); await expect(page).toHaveTitle(/Mukorob App/);
    await expect(page.locator('#btnOpen')).toHaveCount(1);
    await expect(page.locator('#btnPrint')).toHaveCount(1);
    await expect(page.locator('#btnESignature')).toHaveCount(1);
    await expect(page.locator('#btnCompanyStamp')).toHaveCount(1);
    await expect(page.locator('#bootstrapView')).toHaveCount(1);
  });
  test('print surface exists and printing is implemented without window.open', async ({ page }) => {
    await page.goto(baseURL); await expect(page.locator('#mukorobPrintSurface')).toHaveCount(1);
    const source = await page.locator('body').evaluate(() => document.documentElement.outerHTML);
    expect(source).not.toContain('window.open(');
  });
  test('v0.7.4 migration module and test hooks are wired', async ({ page }) => {
    await page.goto(baseURL);
    expect(await page.evaluate(() => window.MukorobTestHooks?.version)).toBe('0.15.1');
    await expect(page.locator('#mkMigrationPanel')).toHaveCount(1, {timeout:10000});
    await expect(page.locator('#mkFirstRunRestore')).toHaveCount(1, {timeout:10000});
  });
});

test('Mukorob App updates the old default without changing drafts or custom brands',async({page})=>{
  await page.goto(baseURL);
  await page.waitForFunction(()=>window.MukorobTestHooks&&window.MukorobApp?.db);
  const manifest=await page.evaluate(async()=> (await fetch(document.querySelector('link[rel=manifest]').href)).json());
  expect(manifest).toMatchObject({name:'Mukorob App',short_name:'Mukorob App',id:'./index.html',start_url:'./index.html',scope:'./'});
  await expect(page.locator('meta[name=apple-mobile-web-app-title]')).toHaveAttribute('content','Mukorob App');
  await expect(page.locator('#authModal .auth-brand strong')).toHaveText('Mukorob App');
  await page.evaluate(async()=>{
    const {db}=window.MukorobApp;
    await db.put('settings',{key:'config',value:{name:'Mukorob PDF',tagline:'PDF Reader & Editor',notice:'Keep this notice'}});
    await db.put('drafts',{id:'rename-test',bytes:new Uint8Array([4,8,12])});
  });
  await page.reload();
  await page.waitForFunction(()=>window.MukorobApp?.state.settings.notice==='Keep this notice');
  await expect(page).toHaveTitle('Mukorob App');
  await expect(page.locator('#brandName')).toHaveText('Mukorob App');
  await expect(page.locator('#emptyTitle')).toHaveText('Mukorob App');
  await expect(page.locator('#emptyTag')).toHaveText('PDF & Office tools');
  expect(await page.evaluate(async()=>Array.from((await window.MukorobApp.db.get('drafts','rename-test')).bytes))).toEqual([4,8,12]);
  await page.evaluate(async()=>{
    const a=window.MukorobApp;
    await a.db.put('settings',{key:'config',value:{name:'Custom workspace',tagline:'Custom tagline'}});
    await a.loadSettings();a.applySettings();
  });
  await expect(page).toHaveTitle('Custom workspace');
  await expect(page.locator('#emptyTag')).toHaveText('Custom tagline');
});
