import { randomUUID } from "node:crypto";
import { connect, json, type Sql } from "@prismiq/database";
import { briefSchema, type Brief } from "@prismiq/schemas";
import { inject } from "vitest";

export interface TestDb {
  service: Sql;
  app: Sql;
  close: () => Promise<void>;
}

export async function testDatabase(): Promise<TestDb> {
  const host = `127.0.0.1:${inject("pgPort")}`;
  const name = `t_${randomUUID().replaceAll("-", "")}`;
  const admin = connect(`postgres://postgres:test@${host}/postgres`, 1);
  // Copying a template needs exclusive use of it; other files may be copying too.
  for (let i = 0; ; i++) {
    try {
      await admin.unsafe(`create database ${name} template template_prismiq`);
      break;
    } catch (e) {
      if (i > 50 || (e as { code?: string }).code !== "55006") throw e;
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  await admin.end();
  const service = connect(`postgres://postgres:test@${host}/${name}`);
  const app = connect(`postgres://prismiq_app:test@${host}/${name}`);
  return { service, app, close: async () => void (await Promise.all([service.end(), app.end()])) };
}

export async function seedProject(sql: Sql, brief: Partial<Brief> = {}) {
  const [user] = await sql`insert into users (email, display_name, password_hash)
    values (${`${randomUUID()}@example.test`}, 'Test', 'x') returning id`;
  const [ws] = await sql`insert into workspaces (name) values ('Studio') returning id`;
  await sql`insert into workspace_members (workspace_id, user_id, role) values (${ws!.id}, ${user!.id}, 'owner')`;
  const [project] = await sql`insert into projects (workspace_id, name, created_by)
    values (${ws!.id}, 'Harbour Ceramics', ${user!.id}) returning id`;
  const [b] = await sql`insert into project_briefs (workspace_id, project_id, version, content, created_by)
    values (${ws!.id}, ${project!.id}, 1, ${json(sql, briefSchema.parse(brief))}, ${user!.id}) returning id`;
  return {
    userId: user!.id as string, workspaceId: ws!.id as string,
    projectId: project!.id as string, briefId: b!.id as string,
  };
}
