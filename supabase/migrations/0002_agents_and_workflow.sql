-- Agent registry and the durable workflow engine.

create table agents (
  id text primary key,
  name text not null,
  department text not null,
  current_version text not null,
  updated_at timestamptz not null default now()
);

-- Published versions are immutable; a changed definition needs a new version.
create table agent_versions (
  agent_id text not null references agents deferrable initially deferred,
  version text not null,
  definition jsonb not null,
  content_hash text not null,
  created_at timestamptz not null default now(),
  primary key (agent_id, version)
);

create table workflow_runs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  project_id uuid not null,
  brief_id uuid not null references project_briefs,
  kind text not null,
  status text not null default 'active'
    check (status in ('active', 'waiting_for_approval', 'blocked', 'succeeded', 'failed', 'cancelled')),
  idempotency_key text not null,
  token_budget bigint not null check (token_budget > 0),
  cost_budget_usd numeric(12, 4) check (cost_budget_usd > 0),
  created_by uuid not null references users,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (project_id, idempotency_key),
  unique (id, project_id, workspace_id),
  foreign key (project_id, workspace_id) references projects (id, workspace_id) on delete cascade
);
create index workflow_runs_project_idx on workflow_runs (project_id, created_at desc);
-- One live run of a kind per project.
create unique index workflow_runs_one_live on workflow_runs (project_id, kind)
  where status in ('active', 'waiting_for_approval', 'blocked');
create trigger workflow_runs_touch before update on workflow_runs
  for each row execute function app.touch_updated_at();

create table agent_tasks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  project_id uuid not null,
  run_id uuid not null,
  parent_task_id uuid references agent_tasks on delete cascade,
  key text not null,
  title text not null,
  kind text not null check (kind in ('agent', 'approval')),
  agent_id text,
  agent_version text,
  input jsonb not null default '{}',
  output jsonb,
  tool_permissions text[] not null default '{}',
  model_config jsonb,
  status text not null default 'queued',
  attempt integer not null default 0,
  max_attempts integer not null check (max_attempts between 1 and 10),
  timeout_ms integer not null check (timeout_ms > 0),
  run_after timestamptz not null default now(),
  lease_token uuid,
  lease_expires_at timestamptz,
  error jsonb,
  dead_lettered_at timestamptz,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  unique (run_id, key),
  foreign key (run_id, project_id, workspace_id)
    references workflow_runs (id, project_id, workspace_id) on delete cascade,
  foreign key (agent_id, agent_version) references agent_versions (agent_id, version),
  check ((kind = 'agent') = (agent_id is not null)),
  check ((status = 'running') = (lease_token is not null))
);
create index agent_tasks_run_idx on agent_tasks (run_id, created_at);
create index agent_tasks_claim_idx on agent_tasks (run_after) where status in ('ready', 'retrying');
create index agent_tasks_lease_idx on agent_tasks (lease_expires_at) where status = 'running';

create table task_dependencies (
  task_id uuid not null references agent_tasks on delete cascade,
  depends_on uuid not null references agent_tasks on delete cascade,
  workspace_id uuid not null references workspaces on delete cascade,
  primary key (task_id, depends_on),
  check (task_id <> depends_on)
);
create index task_dependencies_reverse_idx on task_dependencies (depends_on);

create function app.can_transition(old_status text, new_status text) returns boolean
language sql immutable as $$
  select new_status = any (case old_status
    when 'queued' then array['ready', 'waiting_for_approval', 'cancelled', 'blocked']
    when 'ready' then array['running', 'cancelled', 'blocked']
    when 'running' then array['succeeded', 'failed', 'retrying', 'blocked',
                              'waiting_for_input', 'waiting_for_approval', 'cancelled']
    when 'waiting_for_input' then array['ready', 'cancelled']
    when 'waiting_for_approval' then array['succeeded', 'cancelled']
    when 'retrying' then array['ready', 'running', 'cancelled']
    when 'blocked' then array['ready', 'cancelled']
    when 'failed' then array['ready']
    else array[]::text[] end)
$$;
create function app.enforce_task_transition() returns trigger
language plpgsql as $$ begin
  if new.status is distinct from old.status
     and not app.can_transition(old.status, new.status) then
    raise exception 'Illegal task transition % -> %', old.status, new.status
      using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger agent_tasks_transition before update of status on agent_tasks
  for each row execute function app.enforce_task_transition();

create table approvals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces on delete cascade,
  task_id uuid not null unique references agent_tasks on delete cascade,
  decision text not null check (decision in ('approved', 'changes_requested')),
  note text not null default '',
  decided_by uuid not null references users,
  decided_at timestamptz not null default now(),
  check (decision = 'approved' or length(trim(note)) > 0)
);

create table execution_events (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references workspaces on delete cascade,
  run_id uuid not null references workflow_runs on delete cascade,
  task_id uuid references agent_tasks on delete cascade,
  type text not null,
  message text not null,
  data jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index execution_events_run_idx on execution_events (run_id, id desc);

-- cost_usd is null when no price is configured: unknown is not the same as free.
create table execution_costs (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references workspaces on delete cascade,
  run_id uuid not null references workflow_runs on delete cascade,
  task_id uuid not null references agent_tasks on delete cascade,
  provider text not null,
  model text not null,
  input_tokens bigint not null check (input_tokens >= 0),
  output_tokens bigint not null check (output_tokens >= 0),
  cost_usd numeric(14, 8),
  created_at timestamptz not null default now()
);
create index execution_costs_run_idx on execution_costs (run_id);

alter table agents enable row level security;
alter table agent_versions enable row level security;
alter table workflow_runs enable row level security;
alter table agent_tasks enable row level security;
alter table task_dependencies enable row level security;
alter table approvals enable row level security;
alter table execution_events enable row level security;
alter table execution_costs enable row level security;

-- The registry is shared by all workspaces. Operational rows are read-only to the
-- studio role: only the workflow engine, on the owning role, may write them.
create policy agents_read on agents for select using (app.current_user_id() is not null);
create policy agent_versions_read on agent_versions for select using (app.current_user_id() is not null);
create policy runs_read on workflow_runs for select using (app.is_member(workspace_id));
create policy tasks_read on agent_tasks for select using (app.is_member(workspace_id));
create policy deps_read on task_dependencies for select using (app.is_member(workspace_id));
create policy approvals_read on approvals for select using (app.is_member(workspace_id));
create policy events_read on execution_events for select using (app.is_member(workspace_id));
create policy costs_read on execution_costs for select using (app.is_member(workspace_id));

grant select on agents, agent_versions, workflow_runs, agent_tasks, task_dependencies,
  approvals, execution_events, execution_costs to prismiq_app;
grant execute on all functions in schema app to prismiq_app;
