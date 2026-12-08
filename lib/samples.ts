import type { RiskTier } from "./types";

export interface Sample {
  id: string;
  name: string;
  hint: string;
  diff: string;
  expectedTiers: RiskTier[];
  expectedSignals: string[];
  forbiddenSignals: string[];
}

/**
 * Authored fixtures. They double as the demo content and as the evaluation set,
 * so a rule change that quietly stops firing is visible in the Eval tab.
 * They are illustrative, not a benchmark of real-world diffs.
 */
export const SAMPLES: Sample[] = [
  {
    id: "auth-session",
    name: "Session validation rewrite",
    hint: "Auth code, no tests",
    expectedTiers: ["moderate", "high"],
    expectedSignals: ["sensitive-path", "missing-tests"],
    forbiddenSignals: ["secret-exposure"],
    diff: `diff --git a/src/auth/session.ts b/src/auth/session.ts
index 8f2a1c3..b71d9e4 100644
--- a/src/auth/session.ts
+++ b/src/auth/session.ts
@@ -14,9 +14,15 @@ export interface Session {
   userId: string;
 }
 
-export function validateSession(token: string): Session | null {
-  if (!token) return null;
-  const payload = decode(token);
-  return payload ? { userId: payload.sub } : null;
+export function validateSession(token: string): Session | null {
+  if (!token) return null;
+  const payload = decode(token, { verifyExpiry: false });
+  if (!payload) return null;
+  if (!payload.sub) return null;
+  return { userId: payload.sub, issuedAt: payload.iat };
 }
diff --git a/src/middleware.ts b/src/middleware.ts
index 1a2b3c4..5d6e7f8 100644
--- a/src/middleware.ts
+++ b/src/middleware.ts
@@ -8,6 +8,12 @@ export function middleware(req: NextRequest) {
   const token = req.cookies.get("sid")?.value;
-  if (!token) return NextResponse.redirect("/login");
+  if (!token) {
+    return NextResponse.redirect("/login");
+  }
+  const session = validateSession(token);
+  if (!session) {
+    return NextResponse.redirect("/login?reason=expired");
+  }
   return NextResponse.next();
 }
`,
  },
  {
    id: "migration-deps",
    name: "Schema migration + new dependency",
    hint: "Irreversible SQL, lockfile churn",
    expectedTiers: ["high", "critical"],
    expectedSignals: ["db-migration", "dependency-change", "lockfile-churn", "missing-tests"],
    forbiddenSignals: ["secret-exposure"],
    diff: `diff --git a/db/migrations/0007_add_org_member_role.sql b/db/migrations/0007_add_org_member_role.sql
new file mode 100644
index 0000000..a1b2c3d
--- /dev/null
+++ b/db/migrations/0007_add_org_member_role.sql
@@ -0,0 +1,12 @@
+ALTER TABLE organization_members
+  ADD COLUMN role TEXT NOT NULL DEFAULT 'member';
+
+CREATE INDEX idx_org_members_role
+  ON organization_members (role);
+
+UPDATE organization_members
+  SET role = 'admin'
+  WHERE user_id IN (
+    SELECT user_id FROM organizations WHERE owner_id = user_id
+  );
diff --git a/package.json b/package.json
index 4f1d2aa..9c7b3e1 100644
--- a/package.json
+++ b/package.json
@@ -18,6 +18,7 @@
     "jose": "5.2.0",
+    "pino": "9.4.0",
     "zod": "3.23.8"
   },
   "devDependencies": {
diff --git a/package-lock.json b/package-lock.json
index 11aa22b..33cc44d 100644
--- a/package-lock.json
+++ b/package-lock.json
@@ -1203,6 +1203,14 @@
     "node_modules/pino": {
       "version": "9.4.0",
       "resolved": "https://registry.npmjs.org/pino/-/pino-9.4.0.tgz",
       "integrity": "sha512-abc123",
       "dependencies": {
         "thread-stream": "^3.0.0"
       }
     },
`,
  },
  {
    id: "docs-only",
    name: "Docs refresh",
    hint: "No code touched",
    expectedTiers: ["low"],
    expectedSignals: [],
    forbiddenSignals: ["missing-tests", "secret-exposure", "sensitive-path", "large-change"],
    diff: `diff --git a/README.md b/README.md
index 2b3c4d5..6e7f8a9 100644
--- a/README.md
+++ b/README.md
@@ -3,6 +3,7 @@
 ## Getting started
 
+Run \`npm install\` before \`npm run dev\`.
+
 Copy \`.env.example\` to \`.env\` and fill in the database URL.
 
diff --git a/docs/architecture.md b/docs/architecture.md
new file mode 100644
index 0000000..c1d2e3f
--- /dev/null
+++ b/docs/architecture.md
@@ -0,0 +1,9 @@
+# Architecture
+
+The API is a single Next.js app.
+
+- Pages call route handlers under \`app/api\`.
+- The database is PostgreSQL behind a typed client.
+- Background work runs in the worker process.
`,
  },
  {
    id: "test-covered",
    name: "Bugfix with regression test",
    hint: "Small, covered",
    expectedTiers: ["low"],
    expectedSignals: [],
    forbiddenSignals: ["missing-tests", "secret-exposure", "deleted-tests"],
    diff: `diff --git a/src/lib/parseDuration.ts b/src/lib/parseDuration.ts
index 77aa11b..88bb22c 100644
--- a/src/lib/parseDuration.ts
+++ b/src/lib/parseDuration.ts
@@ -6,7 +6,9 @@ const UNITS: Record<string, number> = {
 export function parseDuration(input: string): number {
   const match = input.trim().match(/^(\\d+)\\s*([smhd])$/i);
   if (!match) return Number.NaN;
-  return Number(match[1]) * UNITS[match[2].toLowerCase()];
+  const value = Number(match[1]);
+  if (!Number.isFinite(value) || value < 0) return Number.NaN;
+  return value * UNITS[match[2].toLowerCase()];
 }
diff --git a/tests/parseDuration.test.ts b/tests/parseDuration.test.ts
index 99cc33d..aabb44e 100644
--- a/tests/parseDuration.test.ts
+++ b/tests/parseDuration.test.ts
@@ -12,4 +12,8 @@ describe("parseDuration", () => {
   it("parses hours", () => {
     expect(parseDuration("2h")).toBe(7200000);
   });
+
+  it("rejects negative values", () => {
+    expect(Number.isNaN(parseDuration("-4h"))).toBe(true);
+  });
 });
`,
  },
  {
    id: "leaked-key",
    name: "Billing key committed",
    hint: "Credential plus dynamic eval",
    expectedTiers: ["critical"],
    expectedSignals: ["secret-exposure", "sensitive-path", "dangerous-exec", "missing-tests"],
    forbiddenSignals: [],
    diff: `diff --git a/src/config/stripe.ts b/src/config/stripe.ts
index 12ab34c..56cd78e 100644
--- a/src/config/stripe.ts
+++ b/src/config/stripe.ts
@@ -1,4 +1,7 @@
+const stripeSecret = "sk_live_51Hq8mZ2KxVbN7pLrT4wY";
+const currency = "usd";
+
 export const stripeConfig = {
-  apiVersion: "2024-06-20",
+  apiVersion: "2025-01-27",
 };
diff --git a/src/api/webhooks/stripe.ts b/src/api/webhooks/stripe.ts
index 33dd44e..55ff66a 100644
--- a/src/api/webhooks/stripe.ts
+++ b/src/api/webhooks/stripe.ts
@@ -10,6 +10,9 @@ export async function handleStripeEvent(req: Request) {
   const body = await req.text();
   const event = JSON.parse(body);
 
+  const handler = eval(event.type);
+  await handler(event);
+
   return new Response("ok");
 }
`,
  },
  {
    id: "infra-deploy",
    name: "Production deploy workflow",
    hint: "Docker + CI pipeline",
    expectedTiers: ["moderate", "high"],
    expectedSignals: ["infra-config", "deploy-pipeline", "missing-tests"],
    forbiddenSignals: ["secret-exposure"],
    diff: `diff --git a/Dockerfile b/Dockerfile
index 5a6b7c8..9d0e1f2 100644
--- a/Dockerfile
+++ b/Dockerfile
@@ -2,7 +2,9 @@ FROM node:22-alpine
 WORKDIR /app
 COPY package*.json ./
-RUN npm ci --omit=dev
+RUN npm ci
+RUN npm install -g pnpm
 COPY . .
 EXPOSE 3000
 CMD ["node", "server.js"]
diff --git a/.github/workflows/deploy.yml b/.github/workflows/deploy.yml
index 3f4e5d6..7c8b9a0 100644
--- a/.github/workflows/deploy.yml
+++ b/.github/workflows/deploy.yml
@@ -12,6 +12,10 @@ jobs:
       - uses: actions/checkout@v4
 
+      - name: Deploy to production
+        run: ./scripts/deploy.sh --env prod --force
+        env:
+          AWS_SECRET_ACCESS_KEY: \${{ secrets.AWS_SECRET_ACCESS_KEY }}
+
       - name: Notify
         run: ./scripts/notify.sh
`,
  },
];

export function findSample(id: string): Sample | undefined {
  return SAMPLES.find((sample) => sample.id === id);
}
