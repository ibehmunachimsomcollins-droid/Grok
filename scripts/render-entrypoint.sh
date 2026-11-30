#!/bin/sh
set -eu

# Render's persistent disk is mounted at /paperclip. Regenerate the config on
# every boot (not just the first) from the environment so a DATABASE_URL change
# takes effect on the next restart — the config is fully derived from env vars,
# so this is idempotent.
export PAPERCLIP_HOME="${PAPERCLIP_HOME:-/paperclip}"
config_dir="$PAPERCLIP_HOME/instances/default"
config_file="$config_dir/config.json"
mkdir -p "$config_dir"

node --input-type=module <<'NODE'
import { existsSync, mkdirSync, writeFileSync, linkSync, unlinkSync } from "node:fs";
import { randomBytes } from "node:crypto";
import path from "node:path";

const home = process.env.PAPERCLIP_HOME || "/paperclip";
const configPath = path.join(home, "instances", "default", "config.json");
const publicUrl = process.env.PAPERCLIP_AUTH_PUBLIC_BASE_URL || process.env.PAPERCLIP_PUBLIC_URL;
const dbUrl = process.env.DATABASE_URL;
if (!dbUrl) {
  console.error("Render startup: DATABASE_URL is required for the hosted PostgreSQL deployment.");
  process.exit(1);
}
if (!publicUrl) {
  console.error("Render startup: set PAPERCLIP_AUTH_PUBLIC_BASE_URL or PAPERCLIP_PUBLIC_URL to the service's https URL.");
  process.exit(1);
}
const config = {
  $meta: { version: 1, updatedAt: new Date().toISOString(), source: "configure" },
  database: {
    mode: "postgres",
    connectionString: dbUrl,
    embeddedPostgresDataDir: path.join(home, "instances", "default", "db"),
    embeddedPostgresPort: 54329,
    backup: { enabled: false, intervalMinutes: 60, retentionDays: 7, dir: path.join(home, "instances", "default", "data", "backups") }
  },
  logging: { mode: "file", logDir: path.join(home, "instances", "default", "logs") },
  server: {
    deploymentMode: "authenticated",
    exposure: "public",
    bind: "lan",
    host: "0.0.0.0",
    port: Number(process.env.PORT || 3100),
    allowedHostnames: [],
    serveUi: true
  },
  auth: { baseUrlMode: "explicit", publicBaseUrl: publicUrl, disableSignUp: true },
  telemetry: { enabled: true },
  storage: { provider: "local_disk", localDisk: { baseDir: path.join(home, "instances", "default", "data", "storage") }, s3: { bucket: "paperclip", region: "us-east-1", prefix: "", forcePathStyle: false } },
  secrets: { provider: "local_encrypted", strictMode: true, localEncrypted: { keyFilePath: path.join(home, "instances", "default", "secrets", "master.key") } }
};
writeFileSync(configPath, JSON.stringify(config, null, 2), { mode: 0o600 });
console.log("Render startup: wrote persistent Grok configuration from environment.");

// The agent-run setup path opens the secrets key store read-only and fails the
// whole run with "Secrets master key file is missing" when the key file does
// not exist yet. The server only creates the file lazily on the first managed
// secret write, which an agent run never reaches because setup fails first.
// Create the key here (only when missing) so this boot's secret writes work.
// NOTE: on Render's free tier /paperclip is EPHEMERAL, so a new key is
// generated on every boot. Any credential stored by a previous boot (e.g. the
// OpenRouter API key in the AI connection) is then undecryptable. Phase 2 of
// this script compensates by re-registering the AI connection on every boot,
// so the stored credential is always encrypted with the current boot's key.
const keyPath = config.secrets.localEncrypted.keyFilePath;
if (!existsSync(keyPath)) {
  mkdirSync(path.dirname(keyPath), { recursive: true });
  const generated = randomBytes(32);
  const temporaryPath = `${keyPath}.${process.pid}.${randomBytes(12).toString("hex")}.tmp`;
  writeFileSync(temporaryPath, generated.toString("base64"), { encoding: "utf8", mode: 0o600, flag: "wx" });
  try {
    linkSync(temporaryPath, keyPath);
  } catch (err) {
    if ((err && err.code) !== "EEXIST") throw err;
  } finally {
    try { unlinkSync(temporaryPath); } catch { /* already moved */ }
  }
  console.log("Render startup: generated new secrets master key.");
} else {
  console.log("Render startup: secrets master key already present.");
}
NODE

