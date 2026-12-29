-- Identity, workspaces, projects and briefs.
-- Two ways in: the studio connects as prismiq_app and is always bound by row
-- level security; migrations and the worker connect as the owning role.

create schema if not exists app;

do $$ begin
  if not exists (select from pg_roles where rolname = 'prismiq_app') then
    create role prismiq_app nologin nobypassrls;
  end if;
end $$;

-- The signed-in user, from our own session setting or, on Supabase, the JWT.
create function app.current_user_id() returns uuid
language sql stable as $$
  select coalesce(
    nullif(current_setting('app.user_id', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'
  )::uuid
$$;

create function app.touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at = now(); return new; end $$;

create table users (
  id uuid primary key default gen_random_uuid(),
  email text not null check (email = lower(email) and length(email) <= 320),
  display_name text not null check (length(display_name) between 1 and 120),
  password_hash text not null,
  created_at timestamptz not null default now()
);
create unique index users_email_key on users (email);

create table sessions (
  token_hash text primary key,
  user_id uuid not null references users on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index sessions_user_idx on sessions (user_id);

create table sign_in_attempts (
  id bigint generated always as identity primary key,
  email text not null,
  attempted_at timestamptz not null default now()
);
create index sign_in_attempts_idx on sign_in_attempts (email, attempted_at);

create table workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 120),
  created_at timestamptz not null default now()
);

create table workspace_members (
  workspace_id uuid not null references workspaces on delete cascade,
  user_id uuid not null references users on delete cascade,
  role text not null check (role in ('owner', 'editor', 'viewer')),
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index workspace_members_user_idx on workspace_members (user_id);

-- Security definer so policies can read memberships without recursing into them.
create function app.has_role(ws uuid, roles text[]) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from workspace_members m
    where m.workspace_id = ws and m.user_id = app.current_user_id() and m.role = any (roles)
  )
$$;
create function app.is_member(ws uuid) returns boolean
language sql stable as $$ select app.has_role(ws, array['owner', 'editor', 'viewer']) $$;
create function app.can_edit(ws uuid) returns boolean
language sql stable as $$ select app.has_role(ws, array['owner', 'editor']) $$;

create table projects (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces on delete cascade,
  name text not null check (length(trim(name)) between 1 and 120),
  created_by uuid not null references users,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, workspace_id)
);
create index projects_workspace_idx on projects (workspace_id, updated_at desc);
create trigger projects_touch before update on projects
  for each row execute function app.touch_updated_at();

-- Append-only: each save is a new version, so a run can cite the brief it used.
create table project_briefs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  project_id uuid not null,
  version integer not null check (version > 0),
  content jsonb not null,
  created_by uuid not null references users,
  created_at timestamptz not null default now(),
  unique (project_id, version),
  foreign key (project_id, workspace_id) references projects (id, workspace_id) on delete cascade
);

alter table users enable row level security;
alter table sessions enable row level security;
alter table sign_in_attempts enable row level security;
alter table workspaces enable row level security;
alter table workspace_members enable row level security;
alter table projects enable row level security;
alter table project_briefs enable row level security;

-- sessions and sign_in_attempts have no policy on purpose: prismiq_app gets nothing.
create policy users_self on users for select using (id = app.current_user_id());
create policy workspaces_read on workspaces for select using (app.is_member(id));
create policy members_read on workspace_members for select using (app.is_member(workspace_id));
create policy projects_read on projects for select using (app.is_member(workspace_id));
create policy projects_insert on projects for insert
  with check (app.can_edit(workspace_id) and created_by = app.current_user_id());
create policy projects_update on projects for update
  using (app.can_edit(workspace_id)) with check (app.can_edit(workspace_id));
create policy projects_delete on projects for delete
  using (app.has_role(workspace_id, array['owner']));
create policy briefs_read on project_briefs for select using (app.is_member(workspace_id));
create policy briefs_insert on project_briefs for insert
  with check (app.can_edit(workspace_id) and created_by = app.current_user_id());

grant usage on schema public, app to prismiq_app;
grant execute on all functions in schema app to prismiq_app;
grant select (id, email, display_name, created_at) on users to prismiq_app;
grant select on workspaces, workspace_members to prismiq_app;
grant select, insert, delete on projects to prismiq_app;
grant update (name) on projects to prismiq_app;
grant select, insert on project_briefs to prismiq_app;
