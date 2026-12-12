/**
 * Cloudflare Access JWT verification (RS256 against the team JWKS). Fail closed.
 */

export function resetJwksCache() { jwksCache = { at: 0, keys: [] }; }

let jwksCache = { at: 0, keys: [] };

function b64urlToBytes(s) {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}

export async function verifyAccess(request, env) {
  const host = new URL(request.url).hostname;
  if (env.UNSAFE_DEV_NO_AUTH === "1" && (host === "localhost" || host === "127.0.0.1")) {
    return { email: "dev@localhost" };
  }
  if (!env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) {
    return { error: "Chưa cấu hình Cloudflare Access (ACCESS_TEAM_DOMAIN, ACCESS_AUD). Worker từ chối mọi truy cập." };
  }
  const jwt = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!jwt) return { error: "Thiếu vé đăng nhập Cloudflare Access." };
  const [h, p, sig] = jwt.split(".");
  if (!h || !p || !sig) return { error: "Vé đăng nhập không hợp lệ." };
  let header, payload;
  try {
    header = JSON.parse(new TextDecoder().decode(b64urlToBytes(h)));
    payload = JSON.parse(new TextDecoder().decode(b64urlToBytes(p)));
  } catch { return { error: "Vé đăng nhập không đọc được." }; }
  const team = env.ACCESS_TEAM_DOMAIN.replace(/^https?:\/\//, "").replace(/\/$/, "");
  if (header.alg !== "RS256") return { error: "Thuật toán vé không hợp lệ." };
  if (Date.now() - jwksCache.at > 3600_000 || !jwksCache.keys.some((k) => k.kid === header.kid)) {
    const r = await fetch(`https://${team}/cdn-cgi/access/certs`);
    if (!r.ok) return { error: "Không tải được khoá Cloudflare Access." };
    jwksCache = { at: Date.now(), keys: (await r.json()).keys || [] };
  }
  const jwk = jwksCache.keys.find((k) => k.kid === header.kid);
  if (!jwk) return { error: "Khoá ký vé không khớp." };
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64urlToBytes(sig), new TextEncoder().encode(`${h}.${p}`));
  if (!ok) return { error: "Chữ ký vé sai." };
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!aud.includes(env.ACCESS_AUD)) return { error: "Vé không dành cho ứng dụng này." };
  if (!payload.exp || payload.exp * 1000 < Date.now()) return { error: "Vé đã hết hạn, hãy đăng nhập lại." };
  if (payload.iss !== `https://${team}`) return { error: "Nơi cấp vé không đúng." };
  const email = String(payload.email || payload.common_name || "");
  const allow = (env.ALLOWED_EMAILS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (allow.length && !allow.includes(email.toLowerCase())) return { error: "Email này không được phép." };
  return { email };
}

