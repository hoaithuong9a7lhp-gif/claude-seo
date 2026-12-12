// node --test cloudflare/test/auth.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { verifyAccess, resetJwksCache } from "../src/auth.js";

const TEAM = "team.cloudflareaccess.com", AUD = "aud-123";
const enc = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");

async function setup() {
  const kp = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
  const jwk = { ...(await crypto.subtle.exportKey("jwk", kp.publicKey)), kid: "k1" };
  globalThis.fetch = async (url) => {
    assert.equal(url, `https://${TEAM}/cdn-cgi/access/certs`);
    return { ok: true, json: async () => ({ keys: [jwk] }) };
  };
  resetJwksCache();
  return async (payload, header = { alg: "RS256", kid: "k1" }) => {
    const data = `${enc(header)}.${enc(payload)}`;
    const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", kp.privateKey, new TextEncoder().encode(data));
    return `${data}.${Buffer.from(sig).toString("base64url")}`;
  };
}
const req = (jwt, host = "claude-seo-control.x.workers.dev") =>
  new Request(`https://${host}/`, { headers: jwt ? { "Cf-Access-Jwt-Assertion": jwt } : {} });
const env = { ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD };
const good = () => ({ aud: [AUD], email: "me@x.com", iss: `https://${TEAM}`, exp: Math.floor(Date.now() / 1000) + 600 });

test("fails closed without configuration", async () => {
  assert.ok((await verifyAccess(req(null), {})).error);
});
test("dev bypass only on localhost", async () => {
  assert.equal((await verifyAccess(req(null, "127.0.0.1:8788"), { UNSAFE_DEV_NO_AUTH: "1" })).email, "dev@localhost");
  assert.ok((await verifyAccess(req(null), { UNSAFE_DEV_NO_AUTH: "1" })).error);
});
test("valid token passes, tampered ones fail", async () => {
  const sign = await setup();
  assert.equal((await verifyAccess(req(await sign(good())), env)).email, "me@x.com");
  assert.ok((await verifyAccess(req(null), env)).error);
  assert.ok((await verifyAccess(req(await sign({ ...good(), aud: ["other"] })), env)).error);
  assert.ok((await verifyAccess(req(await sign({ ...good(), exp: 1 })), env)).error);
  assert.ok((await verifyAccess(req(await sign({ ...good(), iss: "https://evil" })), env)).error);
  assert.ok((await verifyAccess(req(await sign(good(), { alg: "none", kid: "k1" })), env)).error);
  const t = await sign(good());
  const [h, , s] = t.split(".");
  assert.ok((await verifyAccess(req(`${h}.${enc({ ...good(), email: "attacker@x.com" })}.${s}`), env)).error);
  assert.ok((await verifyAccess(req(await sign(good())), { ...env, ALLOWED_EMAILS: "boss@x.com" })).error);
});
