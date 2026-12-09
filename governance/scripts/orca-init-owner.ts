import { randomUUID } from "node:crypto";
import pg from "pg";
import { hashPassword } from "../packages/base/accounts/kdf.js";
import { loadBundleUiProjection } from "@workloom/base/bundles";

async function main() {
  const connectionString = process.env.DATABASE_URL;
  const email = process.env.TIGERTEST_OWNER_EMAIL?.trim().toLowerCase() ?? "";
  const slug = process.env.TIGERTEST_WORKSPACE_SLUG?.trim() ?? "";
  const name = process.env.TIGERTEST_WORKSPACE_NAME?.trim() ?? "";
  const password = process.env.TIGERTEST_OWNER_PASSWORD ?? "";
  if (!connectionString || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email) || email.length > 254
      || !/^[a-z0-9][a-z0-9-]{2,39}$/u.test(slug) || !name || name.length > 100
      || password.length < 12 || password.length > 128) {
    throw new Error("需要数据库连接、邮箱、工作区名称与标识，以及 12 至 128 字符的密码");
  }

  const { bundleId } = loadBundleUiProjection("trading");
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    await client.query("BEGIN");
    try {
      await client.query("SELECT pg_advisory_xact_lock(hashtext('tigertest-orca-first-owner'))");
      const existing = await client.query<{ slug: string; email: string | null }>(
        `SELECT w.slug, a.email FROM workspaces w
         LEFT JOIN members m ON m.workspace_id=w.id AND m.role='owner' AND m.status='active'
         LEFT JOIN accounts a ON a.id=m.account_id AND a.status='active'`,
      );
      if (existing.rows.length === 0) {
        const account = randomUUID();
        const tenant = randomUUID();
        const workspace = randomUUID();
        await client.query("INSERT INTO accounts (id,email,display_name,password_hash) VALUES ($1,$2,$3,$4)",
          [account, email, name, hashPassword(password)]);
        await client.query("INSERT INTO tenants (id,name,plan) VALUES ($1,$2,'pro')", [tenant, name]);
        await client.query("INSERT INTO workspaces (id,tenant_id,name,slug,industry,bundle_id,is_example) VALUES ($1,$2,$3,$4,$5,$5,false)",
          [workspace, tenant, name, slug, bundleId]);
        await client.query("INSERT INTO bundle_installs (id, workspace_id, bundle_id, status) VALUES ($1,$2,$3,'active')",
          [randomUUID(), workspace, bundleId]);
        await client.query("INSERT INTO members (id,workspace_id,member_no,name,role,account_id,status) VALUES ($1,$2,'MEM-001',$3,'owner',$4,'active')",
          [randomUUID(), workspace, name, account]);
      } else if (existing.rows.length !== 1 || existing.rows[0]?.slug !== slug || existing.rows[0]?.email !== email) {
        throw new Error("此数据库已有其他工作区或管理员，请使用首次开通的独立数据库");
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
    console.log(`工作区已就绪，登录时输入 ${slug}`);
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "首位管理员开通失败");
  process.exitCode = 1;
});
