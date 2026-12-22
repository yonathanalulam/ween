// Requires a narrowly scoped Cloudflare API token supplied through a private file.
// Never enables a paid plan, creates a container, or provisions storage products.
import fs from "node:fs/promises";
import { execFileSync } from "node:child_process";
const tokenFile = process.argv[2],
  account = process.env.CLOUDFLARE_ACCOUNT_ID,
  owner = process.env.WEEN_OWNER_EMAIL;
if (
  !tokenFile ||
  !account ||
  !owner ||
  !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(owner)
)
  throw new Error(
    "Provide the private token file, CLOUDFLARE_ACCOUNT_ID, and WEEN_OWNER_EMAIL.",
  );
const token = (await fs.readFile(tokenFile, "utf8")).trim();
const base = `https://api.cloudflare.com/client/v4/accounts/${account}`;
async function cf(path, method = "GET", body) {
  const response = await fetch(base + path, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json();
  if (!response.ok || !data.success) {
    const error = new Error(
      `Cloudflare ${method} ${path}: HTTP ${response.status}; error codes ${(data.errors || []).map((e) => e.code).join(",")}`,
    );
    error.status = response.status;
    throw error;
  }
  return data.result;
}
let organization;
try {
  organization = await cf("/access/organizations");
} catch (error) {
  if (error.status !== 404) throw error;
  organization = await cf("/access/organizations", "POST", {
    name: "Ween private reading room",
    auth_domain: `ween-${account.slice(0, 12)}.cloudflareaccess.com`,
    session_duration: "168h",
  });
}
const providers = await cf("/access/identity_providers");
let otp = providers.find((p) => p.type === "onetimepin");
if (!otp)
  otp = await cf("/access/identity_providers", "POST", {
    name: "Ween email PIN",
    type: "onetimepin",
    config: {},
  });
let project;
try {
  project = await cf("/pages/projects/ween");
} catch (error) {
  if (error.status !== 404) throw error;
  project = await cf("/pages/projects", "POST", {
    name: "ween",
    production_branch: "main",
  });
}
const domain = project.subdomain || "ween.pages.dev";
const apps = await cf("/access/apps");
let app = apps.find((a) => a.domain === domain);
const config = {
  name: "Ween private reading room",
  type: "self_hosted",
  domain,
  session_duration: "168h",
  allowed_idps: [otp.id],
  auto_redirect_to_identity: true,
  app_launcher_visible: false,
  http_only_cookie_attribute: true,
  same_site_cookie_attribute: "lax",
  policies: [
    {
      name: "Invited Ween readers",
      decision: "allow",
      include: [{ email: { email: owner.toLowerCase() } }],
    },
  ],
};
if (app) app = await cf(`/access/apps/${app.id}`, "PUT", config);
else app = await cf("/access/apps", "POST", config);
if (!app.aud || !organization.auth_domain)
  throw new Error(
    "Access setup did not return a valid audience and team domain. Deployment stopped.",
  );
const env_vars = {
  ACCESS_TEAM_DOMAIN: { type: "secret_text", value: organization.auth_domain },
  ACCESS_AUD: { type: "secret_text", value: app.aud },
  ALLOWED_EMAILS: { type: "secret_text", value: owner.toLowerCase() },
};
const settings = {
  env_vars,
  compatibility_date: "2026-12-01",
  compatibility_flags: ["nodejs_compat"],
  fail_open: false,
  limits: { cpu_ms: 10 },
};
await cf("/pages/projects/ween", "PATCH", {
  deployment_configs: { production: settings, preview: settings },
});
console.log("Private email access configured. Deploying the free Pages site.");
execFileSync(
  process.execPath,
  [
    "node_modules/wrangler/bin/wrangler.js",
    "pages",
    "deploy",
    "dist",
    "--project-name",
    "ween",
    "--branch",
    "main",
  ],
  {
    stdio: "inherit",
    env: {
      ...process.env,
      CLOUDFLARE_API_TOKEN: token,
      CLOUDFLARE_ACCOUNT_ID: account,
    },
  },
);
const response = await fetch(`https://${domain}/api/health`, {
  redirect: "manual",
});
if (![302, 303, 401, 403].includes(response.status))
  throw new Error(
    `Privacy verification failed: anonymous request returned ${response.status}.`,
  );
console.log(
  `Private deployment: https://${domain}; anonymous access blocked (${response.status}).`,
);
