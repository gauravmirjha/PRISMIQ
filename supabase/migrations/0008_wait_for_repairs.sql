-- A task that was stopped may go back to waiting, so repairs can be done before it is tried again.
create or replace function app.can_transition(old_status text, new_status text) returns boolean
language sql immutable as $$
  select new_status = any (case old_status
    when 'queued' then array['ready', 'waiting_for_approval', 'cancelled', 'blocked']
    when 'ready' then array['running', 'cancelled', 'blocked']
    when 'running' then array['succeeded', 'failed', 'retrying', 'blocked',
                              'waiting_for_input', 'waiting_for_approval', 'cancelled']
    when 'waiting_for_input' then array['ready', 'cancelled']
    when 'waiting_for_approval' then array['succeeded', 'cancelled']
    when 'retrying' then array['ready', 'running', 'cancelled']
    when 'blocked' then array['ready', 'queued', 'cancelled']
    when 'failed' then array['ready', 'queued']
    else array[]::text[] end)
$$;
