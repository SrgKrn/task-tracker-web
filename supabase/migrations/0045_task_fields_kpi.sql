-- Собственные поля, настройки KPI и результаты задач принадлежат одному пространству.
set local lock_timeout = '5s';
set local search_path = public, pg_temp;
alter table workspaces add column kpi_enabled boolean not null default false;
alter table tasks add column kpi_applies boolean;
alter table tasks add unique (workspace_id, id);
alter table workspaces add unique (user_id, id);

create table task_fields (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  user_id uuid not null default auth.uid(),
  name text not null check (length(trim(name)) between 1 and 100),
  kind text not null check (kind in ('text','number','date','list','flag')),
  options jsonb not null default '[]' check (jsonb_typeof(options) = 'array' and (kind = 'list' or options = '[]'::jsonb)),
  in_report boolean not null default false,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (user_id, workspace_id) references workspaces(user_id, id) on delete cascade
);
create unique index task_fields_names on task_fields (workspace_id, lower(trim(name))) where not archived;

create table kpi_metrics (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  user_id uuid not null default auth.uid(),
  name text not null check (length(trim(name)) between 1 and 100),
  description text not null default '' check (length(description) <= 1500),
  unit text not null default '' check (length(unit) <= 20),
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (user_id, workspace_id) references workspaces(user_id, id) on delete cascade
);
create unique index kpi_metric_names on kpi_metrics (workspace_id, lower(trim(name))) where not archived;

create table task_field_values (
  workspace_id uuid not null,
  user_id uuid not null default auth.uid(),
  task_id uuid not null,
  field_id uuid not null,
  value text not null check (length(value) between 1 and 2000),
  updated_at timestamptz not null default now(),
  primary key (task_id, field_id),
  foreign key (workspace_id, task_id) references tasks(workspace_id, id) on delete cascade,
  foreign key (workspace_id, field_id) references task_fields(workspace_id, id) on delete cascade,
  foreign key (user_id, workspace_id) references workspaces(user_id, id) on delete cascade
);
create table task_kpi_values (
  workspace_id uuid not null,
  user_id uuid not null default auth.uid(),
  task_id uuid not null,
  metric_id uuid not null,
  plan double precision,
  actual double precision,
  completed boolean,
  updated_at timestamptz not null default now(),
  primary key (task_id, metric_id),
  foreign key (workspace_id, task_id) references tasks(workspace_id, id) on delete cascade,
  foreign key (workspace_id, metric_id) references kpi_metrics(workspace_id, id) on delete cascade,
  foreign key (user_id, workspace_id) references workspaces(user_id, id) on delete cascade,
  check (plan > '-Infinity' and plan < 'Infinity'),
  check (actual > '-Infinity' and actual < 'Infinity')
);
create index task_field_values_workspace on task_field_values (workspace_id, field_id);
create index task_kpi_values_workspace on task_kpi_values (workspace_id, metric_id);

do $$
declare t text;
begin
  foreach t in array array['task_fields','kpi_metrics','task_field_values','task_kpi_values'] loop
    execute format('alter table %I enable row level security',t);
    execute format('create policy own_rows on %I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))',t);
    execute format('revoke all on %I from public, anon, authenticated',t);
    execute format('grant select,insert,update,delete on %I to authenticated',t);
    execute format('create index %I on %I (user_id,workspace_id)',t || '_owner_workspace',t);
  end loop;
end $$;

create function validate_task_field_definition() returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if new.kind = 'list' and (not exists (select 1 from jsonb_array_elements(new.options) o where not coalesce((o->>'hidden')::boolean,false))
    or exists (select 1 from jsonb_array_elements(new.options) o where jsonb_typeof(o->'id') is distinct from 'string'
      or jsonb_typeof(o->'label') is distinct from 'string' or nullif(o->>'id','') is null
      or length(trim(o->>'label')) not between 1 and 100)
    or exists (select 1 from jsonb_array_elements(new.options) o group by o->>'id' having count(*) > 1)
    or exists (select 1 from jsonb_array_elements(new.options) o where not coalesce((o->>'hidden')::boolean,false) group by lower(trim(o->>'label')) having count(*) > 1))
  then raise exception 'Укажите разные варианты списка'; end if;
  if tg_op = 'UPDATE' and exists (
    select 1 from task_field_values v where v.field_id = new.id
    and (new.kind <> old.kind or (new.kind='list' and not exists (select 1 from jsonb_array_elements(new.options) o where o->>'id'=v.value)))
  ) then raise exception 'У поля уже есть значения в задачах'; end if;
  return new;
end $$;
create trigger validate_definition before insert or update on task_fields for each row execute function validate_task_field_definition();
create function validate_task_field_value() returns trigger language plpgsql set search_path = public, pg_temp as $$
declare f task_fields%rowtype;
begin
  select * into strict f from task_fields where id=new.field_id and workspace_id=new.workspace_id and not archived for share;
  case f.kind
    when 'list' then
      if not exists (select 1 from jsonb_array_elements(f.options) o where o->>'id'=new.value and not coalesce((o->>'hidden')::boolean,false))
      then raise exception 'Выберите вариант из списка'; end if;
    when 'date' then
      if new.value !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'Укажите дату'; end if;
      perform new.value::date;
    when 'number' then
      if new.value !~ '^-?([0-9]+([.][0-9]+)?|[.][0-9]+)([eE][+-]?[0-9]+)?$' or not (new.value::float8 > '-Infinity' and new.value::float8 < 'Infinity')
      then raise exception 'Введите число'; end if;
    when 'flag' then if new.value not in ('true','false') then raise exception 'Выберите да или нет'; end if;
    else null;
  end case;
  return new;
end $$;
create trigger validate_value before insert or update on task_field_values for each row execute function validate_task_field_value();
create trigger field_value_time before update on task_field_values for each row execute function set_updated_at();
create trigger kpi_value_time before update on task_kpi_values for each row execute function set_updated_at();

revoke all on function validate_task_field_definition(), validate_task_field_value() from public, anon, authenticated;
notify pgrst, 'reload schema';