# Start the server in the background so migrations and API routes come up, then
# seed through the app's own HTTP API. PID 1 stays this script; forward stop
# signals so Render deploys and restarts terminate the server cleanly.
node server/dist-runtime/index.mjs &
SERVER_PID=$!
trap 'kill -TERM "$SERVER_PID" 2>/dev/null || true' TERM INT

# Grok boot seeding, phase 2 (runs after the server is up so the app's own
# validation and encryption do the real work):
#   1. Upsert the owner account (owner@grok.local) with GROK_PASSWORD, the
#      instance_admin role, and the Grok organization — direct DB writes.
#   2. Sign in as the owner through the real sign-in endpoint (captures the
#      session cookie; no cookie-name guessing).
#   3. Remove any existing AI connections for the company and re-register
#      OPENROUTER_API_KEY as the owner's personal OpenRouter connection for
#      all agents. Re-registration happens on EVERY boot because the secrets
#      master key is ephemeral on Render's free tier: a credential saved by an
#      earlier boot cannot be decrypted by this boot's key, so re-saving it
#      with the current key is the only way the agent can actually use it.
#   4. Set it as the personal default, then sign out.
# A rotation of GROK_PASSWORD or OPENROUTER_API_KEY takes effect on the next
# boot automatically.
node --input-type=module <<'NODE'
import { randomBytes, scrypt as scryptCallback, randomUUID } from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(scryptCallback);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const port = Number(process.env.PORT || 3100);
const publicUrl = (process.env.PAPERCLIP_AUTH_PUBLIC_BASE_URL || process.env.PAPERCLIP_PUBLIC_URL || "").replace(/\/+$/, "");
// The board-mutation CSRF guard trusts an Origin that matches the request Host
// or PAPERCLIP_PUBLIC_URL. Calling over loopback with the public Origin fails
// ("Board mutation requires trusted browser origin") because the Host header is
// 127.0.0.1. The guard also accepts PAPERCLIP_PUBLIC_URL verbatim, so send the
// public Origin with a Host that matches it: request the API through the
// public URL when it is known, and loopback otherwise.
const apiBase = publicUrl || `http://127.0.0.1:${port}`;
const email = "owner@grok.local";
const password = process.env.GROK_PASSWORD;
const openRouterKey = process.env.OPENROUTER_API_KEY;

let postgres;
try {
  postgres = (await import("postgres")).default;
} catch {
  try {
    const fs = await import("node:fs");
    const pnpmDir = "/app/node_modules/.pnpm";
    const candidate = fs.readdirSync(pnpmDir).find((entry) => entry.startsWith("postgres@"));
    if (!candidate) throw new Error("postgres package not found under " + pnpmDir);
    postgres = (await import(`${pnpmDir}/${candidate}/node_modules/postgres/src/index.js`)).default;
  } catch (fallbackErr) {
    console.error(`Grok seed: postgres driver not resolvable in this image; skipping seed. (${fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr)})`);
    process.exit(0);
  }
}

// ---- 0. Wait for the server (migrations + API) ------------------------------
let healthy = false;
for (let attempt = 0; attempt < 120; attempt++) {
  try {
    const res = await fetch(`${apiBase}/api/health`);
    if (res.ok) { healthy = true; break; }
  } catch { /* not up yet */ }
  await sleep(2500);
}
if (!healthy) {
  console.error("Grok seed: server did not become healthy in time; skipping seed (it runs again on the next restart).");
  process.exit(0);
}

