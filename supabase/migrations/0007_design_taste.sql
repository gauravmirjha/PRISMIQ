-- How a person wants this project's designs. Each design run keeps its own copy, so later changes never rewrite history.
alter table projects add column design_taste jsonb not null default '{}';
grant update (design_taste) on projects to prismiq_app;
