import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const window={};
vm.runInNewContext(read('dist/edge-scan.js'),{window});
const pages=window.EdgeScan.batchPages;
const id='37b1a676-0542-4ca5-9ba4-956614efd390';
test('manager manifest maps ordered native batch to exact request-bound names',()=>{
  assert.deepEqual(Array.from(pages(id,6,{v:2,count:3})),[1,2,3].map(n=>'scan-'+id+'-'+n+'.jpg'));
  assert.equal(pages(id,1,{v:2,count:1}).length,1);
  assert.equal(pages(id,6,{v:2,count:6}).length,6);
});
test('manifest rejects invalid jobs, versions, counts and page overflow',()=>{
  for(const args of [
    ['../other',6,{v:2,count:1}],[id,7,{v:2,count:1}],[id,0,{v:2,count:1}],[id,2,{v:2,count:3}],
    [id,6,{v:1,count:2}],[id,6,{v:2,count:0}],[id,6,{v:2,count:1.5}],[id,6,{v:2,count:'1'}],
    [id,6,null],[id,6,{v:2,count:NaN}]
  ]) assert.throws(()=>pages(...args),/Invalid scanner result/);
});
test('native manifest cannot name arbitrary files',()=>{
  assert.deepEqual(Array.from(pages(id,6,{v:2,count:2,files:['../sensitive.pdf','C:\\other.jpg']})),[1,2].map(n=>'scan-'+id+'-'+n+'.jpg'));
});
test('source package and chart use version 2 bridge without execution policy bypass',()=>{
  const install=read('connector/Install.ps1'),native=read('connector/Scan.ps1'),manager=read('connector/Manager.ps1'),setup=read('connector/Setup.cmd'),common=read('connector/Common.ps1'),ui=read('dist/edge-scan.js');
  assert.match(install,/"version":2/);assert.match(ui,/\[1,2\]\.includes\(config\.version\)/);
  assert.match(native,/RequestValid/);assert.match(native,/\$version -eq 2/);assert.match(native,/v=2;count=\$published\.Count/);
  assert.match(native,/Show\("Capture/);assert.match(manager,/Test connection/);assert.match(common,/WIA\.DeviceManager/);
  assert.match(manager,/Start Scan Manager in the notification area/);
  assert.doesNotMatch([install,native,manager,setup,common].join('\n'),/-ExecutionPolicy\s+Bypass/i);
  assert.doesNotMatch(manager,/HttpListener|Start-BitsTransfer|Invoke-WebRequest/i);
});

test("folder cancellation is explained without exposing browser errors; manual scanning remains available",()=>{
 const scan=window.EdgeScan;
 assert.match(scan.folderProblem({name:"AbortError",message:"raw error"}),/selection canceled/);
 assert.doesNotMatch(scan.folderProblem({name:"AbortError",message:"raw error"}),/raw error/);
 assert.match(scan.folderProblem({name:"NotFoundError"}),/missing the Scan Manager marker/);
 assert.match(scan.folderProblem({name:"NotAllowedError"}),/did not grant folder access/);
 window.EDGE_SCAN_INSTALLER_STATUS="approval-required";assert.match(scan.installerMessage(),/signed release/);
 window.EDGE_SCAN_INSTALLER_STATUS="package-missing";assert.match(scan.installerMessage(),/missing/);
 window.EDGE_SCAN_INSTALLER_STATUS="verification-failed";assert.match(scan.installerMessage(),/blocked/);
 const html=read("dist/workspace.html"),js=read("dist/edge-scan.js");
 assert.match(html,/scanfile:"\+p.id/);assert.match(js,/Scan without an installer/);assert.match(js,/No Scan Manager installation is needed/);
});

test("Store integration never shows an unapproved or arbitrary download link",()=>{
  const scan=window.EdgeScan;
  for(const url of [undefined,null,"https://example.invalid/","https://apps.microsoft.com.example.invalid/detail/9ABCDE123456","https://apps.microsoft.com/detail/9ABCDE123456?bad=1"]){
    window.EDGE_SCAN_STORE_URL=url;assert.equal(scan.storeLink(),"");
  }
  window.EDGE_SCAN_STORE_URL="https://apps.microsoft.com/detail/9ABCDE123456";
  assert.match(scan.storeLink(),/Get Scan Manager from Microsoft Store/);
  assert.match(scan.storeLink(),/rel="noopener noreferrer"/);
  const native=read("connector/native/ScanManager.cs"), manifest=read("connector/native/store/AppxManifest.template.xml"), build=read("connector/native/store/build-msix.ps1"), ui=read("dist/edge-scan.js");
  assert.match(native,/#if STORE_PACKAGE/);
  assert.match(native,/SpecialFolder.UserProfile/);
  assert.match(native,/if\(StoreEdition\)p.startAtLogon=false; else SetStartup/);
  assert.match(native,/Copy path/);assert.match(ui,/%USERPROFILE%/);
  assert.match(manifest,/ProcessorArchitecture="x86"/);assert.match(manifest,/EntryPoint="Windows.FullTrustApplication"/);
  assert.match(manifest,/<uap3:Protocol Name="edgeclinical-scan" Parameters="&quot;%1&quot;"/);
  assert.match(manifest,/Capability Name="runFullTrust"/);
  assert.doesNotMatch(manifest,/unvirtualizedResources|broadFileSystemAccess|windows.startupTask/);
  assert.match(build,/\/define:STORE_PACKAGE/);assert.match(build,/MakeAppxPath pack/);
  assert.doesNotMatch(build,/New-SelfSignedCertificate|Import-Certificate|Add-AppxPackage|ExecutionPolicy\s+Bypass/i);
});
