import { createHash } from "node:crypto";

// PHP-style urlencode: uppercase hex, spaces as '+'
function phpUrlencode(value: string): string {
  return encodeURIComponent(value)
    .replace(/%[0-9a-f]{2}/g, (m) => m.toUpperCase())
    .replace(/%20/g, "+")
    .replace(/[!*'()~]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
}

function md5(value: string): string {
  return createHash("md5").update(value).digest("hex");
}

// Payfast signs the notification exactly as posted: every field before `signature`,
// in order, INCLUDING empty ones. Dropping empty fields makes every signature mismatch.
export function rawParamString(body: string): string {
  return body
    .split("&")
    .filter((pair) => pair !== "" && !pair.startsWith("signature="))
    .join("&");
}

export function isValidItnSignature(body: string, passphrase: string): boolean {
  const params = new URLSearchParams(body);
  const received = (params.get("signature") || "").toLowerCase();
  if (!received) return false;
  const suffix = passphrase ? `&passphrase=${phpUrlencode(passphrase)}` : "";
  const reEncoded = [...params.entries()]
    .filter(([k]) => k !== "signature")
    .map(([k, v]) => `${k}=${phpUrlencode(v)}`)
    .join("&");
  return [md5(rawParamString(body) + suffix), md5(reEncoded + suffix)].includes(received);
}
