-- Доступ к спринту включает его текущие и будущие подзадачи. Обратного наследования нет.
set local lock_timeout = '5s';

create or replace view collab.task_people as
  select task_id,person_id,max(level)::integer access,max(direct_level)::integer direct_level from (
    select l.task_id,n.person_id,n.access level,0 direct_level from collab.tasks l join collab.node_people n on n.node_id=l.node_id
    union all select t.id,g.person_id,g.level,g.level from collab.grants g join public.tasks t on t.id=g.task_id and t.user_id=g.owner_id where g.accepted
    union all select child.id,g.person_id,g.level,0 from collab.grants g
      join public.tasks head on head.id=g.task_id and head.user_id=g.owner_id and head.parent_id is null
      join public.tasks child on child.parent_id=head.id and child.user_id=head.user_id and child.workspace_id=head.workspace_id where g.accepted
    union all select t.id,g.person_id,g.level,0 from collab.grants g join public.group_items i on i.id=g.item_id and i.user_id=g.owner_id
      join public.tasks t on t.workspace_id=i.workspace_id and t.user_id=i.user_id and t.item_ids @> array[i.id] where g.accepted
  ) access_rows group by task_id,person_id;

create or replace function collab.task_level(person uuid,task uuid,node uuid) returns integer language sql stable set search_path=pg_catalog,pg_temp as $$
  select greatest(collab.node_level(person,node),coalesce((select max(g.level) from collab.grants g join public.tasks t on t.id=task
    where g.person_id=person and g.owner_id=t.user_id and g.accepted and (g.task_id=t.id or g.item_id=any(t.item_ids)
      or exists(select 1 from public.tasks p where p.id=g.task_id and p.id=t.parent_id and p.user_id=t.user_id and p.workspace_id=t.workspace_id))),0))
$$;

-- Только данные карточек, явно доступных этому участнику. Личные запросы списков, отчётов и рабочих пространств не расширяются.
create function collab.native_catalog(actor uuid) returns jsonb language sql stable set search_path=pg_catalog,pg_temp as $$
with visible as materialized (
  select t.id,t.user_id,t.workspace_id,t.name,t.description,t.status_id,t.item_ids,t.parent_id,t.planned_hours,t.fact_hours,
    t.start_date,t.end_date,t.plan_date,t.is_daily,t.urgent,t.important,t.effort,t.abc_letter,t.abc_rank,t.delegated_to,t.frog_date,
    t.kpi_applies,t.sort_order,t.created_at,t.updated_at,null::uuid duplicated_from,null::numeric hourly_rate,null::text rate_currency
  from collab.task_people a join public.tasks t on t.id=a.task_id where a.person_id=actor and a.access between 1 and 4
), spaces as (select distinct workspace_id from visible),
items as materialized (
  select i.id,i.workspace_id,i.user_id,i.group_id,i.name,i.color,i.sort_order,i.archived,i.created_at,i.updated_at,null::uuid parent_item_id,
    ''::text description,null::text drive_folder_id,null::text drive_folder_name,null::numeric hourly_rate,null::text rate_currency
  from public.group_items i where i.id in(select unnest(t.item_ids) from visible t)
),
groups_for_tasks as (select g.* from public.groups g where g.id in(select group_id from items)),
statuses_for_tasks as (select s.* from public.statuses s where s.id in(select status_id from visible)
  or exists(select 1 from visible t join collab.task_people a on a.task_id=t.id where a.person_id=actor and a.access>=3 and t.workspace_id=s.workspace_id)),
task_workflow as (
  select f.workspace_id,f.key,f.value,f.revision from visible t join public.workspace_features f
    on f.workspace_id=t.workspace_id and f.key in ('check.'||t.id,'subtask-blocks.'||t.id)
)
select jsonb_build_object(
  'tasks',coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at desc,t.id) from visible t),'[]'),
  'items',coalesce((select jsonb_agg(to_jsonb(i)) from items i),'[]'),
  'groups',coalesce((select jsonb_agg(to_jsonb(g) order by g.sort_order,g.id) from groups_for_tasks g),'[]'),
  'statuses',coalesce((select jsonb_agg(to_jsonb(s) order by s.sort_order,s.id) from statuses_for_tasks s),'[]'),
  'workflow',coalesce((select jsonb_agg(to_jsonb(f)) from task_workflow f),'[]'),
  'kpiWorkspaces',coalesce((select jsonb_agg(w.id) from public.workspaces w where w.kpi_enabled and w.id in(select workspace_id from spaces)),'[]'),
  'fields',coalesce((select jsonb_agg(to_jsonb(f) order by f.created_at,f.id) from public.task_fields f where not f.archived and f.workspace_id in(select workspace_id from spaces)),'[]'),
  'metrics',coalesce((select jsonb_agg(to_jsonb(m) order by m.created_at,m.id) from public.kpi_metrics m where not m.archived and m.workspace_id in(select workspace_id from spaces)),'[]'),
  'values',coalesce((select jsonb_agg(to_jsonb(v)) from public.task_field_values v where v.task_id in(select id from visible)),'[]'),
  'results',coalesce((select jsonb_agg(to_jsonb(k)) from public.task_kpi_values k where k.task_id in(select id from visible)),'[]')
)
$$;
alter function collab.overview(uuid) rename to overview_before_native;
create function collab.overview(actor uuid) returns jsonb language sql stable set search_path=pg_catalog,pg_temp as $$
  select collab.overview_before_native(actor) || jsonb_build_object('native',collab.native_catalog(actor))
