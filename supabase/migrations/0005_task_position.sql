-- Tasks created together share a timestamp, so keep the planned order explicitly.
alter table agent_tasks add column position integer not null default 0;
