import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { approvedScanInstaller, scanInstallerReadiness } from "../lib/scan-installer.mjs";
const digest = b => createHash("sha256").update(b).digest("hex");
test("native installer download is gated on pinned approved bytes", () => {
  const dir = mkdtempSync(join(tmpdir(), "edge-installer-"));
  try {
    const file = join(dir, "setup.exe"), b = Buffer.alloc(128, 7);
    b[0]=0x4d;b[1]=0x5a;
    assert.equal(approvedScanInstaller(file, digest(b)), null);
    assert.equal(scanInstallerReadiness(file,undefined,null),"approval-required");
    assert.equal(scanInstallerReadiness(file,digest(b),null),"package-missing");
    writeFileSync(file, b);
    assert.equal(approvedScanInstaller(file, undefined), null);
    assert.equal(approvedScanInstaller(file, "unsigned"), null);
    assert.equal(approvedScanInstaller(file, "0".repeat(64)), null);
    assert.equal(scanInstallerReadiness(file,"0".repeat(64),null),"verification-failed");
    assert.deepEqual(approvedScanInstaller(file, digest(b)), b);
    assert.equal(scanInstallerReadiness(file,digest(b),b),"ready");
    b[2]=9;writeFileSync(file,b);
    assert.equal(approvedScanInstaller(file, "0".repeat(64)), null);
    assert.deepEqual(approvedScanInstaller(file,digest(b).toUpperCase()),b);
    const notExe=Buffer.alloc(128,1);writeFileSync(file,notExe);
    assert.equal(approvedScanInstaller(file,digest(notExe)),null);
    writeFileSync(file,b);
    const link=join(dir,"link.exe");symlinkSync(file,link);
    assert.equal(approvedScanInstaller(link,digest(b)),null);
  } finally {rmSync(dir,{recursive:true,force:true});}
});

test("Microsoft Store link requires explicit release approval and a valid fixed-origin product ID",async()=>{
  const {approvedScanStoreUrl}=await import("../lib/scan-installer.mjs");
  const id="9ABCDE123456";
  assert.equal(approvedScanStoreUrl(id,"true"),"https://apps.microsoft.com/detail/"+id);
  for(const bad of [undefined,null,true,"false","TRUE","1",""]) assert.equal(approvedScanStoreUrl(id,bad),null);
  for(const invalid of [null,"https://example.com/test","9ABCDE12345/","9ABCDE123456?url=evil","9abcdef12345"," 9ABCDE123456", "8ABCDE123456"]) assert.equal(approvedScanStoreUrl(invalid,"true"),null);
});