$$;

-- Этот предикат для RLS принимает только идентификатор задачи. Личность всегда берётся из текущей сессии.
create function collab.can_read_shared_task(task uuid) returns boolean language sql stable security definer set search_path=pg_catalog,pg_temp as $$
  select exists(select 1 from auth.users u join collab.task_people a on a.person_id=u.id where u.id=(select auth.uid())
    and not coalesce(u.is_anonymous,false) and (u.banned_until is null or u.banned_until<=statement_timestamp())
    and a.task_id=task and a.access between 1 and 5)
$$;
revoke all on function collab.can_read_shared_task(uuid) from public,anon,service_role;
grant execute on function collab.can_read_shared_task(uuid) to authenticated;
create policy shared_task_time_read on public.time_entries for select to authenticated using (collab.can_read_shared_task(task_id));
create policy shared_task_files_read on public.attachments for select to authenticated using (collab.can_read_shared_task(task_id));
create policy shared_task_objects_read on storage.objects for select to authenticated using (
  bucket_id='attachments' and exists(select 1 from public.attachments a where a.path=objects.name and a.task_id is not null
    and split_part(a.path,'/',1)=a.user_id::text and collab.can_read_shared_task(a.task_id))
);


-- Разрешение на запись времени проверяется для текущего участника и конкретной задачи.
create function public.can_track_task(p_task uuid) returns boolean language sql stable security definer set search_path=pg_catalog,pg_temp as $$
  select exists(select 1 from public.tasks t where t.id=p_task and t.user_id=(select auth.uid())) or exists(
    select 1 from collab.task_people a join collab.tasks l on l.task_id=a.task_id join auth.users u on u.id=a.person_id
      where a.task_id=p_task and u.id=(select auth.uid()) and not coalesce(u.is_anonymous,false)
        and (u.banned_until is null or u.banned_until<=statement_timestamp())
        and (a.access>=4 or a.access=3 and (a.direct_level=3 or l.assignee_id=u.id)))
$$;
revoke all on function public.can_track_task(uuid) from public,anon,service_role;
grant execute on function public.can_track_task(uuid) to authenticated;

-- Ссылка на файл остаётся у загрузившего. Общими становятся только вложения самой задачи.
create policy shared_task_file_insert on public.attachments for insert to authenticated with check(
  user_id=(select auth.uid()) and task_id is not null and item_id is null and project_id is null
  and public.can_track_task(task_id) and ((path is not null and split_part(path,'/',1)=user_id::text) or (path is null and url ~* '^https://')));
create policy allowed_attachment_target on public.attachments as restrictive for insert to authenticated with check(
  task_id is null or public.can_track_task(task_id));
create policy allowed_attachment_update on public.attachments as restrictive for update to authenticated using(
  task_id is null or public.can_track_task(task_id)) with check(task_id is null or public.can_track_task(task_id));
create policy allowed_attachment_delete on public.attachments as restrictive for delete to authenticated using(
  task_id is null or public.can_track_task(task_id));

create policy allowed_timer_target on public.active_timers as restrictive for insert to authenticated with check(public.can_track_task(task_id));
create policy allowed_timer_update on public.active_timers as restrictive for update to authenticated using(public.can_track_task(task_id)) with check(public.can_track_task(task_id));
create policy allowed_time_target on public.time_entries as restrictive for insert to authenticated with check(
  public.can_track_task(task_id) or entry_type='timer' and exists(
    select 1 from public.active_timers a where a.user_id=(select auth.uid()) and a.task_id=time_entries.task_id and a.started_at=time_entries.started_at));
