-- Research sources, screenshots and versioned artifacts, with provenance.

create table artifacts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  project_id uuid not null,
  run_id uuid not null,
  task_id uuid not null references agent_tasks on delete cascade,
  kind text not null,
  content jsonb not null,
  produced_by text not null,
  created_at timestamptz not null default now(),
  foreign key (run_id, project_id, workspace_id)
    references workflow_runs (id, project_id, workspace_id) on delete cascade
);
create index artifacts_run_idx on artifacts (run_id, kind, created_at desc);

create table research_sources (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  project_id uuid not null,
  run_id uuid not null,
  task_id uuid not null references agent_tasks on delete cascade,
  ref text not null,
  requested_url text not null,
  final_url text,
  title text not null default '',
  publisher text not null default '',
  origin text not null check (origin in ('brief', 'search')),
  access_method text not null,
  access_status text not null check (access_status in
    ('inspected', 'robots_disallowed', 'access_restricted', 'unreachable', 'refused_unsafe')),
  access_note text not null default '',
  license_status text not null default 'unknown',
  facts jsonb,
  retrieved_at timestamptz not null default now(),
  unique (run_id, ref),
  unique (run_id, requested_url),
  -- A source may only carry facts if it really was inspected.
  check ((access_status = 'inspected') = (facts is not null)),
  foreign key (run_id, project_id, workspace_id)
    references workflow_runs (id, project_id, workspace_id) on delete cascade
);

create table reference_screenshots (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces on delete cascade,
  source_id uuid not null references research_sources on delete cascade,
  label text not null,
  width integer not null,
  height integer not null,
  storage_key text not null unique,
  sha256 text not null,
  created_at timestamptz not null default now(),
  unique (source_id, label)
);

alter table artifacts enable row level security;
alter table research_sources enable row level security;
alter table reference_screenshots enable row level security;
create policy artifacts_read on artifacts for select using (app.is_member(workspace_id));
create policy sources_read on research_sources for select using (app.is_member(workspace_id));
create policy screenshots_read on reference_screenshots for select using (app.is_member(workspace_id));
grant select on artifacts, research_sources, reference_screenshots to prismiq_app;
