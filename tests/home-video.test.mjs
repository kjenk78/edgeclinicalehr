// The home page demo video is served whole and in pieces (iPhones need pieces), and the page points at it.
process.env.EDGE_STORE = "memory"; process.env.EDGE_AUTH = "mock"; process.env.PORT = "18996";
import test, { after } from "node:test"; import assert from "node:assert/strict"; import { readFileSync } from "node:fs";
await import("../server.mjs"); await new Promise(r => setTimeout(r, 300)); after(() => setTimeout(() => process.exit(), 50));
const url = "http://127.0.0.1:18996/media/visit-demo-2.mp4", file = readFileSync(new URL("../dist/media/visit-demo-2.mp4", import.meta.url)), get = range => fetch(url, { headers: range ? { range } : {} });
test("video ranges", async () => {
  const all = await get(); assert.equal(all.status, 200); assert.equal(all.headers.get("accept-ranges"), "bytes"); assert.equal((await all.arrayBuffer()).byteLength, file.length);
  const first = await get("bytes=0-1"); assert.equal(first.status, 206); assert.equal(first.headers.get("content-range"), "bytes 0-1/" + file.length); assert.deepEqual(Buffer.from(await first.arrayBuffer()), file.subarray(0, 2));
  const tail = await get("bytes=-10"); assert.deepEqual(Buffer.from(await tail.arrayBuffer()), file.subarray(-10)); const rest = await get("bytes=" + (file.length - 5) + "-"); assert.equal((await rest.arrayBuffer()).byteLength, 5); assert.equal((await get("bytes=" + file.length + "-")).status, 416);
  assert.ok(file.length < 6_000_000, "keep the page quick on phones");
});
test("the home page shows it", async () => { const html = await (await fetch("http://127.0.0.1:18996/")).text(); assert.match(html, /<video[^>]*controls[^>]*playsinline[^>]*preload="none"/); assert.match(html, /href="\/#demo"/); assert.equal((await fetch("http://127.0.0.1:18996/media/visit-demo-poster-3.jpg")).headers.get("content-type"), "image/jpeg"); });
