create table public.workspace_features (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  key text not null check(length(key) between 1 and 250),
  value jsonb not null,
  revision bigint not null default 1,
  primary key (workspace_id, key)
);
alter table public.workspace_features enable row level security;
create policy feature_owner on public.workspace_features for all to authenticated
using (exists(select 1 from public.workspaces w where w.id=workspace_id and w.user_id=auth.uid()))
with check (exists(select 1 from public.workspaces w where w.id=workspace_id and w.user_id=auth.uid()));
revoke all on public.workspace_features from anon,public;
grant select,insert,update,delete on public.workspace_features to authenticated;

create function public.save_workspace_feature(p_workspace uuid,p_key text,p_value jsonb,p_revision bigint)
returns bigint language plpgsql security invoker set search_path=public,pg_temp as $$
declare v bigint;
begin
  if p_revision=0 then
    insert into workspace_features(workspace_id,key,value) values(p_workspace,p_key,p_value)
    on conflict do nothing returning revision into v;
  else
    update workspace_features set value=p_value,revision=revision+1
    where workspace_id=p_workspace and key=p_key and revision=p_revision returning revision into v;
  end if;
  if v is null then raise exception 'Запись изменилась. Проверьте обновлённое значение.'; end if;
  return v;
end $$;

create function public.log_free_meeting(p_event bigint,p_task uuid,p_zone text,p_title_key text)
returns numeric language plpgsql security invoker set search_path=public,pg_temp as $$
declare ev calendar_events%rowtype; win tstzrange; taken tstzmultirange; part tstzrange; seconds integer; total integer:=0; entry uuid; first_entry uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0));
  select * into strict ev from calendar_events where id=p_event and user_id=auth.uid() for update;
  if ev.status<>'new' then raise exception 'Встреча уже обработана'; end if;
  if ev.ends_at>now() or ev.ends_at<=ev.starts_at then raise exception 'Встреча ещё не закончилась'; end if;
  if not exists(select 1 from tasks where id=p_task and user_id=auth.uid() and workspace_id=ev.workspace_id) then raise exception 'Задача недоступна'; end if;
  win:=tstzrange(ev.starts_at,ev.ends_at,'[)');
  select range_agg(occupied) into taken from (
    select tstzrange(greatest(started_at,ev.starts_at),least(ended_at,ev.ends_at),'[)') occupied
    from time_entries where user_id=auth.uid() and workspace_id=ev.workspace_id and entry_type='timer' and started_at<ev.ends_at and ended_at>ev.starts_at and ended_at>started_at
    union all select tstzrange(greatest(started_at,ev.starts_at),ev.ends_at,'[)') from active_timers where user_id=auth.uid() and started_at<ev.ends_at
  ) t;
  for part in select unnest(tstzmultirange(win)-coalesce(taken,'{}'::tstzmultirange)) loop
    seconds:=round(extract(epoch from upper(part)-lower(part)));
    if seconds<=0 then continue; end if;
    insert into time_entries(task_id,workspace_id,entry_type,started_at,ended_at,duration_minutes,duration_seconds,note,effective_date)
    values(p_task,ev.workspace_id,'timer',lower(part),upper(part),round(seconds/60.0),seconds,ev.title,(lower(part) at time zone p_zone)::date) returning id into entry;
    first_entry:=coalesce(first_entry,entry);total:=total+seconds;
  end loop;
  if total=0 then raise exception 'Это время уже учтено'; end if;
  update calendar_events set status='logged',task_id=p_task,entry_id=first_entry where id=ev.id and user_id=auth.uid();
  if coalesce(p_title_key,'')<>'' then
    insert into calendar_rules(user_id,title_key,task_id) values(auth.uid(),p_title_key,p_task)
    on conflict(user_id,title_key) do update set task_id=excluded.task_id,updated_at=now();
  end if;
  return total/60.0;
end $$;

create function public.instantiate_sprint(p_workspace uuid,p_name text,p_source uuid,p_items uuid[],p_outline jsonb,p_children jsonb)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare head uuid;
begin
  if not exists(select 1 from workspaces where id=p_workspace and user_id=auth.uid()) then raise exception 'Пространство недоступно'; end if;
  if nullif(trim(p_name),'') is null then raise exception 'Введите название'; end if;
  if exists(select 1 from unnest(p_items) x where not exists(select 1 from group_items i where i.id=x and i.workspace_id=p_workspace and i.user_id=auth.uid())) then raise exception 'Проверьте значения групп'; end if;
  if not exists(select 1 from tasks where id=p_source and workspace_id=p_workspace and user_id=auth.uid()) then p_source:=null; end if;
  insert into tasks(workspace_id,name,parent_id,item_ids,planned_hours,description,duplicated_from) values(p_workspace,trim(p_name),null,p_items,(p_outline->>'planned_hours')::numeric,coalesce(p_outline->>'description',''),p_source) returning id into head;
  insert into tasks(workspace_id,name,parent_id,item_ids,planned_hours,description)
  select p_workspace,c.name,head,p_items,c.planned_hours,coalesce(c.description,'') from jsonb_to_recordset(p_children) c(name text,planned_hours numeric,description text);
  return head;
end $$;
revoke all on function public.log_free_meeting(bigint,uuid,text,text),public.instantiate_sprint(uuid,text,uuid,uuid[],jsonb,jsonb),public.save_workspace_feature(uuid,text,jsonb,bigint) from public,anon;
grant execute on function public.log_free_meeting(bigint,uuid,text,text),public.instantiate_sprint(uuid,text,uuid,uuid[],jsonb,jsonb),public.save_workspace_feature(uuid,text,jsonb,bigint) to authenticated;
