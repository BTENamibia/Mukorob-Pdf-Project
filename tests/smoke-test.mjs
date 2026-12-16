import fs from 'node:fs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
const root=path.resolve(new URL('..',import.meta.url).pathname);const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const app=read('js/app.js'),auth=read('js/modules/supabase-auth.js'),core=read('js/app-core.js'),db=read('js/db.js'),migration=read('js/modules/data-migration.js'),html=read('index.html'),sw=read('sw.js');
assert.match(app,/modules\/supabase-auth\.js/);assert.match(auth,/SUPABASE_URL/);assert.match(auth,/centralLogin/);assert.match(auth,/mukorob-central-superadmin-bootstrap-v2/);assert.match(auth,/bootstrap_superadmin/);assert.doesNotMatch(auth,/client\.auth\.signUp\s*\(/);assert.match(sw,/supabase-auth\.js/);
const manifest=JSON.parse(read('manifest.webmanifest')),version=read('VERSION.txt').trim();
for(const file of ['js/app.js','js/app-core.js','js/db.js','js/modules/supabase-auth.js','js/modules/print.js','js/modules/annotations.js','js/modules/organizer.js','js/modules/autosave.js','js/modules/data-migration.js','js/modules/testing.js','js/modules/update-manager.js','js/modules/scanner.js'])execFileSync('node',['--check',path.join(root,file)]);execFileSync('node',[path.join(root,'tests/annotation-geometry-test.mjs')]);
for(const file of ['modules/data-migration.js','modules/supabase-auth.js','modules/print.js','modules/annotations.js','modules/organizer.js','modules/autosave.js','modules/testing.js','modules/v071-brand-auth.js','modules/update-manager.js','modules/scanner.js'])assert.match(app,new RegExp(file.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));
assert.doesNotMatch(app,/modules\/v071-fixes\.js/);
assert.match(core,/window\.MukorobApp\s*=\s*\{/);assert.match(core,/dashboardLogo/);assert.match(core,/icons\/mukorob-official-blue\.jpg/);assert.match(core,/icons\/mukorob-blue-192\.png/);assert.match(core,/loginIconLogo/);assert.match(core,/loginBackgroundLogo/);assert.match(html,/cfgDashboardLogoPreview/);assert.match(html,/icons\/mukorob-official-blue\.jpg/);assert.match(html,/icons\/mukorob-blue-192\.png/);assert.match(html,/cfgLoginIconPreview/);assert.match(html,/cfgLoginBackgroundPreview/);assert.match(core,/function rotateCurrentPageAccurate\s*\(/);assert.match(core,/rotateCurrentPage=rotateCurrentPageAccurate/);assert.match(core,/state\.pageRotations\.set\(n,next\)/);assert.match(core,/rotateCurrentPageAnticlockwise\s*=\s*\(\)\s*=>\s*rotateCurrentPageAccurate\(-90\)/);assert.match(core,/rotateCurrentPageClockwise\s*=\s*\(\)\s*=>\s*rotateCurrentPageAccurate\(90\)/);assert.match(core,/getViewport\(\{scale:scale\*outputScale,rotation:rot\}\)/);assert.match(core,/normalizedToPdfPoints/);assert.match(core,/page\.drawImage\(image/);assert.match(core,/embedPng/);assert.match(core,/embedJpg/);assert.match(core,/p\.renderTask\?\.cancel\(\)/);assert.match(core,/activePageRenders>=2/);assert.match(db,/const DB_VERSION\s*=\s*3/);
for(const store of ['settings','recent','annotations','users','recent_scoped','annotations_scoped','drafts','audit'])assert.match(db,new RegExp(`(?:['"]${store}['"]|\\b${store}:)`));
assert.match(migration,/PBKDF2-SHA256/);assert.match(migration,/AES-GCM/);assert.match(migration,/mkFirstRunRestore/);assert.match(migration,/active browser session token is never exported/);const updater=read('js/modules/update-manager.js');assert.match(updater,/raw\.githubusercontent\.com\/BTENamibia\/Mukorob-Pdf-Project\/main\/VERSION\.txt/);assert.match(updater,/Mukorob App update available/);
assert.equal(manifest.version,version);assert.equal(version,'0.15.1');assert.match(html,/type="module" src="js\/app\.js(?:\?[^"]*)?"/);assert.match(html,/id="btnLoginTop"/);assert.match(html,/id="toolLogin"/);assert.match(html,/id="identityBar"/);assert.match(html,/id="companyManagementSection"/);assert.match(core,/identityBar/);assert.match(auth,/create_company/);assert.match(auth,/update_company/);assert.match(auth,/set_membership/);assert.match(auth,/list_companies/);assert.match(auth,/refreshSession\(\)/);assert.match(auth,/Central Super Admin is not initialized/);assert.match(core,/btnLoginTop/);assert.match(core,/toolLogin/);assert.match(core,/btnLogout/);assert.match(core,/identityCompany/);assert.match(html,/id="newUserRole"/);assert.match(html,/Company Administrator/);assert.match(sw,/mukorob-pdf-v0.15.1-scanner-branding/);assert.match(sw,/icons\/mukorob-official-blue\.jpg/);assert.match(sw,/icons\/mukorob-blue-192\.png/);assert.doesNotMatch(sw,/v071-fixes\.js/);assert.match(sw,/update-manager\.js/);assert.match(sw,/modules\/scanner\.js/);assert.match(sw,/VERSION\.txt/);assert.match(sw,/v071-brand-auth\.js/);
assert.match(html,/Rotate page anticlockwise 90/);assert.match(html,/Rotate page clockwise 90/);for(const id of ['btnPrint','btnCloseDocument','toolPageOrganizer','toolRotateLeft','toolRotateRight','mukorobPrintSurface','autosaveStatus','bootstrapView'])assert.match(html,new RegExp(`id=["']${id}["']`));
const print=read('js/modules/print.js');assert.match(print,/window\.print\(\)/);assert.doesNotMatch(print,/window\.open\s*\(/);
assert.match(read('install.ps1'),/DisplayVersion -Value '0\.15\.1'/);
assert.match(app,/modules\/scanner\.js/);assert.match(core,/icons\/mukorob-blue-192\.png\?v=0\.11\.0/);
console.log('Mukorob App v0.15.1 UI-regression-fix structural smoke tests: PASS');

assert.match(html,/id="toolCloud"/);assert.match(app,/modules\/cloud\.js/);assert.match(sw,/modules\/cloud\.js/);execFileSync('node',['--check',path.join(root,'js/modules/cloud.js')]);

// The public name changes while the installed applications and local data keep their identities.
assert.equal(manifest.name,'Mukorob App');
assert.equal(manifest.short_name,manifest.name);
assert.equal(manifest.id,'./index.html');
assert.match(db,/DB_NAME\s*=\s*'mukorob-pdf'/);
assert.match(core,/MUKOROB_SESSION_KEY\s*=\s*'mukorob-pdf-session-v1'/);
assert.match(read('android/app/src/main/AndroidManifest.xml'),/android:label="Mukorob App"/);
const android=read('android/app/build.gradle'),setup=read('windows/mukorob.iss');
assert.match(android,/applicationId 'com\.mukorob\.pdf'/);
assert.ok(android.includes("versionName '"+version+"'"));
assert.ok(setup.includes('#define MyAppVersion "'+version+'"'));
assert.match(setup,/#define MyAppName "Mukorob App"/);
assert.ok(setup.includes('AppId={{F5A4A5E6-18C8-4B0E-B553-A8BA9904A351}'));
assert.ok(setup.includes('DefaultDirName={localappdata}\\Mukorob PDF'));
assert.ok(setup.includes('ValueName: "MukorobPDF"'));
for(const src of [html,read('recover.html'),read('js/modules/support.js'),updater,sw])assert.doesNotMatch(src,/Mukorob PDF/);
