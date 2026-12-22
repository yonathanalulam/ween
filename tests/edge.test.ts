import { it, expect,vi } from "vitest";
import {generateKeyPair,exportJWK,SignJWT}from'jose';
import { requireAccess, safeUpstream, edgeHeaders } from "../edge/app";
import { bitmapSize, zipDirectory } from "../src/archive";
import { zipFile, pixel } from "./fixtures";
import { normaliseImage } from "../server/images";
it('accepts a valid signed Access token only for the configured audience and invited identity',async()=>{
 const{publicKey,privateKey}=await generateKeyPair('RS256');const jwk={...await exportJWK(publicKey),kid:'test-key',alg:'RS256',use:'sig'};
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({keys:[jwk]})));
 try{
 const env={ACCESS_TEAM_DOMAIN:'reader-demo.cloudflareaccess.com',ACCESS_AUD:'ween-test',ALLOWED_EMAILS:'reader@example.com'};
 const token=await new SignJWT({email:'reader@example.com'}).setProtectedHeader({alg:'RS256',kid:'test-key'}).setIssuer('https://reader-demo.cloudflareaccess.com').setAudience('ween-test').setExpirationTime('2m').sign(privateKey);
 const request=new Request('https://ween.pages.dev',{headers:{'cf-access-jwt-assertion':token}});
 expect(await requireAccess(request,env)).toBe(true);
 expect(await requireAccess(request,{...env,ALLOWED_EMAILS:'someone-else@example.com'})).toBe(false);
 expect(await requireAccess(request,{...env,ACCESS_AUD:'different-app'})).toBe(false);
 }finally{vi.unstubAllGlobals();}
});
it("fails closed when Access is missing, unset, or supplied only as a forged identity header", async () => {
  const request = new Request("https://ween.pages.dev/api/catalog", {
    headers: {
      "cf-access-authenticated-user-email": "reader@example.com",
      "cf-access-jwt-assertion": "not-a-signed-token",
    },
  });
  expect(await requireAccess(request, {})).toBe(false);
  expect(
    await requireAccess(request, {
      ACCESS_TEAM_DOMAIN: "private.cloudflareaccess.com",
      ACCESS_AUD: "test",
      ALLOWED_EMAILS: "reader@example.com",
    }),
  ).toBe(false);
});
it("allows only specific comic hosts and blocks arbitrary, private and credential-bearing URLs", () => {
  for (const url of [
    "http://127.0.0.1/file",
    "http://169.254.169.254/metadata",
    "https://example.com/file",
    "https://getcomics.org.attacker.test/file",
    "https://user:pass@getcomics.org/file",
  ])
    expect(() => safeUpstream(url)).toThrow();
  expect(safeUpstream("https://fs3.comicfiles.ru/file.cbz").hostname).toBe(
    "fs3.comicfiles.ru",
  );
  expect(edgeHeaders["Permissions-Policy"]).toContain("camera=()");
  expect(edgeHeaders["Content-Security-Policy"]).toContain(
    "connect-src 'self'",
  );
});
it("validates image dimensions before browser decoding and rejects scripts disguised as images", async () => {
  expect(bitmapSize(pixel)).toEqual({ width: 1, height: 1 });
  expect(() =>
    bitmapSize(new TextEncoder().encode('<svg onload="alert(1)"/>')),
  ).toThrow();
  await expect(
    normaliseImage(Buffer.from("<html><script>alert(1)</script></html>")),
  ).rejects.toThrow("invalid");
  expect((await normaliseImage(pixel)).length).toBeGreaterThan(0);
});
it("checks the complete central-directory bounds before selecting naturally ordered pages", () => {
  const bytes = zipFile([
    { name: "10.png", data: pixel },
    { name: "2.png", data: pixel },
  ]);
  const end = bytes.length - 22,
    offset = bytes.readUInt32LE(end + 16),
    length = bytes.readUInt32LE(end + 12);
  const directory = bytes.subarray(offset, offset + length);
  expect(zipDirectory(directory, 2).map((e) => e.name)).toEqual([
    "2.png",
    "10.png",
  ]);
  expect(() => zipDirectory(directory.subarray(0, 20), 2)).toThrow();
  expect(() => zipDirectory(directory, 1201)).toThrow();
});