const dbUrl = process.env.DATABASE_URL;
const sql = postgres(dbUrl, { max: 1, idle_timeout: 5, connect_timeout: 10, prepare: false });

async function signIn() {
  const res = await fetch(`${apiBase}/api/auth/sign-in/email`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(publicUrl ? { Origin: publicUrl } : {}),
    },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`sign-in failed (${res.status}): ${body.slice(0, 200)}`);
  }
  const cookies = (res.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]);
  if (!cookies.length) throw new Error("sign-in returned no session cookie");
  return cookies.join("; ");
}

async function api(cookie, method, path, body) {
  const res = await fetch(`${apiBase}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      Cookie: cookie,
      ...(publicUrl ? { Origin: publicUrl, Referer: `${publicUrl}/` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const payload = await res.json().catch(() => null);
  return { status: res.status, ok: res.ok, payload };
}

try {
  // ---- 1. Owner account + organization (direct DB, idempotent) -------------
  if (!dbUrl || !password) {
    console.error("Grok seed: DATABASE_URL or GROK_PASSWORD missing; skipping seed.");
  } else {
    const now = new Date();
    const salt = randomBytes(16).toString("hex");
    // better-auth's password hash format: "salt:hex(scrypt(password, salt, N=16384, r=16, p=1, 64))"
    const key = await scrypt(password.normalize("NFKC"), salt, 64, { N: 16384, r: 16, p: 1, maxmem: 512 * 1024 * 1024 });
    const hash = `${salt}:${key.toString("hex")}`;

    const existing = await sql`select id from "user" where email = ${email} limit 1`;
    let userId = existing[0]?.id;
    if (!userId) {
      userId = randomUUID();
      await sql`insert into "user" (id, name, email, email_verified, created_at, updated_at)
                values (${userId}, 'Owner', ${email}, true, ${now}, ${now})`;
    }
    const account = await sql`select id from account where provider_id = 'credential' and user_id = ${userId} limit 1`;
    if (account[0]?.id) {
      await sql`update account set password = ${hash}, updated_at = ${now} where id = ${account[0].id}`;
    } else {
      await sql`insert into account (id, issuer, account_id, provider_id, user_id, password, created_at, updated_at)
                values (${randomUUID()}, 'local:credential', ${userId}, 'credential', ${userId}, ${hash}, ${now}, ${now})
                on conflict (provider_id, account_id) do update set password = ${hash}, updated_at = ${now}`;
    }
    await sql`insert into instance_user_roles (user_id, role, created_at, updated_at)
              values (${userId}, 'instance_admin', ${now}, ${now})
              on conflict (user_id, role) do nothing`;

    const companyCount = await sql`select count(*)::int as n from companies`;
    if ((companyCount[0]?.n ?? 0) === 0) {
      const companyId = randomUUID();
      await sql`insert into companies (id, name, description, status, issue_prefix, issue_counter, created_at, updated_at)
                values (${companyId}, 'Grok', 'Personal Grok workspace', 'active', 'GRK', 0, ${now}, ${now})`;
      await sql`insert into company_memberships (company_id, principal_type, principal_id, status, membership_role, created_at, updated_at)
                values (${companyId}, 'user', ${userId}, 'active', 'owner', ${now}, ${now})
                on conflict (company_id, principal_type, principal_id) do nothing`;
      console.log("Grok seed: Grok organization created with owner membership.");
    } else {
      const membership = await sql`select count(*)::int as n from company_memberships
                                    where principal_type = 'user' and principal_id = ${userId} and status = 'active'`;
      if ((membership[0]?.n ?? 0) === 0) {
        const anyCompany = await sql`select id from companies where status = 'active' order by created_at asc limit 1`;
        if (anyCompany[0]?.id) {
          await sql`insert into company_memberships (company_id, principal_type, principal_id, status, membership_role, created_at, updated_at)
                    values (${anyCompany[0].id}, 'user', ${userId}, 'active', 'owner', ${now}, ${now})
                    on conflict (company_id, principal_type, principal_id) do nothing`;
          console.log("Grok seed: owner membership added to the existing organization.");
        }
      } else {
        console.log("Grok seed: owner already has an active organization membership.");
      }
    }

    // ---- 2-4. Re-register the AI connection through the app's own API --------
    if (!openRouterKey) {
      console.log("Grok seed: OPENROUTER_API_KEY not set; leaving existing AI connections untouched.");
    } else {
      const [company] = await sql`select id from companies where status = 'active' order by created_at asc limit 1`;
      if (!company?.id) {
        console.log("Grok seed: no active company yet; AI connection will register on the next boot.");
      } else {
        const companyId = company.id;

        // Remove every existing AI connection for this company so the new one
        // is saved with THIS boot's master key. The ephemeral disk means a key
        // saved by an earlier boot can no longer be decrypted; deleting and
        // re-creating is the only way the credential stays usable. Tables
        // follow the schema in packages/db: tool_connections,
        // connection_grants, connection_grant_members,
        // tool_connection_installs, ai_provider_defaults.
        const stale = await sql`select count(*)::int as n from tool_connections
                                 where company_id = ${companyId} and connection_purpose = 'ai'`;
        if ((stale[0]?.n ?? 0) > 0) {
          // ai_provider_defaults references connection_grants (constraint
          // ai_provider_defaults_company_grant_fk), so the defaults MUST be
          // deleted before the grants or the delete violates the FK and the
          // whole seed aborts.
          await sql`delete from ai_provider_defaults where company_id = ${companyId}`;
          await sql`delete from tool_connection_installs
                    where connection_id in (
                      select id from tool_connections
                      where company_id = ${companyId} and connection_purpose = 'ai')`;
          await sql`delete from connection_grant_members
                    where grant_id in (
                      select id from connection_grants
                      where connection_id in (
                        select id from tool_connections
                        where company_id = ${companyId} and connection_purpose = 'ai'))`;
          await sql`delete from connection_grants
                    where connection_id in (
                      select id from tool_connections
                      where company_id = ${companyId} and connection_purpose = 'ai')`;
          await sql`delete from tool_connections
                    where company_id = ${companyId} and connection_purpose = 'ai'`;
          console.log(`Grok seed: removed ${stale[0].n} stale AI connection(s) encrypted with an earlier boot's key.`);
        }

        const cookie = await signIn();
        console.log("Grok seed: signed in as the owner to register the AI connection.");
        const created = await api(cookie, "POST", `/api/companies/${companyId}/ai-connections`, {
          provider: "openrouter",
          method: "api_key",
          name: "OpenRouter",
          ownership: "personal",
          apiKey: openRouterKey,
          allAgents: true,
          agentIds: [],
        });
        if (!created.ok || !created.payload?.grantId) {
          console.error(`Grok seed: AI connection registration failed (${created.status}): ${JSON.stringify(created.payload).slice(0, 300)}`);
        } else {
          const defaulted = await api(cookie, "PUT", `/api/companies/${companyId}/ai-connections/default`, {
            grantId: created.payload.grantId,
          });
          if (!defaulted.ok) {
            console.error(`Grok seed: setting the personal default failed (${defaulted.status}): ${JSON.stringify(defaulted.payload).slice(0, 300)}`);
          } else {
            console.log("Grok seed: OpenRouter registered as the owner's default AI connection for all agents.");
          }
        }
        await api(cookie, "POST", "/api/auth/sign-out", {}).catch(() => {});
      }
    }
  }
} catch (err) {
  console.error(`Grok seed: did not complete (it is idempotent and runs again on the next restart): ${err instanceof Error ? err.message : String(err)}`);
} finally {
  await sql.end({ timeout: 5 }).catch(() => {});
}
NODE

wait "$SERVER_PID"
