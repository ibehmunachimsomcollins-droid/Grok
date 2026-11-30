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
// Create the key here (only when missing) on the persistent disk so it survives
// restarts and the same key always encrypts/decrypts stored secrets.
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

# Grok owner-account seeding. GROK_PASSWORD holds the single shared login
# passphrase. On every boot this upserts the owner user, its credential
# account (so rotating the env var rotates the login), the instance_admin
# role, AND the personal "Grok" organization with owner membership so the
# app opens straight into the workspace. No invite links, no emails. On a
# brand-new database the tables do not exist yet (the server applies
# migrations on boot), so a failed seed is logged and the next restart seeds
# successfully.
echo "Render startup: seeding Grok owner account and organization..."
node --input-type=module <<'NODE'
import { randomBytes, scrypt as scryptCallback, randomUUID } from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(scryptCallback);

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
const dbUrl = process.env.DATABASE_URL;
const password = process.env.GROK_PASSWORD;
if (!dbUrl || !password) {
  console.error("Grok seed: DATABASE_URL or GROK_PASSWORD missing; skipping seed.");
  process.exit(0);
}
const sql = postgres(dbUrl, { max: 1, idle_timeout: 5, connect_timeout: 10, prepare: false });
try {
  const now = new Date();
  const email = "owner@grok.local";
  const salt = randomBytes(16).toString("hex");
  // better-auth's password hash format: "salt:hex(scrypt(password, salt, N=16384, r=16, p=1, 64))"
  const key = await scrypt(password.normalize("NFKC"), salt, 64, { N: 16384, r: 16, p: 1, maxmem: 512 * 1024 * 1024 });
  const hash = `${salt}:${key.toString("hex")}`;

  // Upsert the owner user: find by email, create if missing.
  const existing = await sql`select id from "user" where email = ${email} limit 1`;
  let userId = existing[0]?.id;
  if (!userId) {
    userId = randomUUID();
    await sql`insert into "user" (id, name, email, email_verified, created_at, updated_at)
              values (${userId}, 'Owner', ${email}, true, ${now}, ${now})`;
  }

  // Upsert the credential account: create if missing, refresh the hash if it
  // exists (so a GROK_PASSWORD rotation takes effect on the next boot).
  const account = await sql`select id from account where provider_id = 'credential' and user_id = ${userId} limit 1`;
  if (account[0]?.id) {
    await sql`update account set password = ${hash}, updated_at = ${now} where id = ${account[0].id}`;
  } else {
    await sql`insert into account (id, issuer, account_id, provider_id, user_id, password, created_at, updated_at)
              values (${randomUUID()}, 'local:credential', ${userId}, 'credential', ${userId}, ${hash}, ${now}, ${now})
              on conflict (provider_id, account_id) do update set password = ${hash}, updated_at = ${now}`;
  }

  // Grant instance_admin when no admin exists (first boot on a fresh or
  // admin-less database). If an admin was already claimed, the owner still
  // signs in — the instance keeps its existing admin alongside.
  const admins = await sql`select count(*)::int as n from instance_user_roles where role = 'instance_admin'`;
  if ((admins[0]?.n ?? 0) === 0) {
    await sql`insert into instance_user_roles (user_id, role, created_at, updated_at)
              values (${userId}, 'instance_admin', ${now}, ${now})
              on conflict (user_id, role) do nothing`;
    console.log("Grok seed: owner account created with instance_admin role.");
  } else {
    console.log("Grok seed: instance admin already present on this instance.");
  }

  // The workspace gate requires an active organization membership. Create the
  // personal "Grok" organization (only when no company exists yet) and make
  // the owner a member with the "owner" membership role.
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
    // Ensure the owner has an active membership in at least one company.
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
} catch (err) {
  console.error(`Grok seed: seed did not complete (a brand-new database applies migrations on first boot; a restart seeds it): ${err instanceof Error ? err.message : String(err)}`);
} finally {
  await sql.end({ timeout: 5 }).catch(() => {});
}
NODE

exec node server/dist-runtime/index.mjs
