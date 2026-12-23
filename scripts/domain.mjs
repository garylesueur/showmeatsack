#!/usr/bin/env node
/**
 * Point a custom domain at one published page.
 *
 *   pnpm domain attach example.com <share id or view link>
 *   pnpm domain status example.com
 *   pnpm domain detach example.com
 *
 * Reads OPERATOR_TOKEN from the shell, or from the Production 1Password item.
 * SHOWMEATSACK_URL targets another server; that never uses the Production token.
 */

import { execFileSync } from "node:child_process";

const PRODUCTION = "https://show.imeatsack.com";
const origin = (process.env.SHOWMEATSACK_URL || PRODUCTION).replace(/\/$/, "");
const [action, domain, share] = process.argv.slice(2);

function fail(message) {
  console.error(message);
  process.exit(1);
}

if (
  !["attach", "status", "detach"].includes(action) ||
  !domain ||
  (action === "attach") !== Boolean(share)
) {
  fail(
    "Usage: pnpm domain attach <domain> <share id or view link>\n" +
      "       pnpm domain status|detach <domain>",
  );
}

function operatorToken() {
  if (process.env.OPERATOR_TOKEN) return process.env.OPERATOR_TOKEN;
  if (origin !== PRODUCTION) fail("Set OPERATOR_TOKEN for this server.");
  const vault = process.env.OP_VAULT || "mep374l3cpdtzwibf5fswsimbi";
  try {
    return execFileSync("op", ["read", `op://${vault}/gzow46cckd6yenaplpsv3mre6y/OPERATOR_TOKEN`], {
      encoding: "utf8",
    }).trim();
  } catch {
    return fail("Could not read OPERATOR_TOKEN from the Production 1Password item.");
  }
}

const shareId = share?.match(/\/s\/([^/?#]+)/)?.[1] ?? share;
const response = await fetch(`${origin}/api/v1/domains/${encodeURIComponent(domain)}`, {
  method: { attach: "PUT", status: "GET", detach: "DELETE" }[action],
  headers: { Authorization: `Bearer ${operatorToken()}`, "Content-Type": "application/json" },
  body: action === "attach" ? JSON.stringify({ shareId }) : undefined,
});
const result = await response.json().catch(() => null);
if (!response.ok) {
  fail(result?.error?.message ?? `Request failed (${response.status}).`);
}

if (action === "detach") {
  console.log(
    `${result.domain} no longer shows a page. If no other domain points at that page, it expires in 30 days.\n` +
      "Remove the domain from the Show project on Vercel too.",
  );
} else {
  console.log(`${result.url} → ${result.viewUrl} (${result.status})`);
}
if (action === "attach") {
  console.log(
    `\nIf ${result.domain} is new, add it to the Show project on Vercel and set the DNS record Vercel gives you:\n` +
      `  vercel domains add ${result.domain}`,
  );
}