create policy allowed_time_update on public.time_entries as restrictive for update to authenticated using(public.can_track_task(task_id)) with check(public.can_track_task(task_id));
create policy allowed_time_delete on public.time_entries as restrictive for delete to authenticated using(public.can_track_task(task_id));

create or replace function public.timer_start(p_task_id uuid, p_at timestamptz default null, p_tz text default null, p_note text default null)
returns json as $$
declare
  v_user uuid := auth.uid();
  v_at timestamptz := least(coalesce(p_at, now()), now());
  v_cur active_timers;
  v_stopped json;
begin
  if v_user is null then raise exception 'Нужно войти заново'; end if;
  if v_at < now() - interval '7 days' then v_at := now(); end if;
  if not public.can_track_task(p_task_id) then raise exception 'Задача не найдена'; end if;

  -- два устройства одновременно не начнут два учёта
  perform pg_advisory_xact_lock(hashtext('timer:' || v_user::text));

  select * into v_cur from active_timers where user_id = v_user;
  if found then
    if v_cur.task_id = p_task_id then
      return json_build_object('started_at', v_cur.started_at, 'task_id', p_task_id, 'stopped', null);
    end if;
    if v_cur.started_at > v_at then
      return json_build_object('started_at', v_cur.started_at, 'task_id', v_cur.task_id, 'stopped', null, 'stale', true);
    end if;
    if p_note is not null then v_cur.note := left(p_note, 2000); end if;
    v_stopped := timer_close(v_cur, v_at, p_tz);
  end if;

  insert into active_timers (user_id, task_id, started_at, reminded_hours)
  values (v_user, p_task_id, v_at, 0);
  return json_build_object('started_at', v_at, 'task_id', p_task_id, 'stopped', v_stopped);
end;
$$ language plpgsql security invoker set search_path = public;

alter function collab.mutate(uuid,jsonb) rename to mutate_before_native;
create function collab.mutate(actor uuid,b jsonb) returns jsonb language plpgsql set search_path=pg_catalog,pg_temp as $$
declare
  op text:=b->>'action'; id_requested uuid:=(b->>'task')::uuid; t public.tasks; updated public.tasks;
  detail collab.tasks; rights integer; direct_rights integer; ws uuid; ident uuid; payload jsonb:=b->'fields';
  feature_key text; revision bigint; metric public.task_kpi_values; shape jsonb;
