import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('../js/modules/scanner.js',import.meta.url),'utf8');
for(const feature of ['getUserMedia','facingMode','Capture page','Create PDF','PDFDocument.create','embedJpg','mobile-scan-created','A.openFile']) assert.ok(source.includes(feature),`Missing scanner feature: ${feature}`);
assert.ok(source.includes('pages.splice(index,1)'),'Captured pages can be removed');
assert.ok(source.includes('page.rotation=(page.rotation+90)%360'),'Captured pages can be rotated');
assert.ok(source.includes('mkScannerEnhance'),'Document enhancement control exists');
console.log('Scanner module structural checks passed.');
