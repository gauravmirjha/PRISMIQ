-- Reusable design knowledge. Agents only propose items; a person approves them.
-- A null workspace marks knowledge that ships with PRISMIQ and is shared by all.
create table knowledge_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid references workspaces on delete cascade,
  run_id uuid references workflow_runs on delete set null,
  slug text,
  title text not null,
  category text not null,
  content text not null,
  when_to_use text not null default '',
  industries text[] not null default '{}',
  tags text[] not null default '{}',
  sources jsonb not null default '[]',
  license_status text not null default 'unknown',
  confidence text not null check (confidence in ('low', 'medium', 'high')),
  status text not null default 'candidate' check (status in ('candidate', 'approved', 'rejected')),
  version integer not null default 1,
  produced_by text not null,
  reviewed_by uuid references users,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  search tsvector generated always as (
    setweight(to_tsvector('english', title), 'A') || setweight(to_tsvector('english', content), 'B')
    || setweight(to_tsvector('english', when_to_use), 'C')) stored,
  check (workspace_id is not null or slug is not null)
);
create unique index knowledge_shared_slug on knowledge_items (slug) where workspace_id is null;
create index knowledge_workspace_idx on knowledge_items (workspace_id, status);
create index knowledge_search_idx on knowledge_items using gin (search);
create trigger knowledge_touch before update on knowledge_items
  for each row execute function app.touch_updated_at();

alter table knowledge_items enable row level security;
create policy knowledge_read on knowledge_items for select
  using (app.current_user_id() is not null and (workspace_id is null or app.is_member(workspace_id)));
create policy knowledge_review on knowledge_items for update
  using (workspace_id is not null and app.can_edit(workspace_id))
  with check (workspace_id is not null and app.can_edit(workspace_id) and reviewed_by = app.current_user_id());
grant select on knowledge_items to prismiq_app;
grant update (status, reviewed_by, reviewed_at) on knowledge_items to prismiq_app;
