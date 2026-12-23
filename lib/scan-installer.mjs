import { lstatSync, readFileSync } from "node:fs";
import { createHash, timingSafeEqual } from "node:crypto";

// The deployment operator first verifies Authenticode and clinical release
// approval. SHA-256 binds the served bytes to that approved Windows installer.
// The build/test workflow never automatically enables this gate.
export function approvedScanInstaller(path, approvedSha256) {
  if (typeof approvedSha256 !== "string" || !/^[a-fA-F0-9]{64}$/.test(approvedSha256)) return null;
  try {
    const info = lstatSync(path);
    if (!info.isFile() || info.size < 64 || info.size > 50 * 1024 * 1024) return null;
    const body = readFileSync(path);
    if (body.length !== info.size || body[0] !== 0x4d || body[1] !== 0x5a) return null;
    const actual = createHash("sha256").update(body).digest();
    if (!timingSafeEqual(actual, Buffer.from(approvedSha256, "hex"))) return null;
    return body;
  } catch { return null; }
}

// Return only a non-sensitive explanation of the release gate, not a hash,
// filesystem path, or Windows signing credentials.
export function scanInstallerReadiness(path, approvedSha256, approved) {
  if(approved)return "ready";
  if(typeof approvedSha256!=="string"||!/^[a-fA-F0-9]{64}$/.test(approvedSha256))return "approval-required";
  try{if(!lstatSync(path).isFile())return "package-missing"}catch{return "package-missing"}
  return "verification-failed";
}

// Store listing is enabled by an operator only after Microsoft certification
// and clinic acceptance. Accept a product ID, not any user-configured URL.
export function approvedScanStoreUrl(productId, approved) {
  if(approved!=="true"||typeof productId!=="string"||!/^9[A-Z0-9]{11}$/.test(productId))return null;
  return "https://apps.microsoft.com/detail/"+productId;
}