begin
  if op not in ('native-update','native-child','native-workflow','native-field','native-kpi') then
    return collab.mutate_before_native(actor,b);
  end if;
  select workspace_id into ws from public.tasks where id=id_requested;
  if ws is null then raise exception using errcode='42501',message='Задача недоступна.'; end if;
  perform collab.lock_workspace(ws);
  select * into t from public.tasks where id=id_requested and workspace_id=ws for update;
  select * into detail from collab.tasks where task_id=t.id for update;
  select a.access,a.direct_level into rights,direct_rights from collab.task_people a where a.task_id=t.id and a.person_id=actor;
  if coalesce(rights,0)<3 then raise exception using errcode='42501',message='Для этого действия нужен доступ на редактирование.'; end if;

  if op='native-child' then
    if t.parent_id is not null then raise exception 'Подзадачу можно добавить только в спринт.'; end if;
    if b->>'name' is null or length(trim(b->>'name')) not between 1 and 220 then raise exception 'Введите название подзадачи.'; end if;
    insert into public.tasks(user_id,workspace_id,parent_id,name,planned_hours,status_id,start_date,end_date)
      values(t.user_id,ws,t.id,trim(b->>'name'),0,null,null,null) returning * into updated;
    update collab.tasks set author_id=actor,assignee_id=actor where task_id=updated.id;
    return jsonb_build_object('id',updated.id,'task',(select v from jsonb_array_elements(collab.native_catalog(actor)->'tasks') v where v->>'id'=updated.id::text));
  end if;

  if rights<4 and detail.assignee_id is distinct from actor and direct_rights<>3 then
    raise exception using errcode='42501',message='Можно редактировать только порученные вам задачи.';
  end if;
  if op='native-update' then
    if (b->>'version') is distinct from (detail.revision::text||'/'||t.updated_at::text) then raise exception 'Задача изменилась. Обновите карточку.'; end if;
    if jsonb_typeof(payload) is distinct from 'object' or payload='{}' or payload-array[
      'name','description','planned_hours','status_id','start_date','end_date','is_daily','plan_date','urgent','important','effort','abc_letter','abc_rank','delegated_to','kpi_applies']::text[]<>'{}' then
      raise exception using errcode='42501',message='Это свойство изменяет владелец.';
    end if;
    select * into updated from jsonb_populate_record(t,payload);
    if updated.name is null or length(trim(updated.name)) not between 1 and 220 then raise exception 'Введите название задачи.'; end if;
    if updated.planned_hours is null or updated.planned_hours<0 or updated.planned_hours::text in ('NaN','Infinity','-Infinity') then raise exception 'Укажите план в часах.'; end if;
    if updated.status_id is not null and not exists(select 1 from public.statuses st where st.id=updated.status_id and st.workspace_id=ws and st.user_id=t.user_id) then raise exception 'Этап из другого пространства.'; end if;
    update public.tasks set name=updated.name,description=updated.description,planned_hours=updated.planned_hours,
      status_id=updated.status_id,start_date=updated.start_date,end_date=updated.end_date,plan_date=updated.plan_date,is_daily=updated.is_daily,
      urgent=updated.urgent,important=updated.important,effort=updated.effort,abc_letter=updated.abc_letter,abc_rank=updated.abc_rank,
      delegated_to=updated.delegated_to,kpi_applies=updated.kpi_applies where id=t.id;
  elsif op='native-workflow' then
    feature_key:=b->>'key'; shape:=b->'value';
    if feature_key is null or feature_key not in ('check.'||t.id,'subtask-blocks.'||t.id) or jsonb_typeof(shape) is distinct from 'array' then raise exception 'Недопустимый параметр карточки.'; end if;
    if feature_key='subtask-blocks.'||t.id then
      if rights<4 or t.parent_id is not null then raise exception using errcode='42501',message='Блоками спринта управляет редактор.'; end if;
      if exists(select 1 from jsonb_array_elements(shape) block where jsonb_typeof(block->'taskIds') is distinct from 'array'
        or jsonb_typeof(block->'title') is distinct from 'string' or jsonb_typeof(block->'key') is distinct from 'string') then raise exception 'Проверьте состав блоков.'; end if;
      if exists(select 1 from jsonb_array_elements(shape) block cross join lateral jsonb_array_elements_text(block->'taskIds') part(id)
        where not exists(select 1 from public.tasks ch where ch.id=part.id::uuid and ch.parent_id=t.id and ch.user_id=t.user_id and ch.workspace_id=ws)) then raise exception 'В блоке есть задача другого спринта.'; end if;
    elsif exists(select 1 from jsonb_array_elements(shape) c where jsonb_typeof(c->'text') is distinct from 'string' or jsonb_typeof(c->'done') is distinct from 'boolean') then raise exception 'Проверьте условия готовности.'; end if;
    revision:=public.save_workspace_feature(ws,feature_key,shape,(b->>'revision')::bigint);
    update collab.tasks set revision=collab.tasks.revision+1 where task_id=t.id;
    return jsonb_build_object('revision',revision);
  elsif op='native-field' then
    ident:=(b->>'field')::uuid;
    if not exists(select 1 from public.task_fields f where f.id=ident and f.workspace_id=ws and not f.archived) then raise exception 'Поле недоступно.'; end if;
    if b->>'value' is null then delete from public.task_field_values where task_id=t.id and field_id=ident;
    else insert into public.task_field_values(user_id,workspace_id,task_id,field_id,value) values(t.user_id,ws,t.id,ident,b->>'value')
      on conflict(task_id,field_id) do update set value=excluded.value; end if;
  elsif op='native-kpi' then
    ident:=(b->>'metric')::uuid;
    if not exists(select 1 from public.kpi_metrics m join public.workspaces w on w.id=m.workspace_id where m.id=ident and w.id=ws and w.kpi_enabled and not m.archived) then raise exception 'Метрика недоступна.'; end if;
    if jsonb_typeof(payload) is distinct from 'object' or payload-array['plan','actual','completed']::text[]<>'{}' then raise exception 'Недопустимое значение KPI.'; end if;
    select * into metric from public.task_kpi_values where task_id=t.id and metric_id=ident;
    select * into metric from jsonb_populate_record(metric,payload);
    insert into public.task_kpi_values(user_id,workspace_id,task_id,metric_id,plan,actual,completed)
      values(t.user_id,ws,t.id,ident,metric.plan,metric.actual,metric.completed)
      on conflict(task_id,metric_id) do update set plan=excluded.plan,actual=excluded.actual,completed=excluded.completed;
  end if;
  if op in ('native-field','native-kpi') then update collab.tasks set revision=collab.tasks.revision+1 where task_id=t.id; end if;
  return jsonb_build_object('id',t.id);
end $$;
revoke all on function collab.native_catalog(uuid),collab.overview(uuid),collab.mutate(uuid,jsonb) from public,anon,authenticated,service_role;
notify pgrst,'reload schema';
