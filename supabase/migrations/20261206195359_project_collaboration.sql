-- Совместная работа. Личные таблицы и их политики доступа сохраняют прежний контракт.
set local lock_timeout = '5s';
create schema collab;
revoke all on schema collab from public, anon, authenticated;
alter default privileges in schema collab revoke execute on functions from public;

create table collab.nodes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces on delete cascade,
  parent_id uuid references collab.nodes on delete cascade,
  kind text not null check (kind in ('project','section','element')),
  name text not null, description text not null default '', revision integer not null default 1,
  source_item uuid references public.group_items on delete set null,
  source_head uuid references public.tasks on delete set null,
  source_key text, unique (workspace_id, source_key)
);
create index collab_nodes_parent on collab.nodes(parent_id);
create index collab_nodes_item on collab.nodes(source_item) where source_item is not null;
create table collab.tasks (
  task_id uuid primary key references public.tasks on delete cascade,
  node_id uuid not null references collab.nodes on delete cascade,
  author_id uuid references auth.users on delete set null,
  assignee_id uuid references auth.users on delete set null,
  revision bigint not null default 1
);
create index collab_tasks_node on collab.tasks(node_id);
create index collab_tasks_assignee on collab.tasks(assignee_id) where assignee_id is not null;
create table collab.grants (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users on delete cascade,
  person_id uuid not null references auth.users on delete cascade,
  node_id uuid references collab.nodes on delete cascade,
  task_id uuid references public.tasks on delete cascade,
  item_id uuid references public.group_items on delete cascade,
  level smallint not null check (level between 1 and 4),
  accepted boolean not null default false, revision integer not null default 1,
  check (num_nonnulls(node_id,task_id,item_id)=1 and person_id<>owner_id),
  unique (node_id,person_id), unique(task_id,person_id), unique(item_id,person_id)
);
create index collab_grants_person on collab.grants(person_id,owner_id);
create index collab_grants_owner on collab.grants(owner_id,person_id);
create table collab.invitations (
  id uuid primary key default gen_random_uuid(),
  issuer_id uuid not null references auth.users on delete cascade,
  node_id uuid references collab.nodes on delete cascade,
  task_id uuid references public.tasks on delete cascade,
  item_id uuid references public.group_items on delete cascade,
  level smallint not null check (level between 1 and 4),
  expires_at timestamptz not null default now() + interval '7 days',
  revoked_at timestamptz, used_at timestamptz, used_by uuid references auth.users on delete set null,
  grant_id uuid references collab.grants on delete set null,
  check (num_nonnulls(node_id,task_id,item_id)=1)
);
create index collab_invites_issuer on collab.invitations(issuer_id,expires_at);
create index collab_invites_grant on collab.invitations(grant_id) where grant_id is not null;
create table collab.signing_key (
  singleton boolean primary key default true check(singleton), secret bytea not null
);
insert into collab.signing_key(secret) values(extensions.gen_random_bytes(32));
create table collab.profiles (id uuid primary key references auth.users on delete cascade, label text not null check(length(trim(label)) between 1 and 60));
create table collab.comment_authors (
  comment_id uuid primary key references public.comments on delete cascade,
  person_id uuid references auth.users on delete set null
);
create table collab.commands (
  actor uuid not null references auth.users on delete cascade, request_id uuid not null,
  signature bytea not null, result jsonb not null, created_at timestamptz not null default now(),
  primary key(actor,request_id)
);
do $$ declare t text; begin
  foreach t in array array['nodes','tasks','grants','invitations','signing_key','profiles','comment_authors','commands'] loop
    execute format('alter table collab.%I enable row level security',t);
  end loop;
end $$;

-- Глубина дерева ограничена типами. Пути вычисляются индексными соединениями без обхода чужих поддеревьев.
create view collab.paths as
  select id node_id,id ancestor,0 depth from collab.nodes
  union all select id,parent_id,1 from collab.nodes where parent_id is not null
  union all select n.id,p.parent_id,2 from collab.nodes n join collab.nodes p on p.id=n.parent_id where p.parent_id is not null;
create view collab.node_people as
  select node_id,person_id,max(level)::integer access from (
    select n.id node_id,w.user_id person_id,5 level from collab.nodes n join public.workspaces w on w.id=n.workspace_id
    union all select p.node_id,g.person_id,g.level from collab.grants g
      join collab.paths p on p.ancestor=g.node_id join collab.nodes n on n.id=p.node_id
      join public.workspaces w on w.id=n.workspace_id and w.user_id=g.owner_id where g.accepted
  ) access_rows group by node_id,person_id;
create view collab.item_people as
  select i.id item_id,i.user_id person_id,5 access from public.group_items i
  union all select i.id,g.person_id,g.level from collab.grants g join public.group_items i on i.id=g.item_id and i.user_id=g.owner_id where g.accepted;
create view collab.task_people as
  select task_id,person_id,max(level)::integer access,max(direct_level)::integer direct_level from (
    select l.task_id,n.person_id,n.access level,0 direct_level from collab.tasks l join collab.node_people n on n.node_id=l.node_id
    union all select t.id,g.person_id,g.level,g.level from collab.grants g join public.tasks t on t.id=g.task_id and t.user_id=g.owner_id where g.accepted
    union all select t.id,g.person_id,g.level,0 from collab.grants g join public.group_items i on i.id=g.item_id and i.user_id=g.owner_id
      join public.tasks t on t.workspace_id=i.workspace_id and t.user_id=i.user_id and t.item_ids @> array[i.id] where g.accepted
  ) access_rows group by task_id,person_id;

create function collab.label(person uuid) returns text language sql stable set search_path=pg_catalog,pg_temp as $$
  select coalesce(nullif(trim(s.display_name),''),p.label,'Участник '||left(person::text,6))
    from (select 1) x left join public.user_settings s on s.user_id=person left join collab.profiles p on p.id=person
$$;
create function collab.node_level(person uuid,node uuid) returns integer language sql stable set search_path=pg_catalog,pg_temp as $$
  select coalesce((select access from collab.node_people where node_id=node and person_id=person),0)
$$;
create function collab.task_level(person uuid,task uuid,node uuid) returns integer language sql stable set search_path=pg_catalog,pg_temp as $$
  select greatest(collab.node_level(person,node),coalesce((select max(g.level) from collab.grants g join public.tasks t on t.id=task
    where g.person_id=person and g.owner_id=t.user_id and g.accepted and (g.task_id=t.id or g.item_id=any(t.item_ids))),0))
$$;

-- У одной задачи всегда одна каноническая запись. Привязка хранит только размещение и ответственность.
create function collab.automatic_node(ws uuid,parent uuid,node_kind text,title text,origin text,item uuid,head uuid)
returns uuid language plpgsql set search_path=pg_catalog,pg_temp as $$
declare found_id uuid;
begin
  select id into found_id from collab.nodes where workspace_id=ws and source_key=origin;
  if found_id is null then
    insert into collab.nodes(workspace_id,parent_id,kind,name,source_key,source_item,source_head)
      values(ws,parent,node_kind,title,origin,item,head)
      on conflict(workspace_id,source_key) do update set source_key=excluded.source_key returning id into found_id;
  end if;
  return found_id;
end $$;

create function collab.place_native(t public.tasks) returns void language plpgsql set search_path=pg_catalog,pg_temp as $$
declare pr public.group_items; sec public.group_items; root uuid; part uuid; dest uuid; ws_label text;
  parent_t public.tasks; parent_n collab.nodes;
begin
  select name into strict ws_label from public.workspaces where id=t.workspace_id and user_id=t.user_id;
  if t.parent_id is not null then
    select * into strict parent_t from public.tasks where id=t.parent_id and user_id=t.user_id and workspace_id=t.workspace_id;
    select n.* into parent_n from collab.tasks l join collab.nodes n on n.id=l.node_id where l.task_id=t.parent_id;
    if parent_n.id is null or (parent_n.kind='section' and parent_n.source_key is not null) then
      perform collab.place_native(parent_t);
    end if;
    select node_id into strict dest from collab.tasks where task_id=t.parent_id;
  else
    select i.* into pr from public.group_items i join public.groups g on g.id=i.group_id
      where i.id=any(t.item_ids) and i.user_id=t.user_id and i.workspace_id=t.workspace_id and g.legacy='project' limit 1;
    select i.* into sec from public.group_items i join public.groups g on g.id=i.group_id
      where i.id=any(t.item_ids) and i.user_id=t.user_id and i.workspace_id=t.workspace_id and (g.legacy='section' or g.name='Направления')
      order by (g.legacy='section') desc nulls last,g.sort_order,i.id limit 1;
    root:=collab.automatic_node(t.workspace_id,null,'project',coalesce(pr.name,case when exists(
      select 1 from public.groups g where g.workspace_id=t.workspace_id and g.legacy='project') then 'Без проекта' else ws_label end),
      'project/'||coalesce(pr.id::text,'default'),pr.id,null);
    part:=collab.automatic_node(t.workspace_id,root,'section',coalesce(sec.name,'Без раздела'),
      root::text||'/section/'||coalesce(sec.id::text,'default'),sec.id,null);
    dest:=part;
    if exists(select 1 from public.tasks c where c.parent_id=t.id and c.workspace_id=t.workspace_id and c.user_id=t.user_id) then
      dest:=collab.automatic_node(t.workspace_id,part,'element',t.name,part::text||'/head/'||t.id,null,t.id);
    end if;
  end if;
  insert into collab.tasks(task_id,node_id,author_id) values(t.id,dest,t.user_id)
    on conflict(task_id) do update set node_id=excluded.node_id,revision=collab.tasks.revision+1,
      assignee_id=case when collab.task_level(collab.tasks.assignee_id,t.id,excluded.node_id)>=3 then collab.tasks.assignee_id end
    where collab.tasks.node_id<>excluded.node_id;
  if t.parent_id is null then
    update collab.tasks l set node_id=dest,revision=l.revision+1,
      assignee_id=case when collab.task_level(l.assignee_id,l.task_id,dest)>=3 then l.assignee_id end
      from public.tasks c where c.id=l.task_id and c.parent_id=t.id and c.user_id=t.user_id and c.workspace_id=t.workspace_id and l.node_id<>dest;
  end if;
end $$;

create function collab.sync_task() returns trigger language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
  if tg_op='INSERT' then
    perform collab.place_native(new);
  else
    if old.workspace_id<>new.workspace_id or old.user_id<>new.user_id then
      delete from collab.grants where task_id=new.id;
      delete from collab.invitations where task_id=new.id;
    end if;
    if old.name is distinct from new.name then
      update collab.nodes set name=new.name,revision=revision+1 where source_head=new.id and workspace_id=new.workspace_id;
    end if;
    if old.parent_id is distinct from new.parent_id or old.workspace_id<>new.workspace_id or
       old.user_id<>new.user_id or old.project_id is distinct from new.project_id or
       (old.item_ids is distinct from new.item_ids and exists(select 1 from public.group_items i join public.groups g on g.id=i.group_id
         where i.user_id=new.user_id and (i.id=any(old.item_ids))<>(i.id=any(new.item_ids))
         and (g.legacy in ('section','project') or g.name='Направления'))) then
      perform collab.place_native(new);
    end if;
    if old.item_ids is distinct from new.item_ids then
      update collab.tasks l set assignee_id=null,revision=revision+1 where l.task_id=new.id and l.assignee_id is not null
        and collab.task_level(l.assignee_id,l.task_id,l.node_id)<3;
    end if;
  end if;
  return new;
end $$;

create function collab.sync_item() returns trigger language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
  if exists(select 1 from public.groups g where g.id=new.group_id and g.legacy='project' and g.user_id=new.user_id) and not new.archived then
    perform collab.automatic_node(new.workspace_id,null,'project',new.name,'project/'||new.id,new.id,null);
  end if;
  if tg_op='UPDATE' and new.name is distinct from old.name then
    update collab.nodes set name=new.name,revision=revision+1 where source_item=new.id and source_key is not null;
  end if;
  return new;
end $$;
create trigger collab_task_sync after insert or update of workspace_id,user_id,item_ids,parent_id,project_id,name on public.tasks
  for each row execute function collab.sync_task();
create trigger collab_item_sync after insert or update of name,archived on public.group_items
  for each row execute function collab.sync_item();
-- Триггеры и заполнение устанавливаются одной транзакцией. Существующие задачи и журнал не переписываются.
do $$ declare t public.tasks; i public.group_items; begin
  for i in select gi.* from public.group_items gi join public.groups g on g.id=gi.group_id
    where g.legacy='project' and not gi.archived loop
    perform collab.automatic_node(i.workspace_id,null,'project',i.name,'project/'||i.id,i.id,null);
  end loop;
  for t in select * from public.tasks order by (parent_id is not null),id loop perform collab.place_native(t); end loop;
  if exists(select 1 from public.tasks original left join collab.tasks l on l.task_id=original.id
    left join collab.nodes n on n.id=l.node_id left join public.workspaces w on w.id=n.workspace_id
    where n.workspace_id is distinct from original.workspace_id or w.user_id is distinct from original.user_id) then
    raise exception 'Размещение задач расходится с рабочими пространствами. Миграция отменена.';
  end if;
end $$;

create view collab.objects as
  select n.id,'node'::text target,n.kind,n.name,w.id workspace_id,w.name workspace,w.user_id owner_id,null::text group_name
    from collab.nodes n join public.workspaces w on w.id=n.workspace_id
  union all select t.id,'task','task',t.name,w.id,w.name,w.user_id,null from public.tasks t
    join public.workspaces w on w.id=t.workspace_id and w.user_id=t.user_id
  union all select i.id,'item',case when g.legacy='project' then 'project' when g.legacy='section' or g.name='Направления' then 'section' else 'element' end,
    i.name,w.id,w.name,w.user_id,g.name from public.group_items i join public.groups g on g.id=i.group_id and g.user_id=i.user_id
    join public.workspaces w on w.id=i.workspace_id and w.user_id=i.user_id;
create function collab.target(node uuid,task uuid,item uuid) returns text language sql immutable set search_path=pg_catalog,pg_temp as $$
  select case when node is not null then 'node' when task is not null then 'task' when item is not null then 'item' end
$$;
create function collab.destination(node uuid,task uuid,item uuid) returns jsonb language sql immutable set search_path=pg_catalog,pg_temp as $$
  select jsonb_strip_nulls(jsonb_build_object('node',node,'task',task,'sharedItem',item))
$$;
create view collab.access_register as
  select g.*,o.name,case when o.target='item' then 'item' else o.kind end kind,o.workspace_id,o.workspace,o.group_name,
    exists(select 1 from collab.invitations i where i.grant_id=g.id and i.used_at is not null) via_link
    from collab.grants g join collab.objects o on o.id=coalesce(g.node_id,g.task_id,g.item_id)
      and o.target=collab.target(g.node_id,g.task_id,g.item_id) and o.owner_id=g.owner_id;
create view collab.invite_register as
  select i.*,o.kind,o.name,o.workspace,o.workspace_id,
    case when i.used_at is not null then 'used' when i.revoked_at is not null then 'revoked'
         when i.expires_at<=clock_timestamp() then 'expired' else 'active' end state
    from collab.invitations i join collab.objects o on o.id=coalesce(i.node_id,i.task_id,i.item_id)
      and o.target=collab.target(i.node_id,i.task_id,i.item_id) and o.owner_id=i.issuer_id;
create function collab.contacts(actor uuid) returns table(id uuid) language sql stable set search_path=pg_catalog,pg_temp as $$
  select person_id from collab.grants where owner_id=actor and accepted
  union select owner_id from collab.grants where person_id=actor and accepted
$$;

create function collab.overview(actor uuid) returns jsonb language sql stable set search_path=pg_catalog,pg_temp as $$
with own_nodes as materialized (
  select node_id,access from collab.node_people where person_id=actor
), visible_tasks as materialized (
  select t.id,t.name,t.description,t.status_id,t.workspace_id,l.node_id,l.author_id,l.assignee_id,
    l.revision::text||'/'||t.updated_at::text version,coalesce(s.is_final,false) done,r.access,r.direct_level
  from collab.task_people r join collab.tasks l on l.task_id=r.task_id join public.tasks t on t.id=r.task_id
  left join public.statuses s on s.id=t.status_id and s.workspace_id=t.workspace_id where r.person_id=actor
), visible_nodes as materialized (
  select n.id,n.name,n.kind,n.parent_id,n.workspace_id,w.name workspace,coalesce(a.access,0) access,
    case when a.access>0 then n.description end description,case when a.access>0 then n.source_item end source_item,
    case when a.access>0 then n.source_head end source_head,n.revision
  from collab.nodes n join public.workspaces w on w.id=n.workspace_id left join own_nodes a on a.node_id=n.id
  where n.id in (select ancestor from collab.paths where node_id in (select node_id from own_nodes union select node_id from visible_tasks))
), visible_items as materialized (
  select i.id,i.workspace_id,w.name workspace,i.name,g.name group_name,g.legacy,g.item_name,i.archived,r.access,
    array(select t.id from public.tasks t where t.user_id=w.user_id and t.workspace_id=i.workspace_id and t.item_ids @> array[i.id]) task_ids
  from collab.item_people r join public.group_items i on i.id=r.item_id join public.groups g on g.id=i.group_id
  join public.workspaces w on w.id=i.workspace_id where r.person_id=actor
), gr as materialized (
  select id,node_id,task_id,item_id,person_id,level,accepted,revision,kind,name,workspace,group_name,via_link
    from collab.access_register where owner_id=actor or person_id=actor
), node_members as materialized (
  select n.node_id,n.person_id id,n.access from collab.node_people n where n.node_id in(select node_id from own_nodes)
), task_members as materialized (
  select t.task_id,t.person_id id,t.access from collab.task_people t where t.task_id in(select id from visible_tasks)
), item_members as materialized (
  select i.item_id,i.person_id id,i.access from collab.item_people i where i.item_id in(select id from visible_items)
), known as materialized (
  select id from collab.contacts(actor)
), persons as materialized (
  select ids.id,collab.label(ids.id) label from (select actor id union select id from known union select person_id from gr
    union select id from node_members union select id from task_members union select id from item_members
    union select author_id from visible_tasks union select assignee_id from visible_tasks) ids where ids.id is not null
), statuses as (
  select s.id,s.label,s.workspace_id,s.is_final from public.statuses s where s.user_id=actor
    or s.id in(select status_id from visible_tasks)
    or s.workspace_id in(select workspace_id from visible_tasks where access>=3 union select workspace_id from visible_nodes where access>=3
                         union select workspace_id from visible_items where access>=3)
), links as (
  select id,node_id,task_id,item_id,name,kind,workspace,level,expires_at,state from collab.invite_register where issuer_id=actor and used_at is null
)
select jsonb_build_object(
  'me',jsonb_build_object('id',actor,'label',collab.label(actor)),
  'nodes',coalesce((select jsonb_agg(to_jsonb(n) order by n.name,n.id) from visible_nodes n),'[]'),
  'tasks',coalesce((select jsonb_agg(to_jsonb(t) order by t.done,t.name,t.id) from visible_tasks t),'[]'),
  'items',coalesce((select jsonb_agg(to_jsonb(i) order by i.name,i.id) from visible_items i),'[]'),
  'statuses',coalesce((select jsonb_agg(to_jsonb(s) order by p.sort_order,s.id) from statuses s join public.statuses p on p.id=s.id),'[]'),
  'grants',coalesce((select jsonb_agg(to_jsonb(g) order by g.name,g.id) from gr g),'[]'),
  'invites',coalesce((select jsonb_agg(to_jsonb(g)) from gr g where not g.accepted and g.person_id=actor),'[]'),
  'links',coalesce((select jsonb_agg(to_jsonb(i) order by i.expires_at desc) from links i),'[]'),
  'people',coalesce((select jsonb_agg(to_jsonb(p) order by p.label,p.id) from persons p),'[]'),
  'contacts',coalesce((select jsonb_agg(id) from known),'[]'),
  'members',coalesce((select jsonb_agg(to_jsonb(m)||jsonb_build_object('label',p.label) order by m.access desc,p.label) from node_members m join persons p using(id)),'[]'),
  'taskMembers',coalesce((select jsonb_agg(to_jsonb(m)||jsonb_build_object('label',p.label) order by m.access desc,p.label) from task_members m join persons p using(id)),'[]'),
  'itemMembers',coalesce((select jsonb_agg(to_jsonb(m)||jsonb_build_object('label',p.label) order by m.access desc,p.label) from item_members m join persons p using(id)),'[]')
)
$$;

create function collab.token(link uuid) returns text language sql stable set search_path=pg_catalog,pg_temp as $$
  select link::text||'.'||encode(extensions.hmac(convert_to('semternity/collaboration/1/'||link,'UTF8'),secret,'sha256'),'hex') from collab.signing_key
$$;
create function collab.read_token(code text) returns uuid language plpgsql stable set search_path=pg_catalog,pg_temp as $$
declare link uuid;
begin
  if code is not null and length(code)=101 and code ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.[0-9a-f]{64}$' then
    link:=split_part(code,'.',1)::uuid;
    if sha256(convert_to(code,'UTF8'))=sha256(convert_to(collab.token(link),'UTF8')) then return link; end if;
  end if;
  raise exception 'Приглашение недоступно. Попросите владельца прислать новую ссылку.';
end $$;
create function collab.lock_workspace(ws uuid) returns void language sql volatile set search_path=pg_catalog,pg_temp as $$
  select pg_advisory_xact_lock(hashtextextended('semternity/collaboration/workspace/'||ws,0))
$$;
create function collab.preview(actor uuid,link uuid) returns jsonb language plpgsql stable set search_path=pg_catalog,pg_temp as $$
declare i collab.invite_register; g collab.grants; state text;
begin
  select * into i from collab.invite_register where id=link;
  if i.id is null then raise exception 'Приглашение недоступно.'; end if;
  state:=i.state;
  if state='used' and i.used_by=actor then
    select * into g from collab.grants where id=i.grant_id and person_id=actor and accepted;
    state:=case when g.id is null then 'closed' else 'mine' end;
  elsif state='active' and i.issuer_id=actor then state:='owner';
  end if;
  if state not in ('active','mine','owner') then
    return jsonb_build_object('state',state,'message',case state when 'expired' then 'Срок приглашения истёк.'
      when 'revoked' then 'Владелец отозвал приглашение.' when 'closed' then 'Владелец закрыл доступ по этому приглашению.'
      else 'Ссылкой уже воспользовались. Для другого человека нужна новая ссылка.' end);
  end if;
  return jsonb_build_object('state',state,'kind',i.kind,'name',i.name,'workspace',i.workspace,'flat',i.item_id is not null,
    'issuer',collab.label(i.issuer_id),'level',coalesce(g.level,i.level),'expires_at',i.expires_at,'recipient',collab.label(actor),
    'needs_name',not exists(select 1 from public.user_settings where user_id=actor and nullif(trim(display_name),'') is not null)
                 and not exists(select 1 from collab.profiles where id=actor),
    'destination',case when state in ('mine','owner') then collab.destination(i.node_id,i.task_id,i.item_id) end);
end $$;
create function collab.accept_invite(actor uuid,link uuid,display text) returns jsonb language plpgsql set search_path=pg_catalog,pg_temp as $$
declare i collab.invite_register; g collab.grants; ws uuid;
begin
  select workspace_id into ws from collab.invite_register where id=link;
  if ws is null then raise exception 'Приглашение недоступно.'; end if;
  perform collab.lock_workspace(ws);
  perform 1 from collab.invitations where id=link for update;
  select * into strict i from collab.invite_register where id=link;
  if i.used_by=actor and exists(select 1 from collab.grants where id=i.grant_id and accepted and person_id=actor) then
    return collab.destination(i.node_id,i.task_id,i.item_id);
  end if;
  if i.issuer_id=actor or i.state<>'active' then raise exception 'Это приглашение уже нельзя принять.'; end if;
  select * into g from collab.grants where person_id=actor and (node_id=i.node_id or task_id=i.task_id or item_id=i.item_id) for update;
  if g.id is null then
    insert into collab.grants(owner_id,person_id,node_id,task_id,item_id,level,accepted)
      values(i.issuer_id,actor,i.node_id,i.task_id,i.item_id,i.level,true) returning * into g;
  elsif not g.accepted and g.level>i.level then
    raise exception 'У вас есть отдельное приглашение с более широкими правами. Откройте его в «Совместной работе».';
  elsif not g.accepted or g.level<i.level then
    update collab.grants set level=greatest(level,i.level),accepted=true,revision=revision+1 where id=g.id;
  end if;
  if nullif(trim(display),'') is not null then
    insert into collab.profiles(id,label) values(actor,trim(display)) on conflict(id) do nothing;
  end if;
  update collab.invitations set used_at=clock_timestamp(),used_by=actor,grant_id=g.id where id=link;
  return collab.destination(i.node_id,i.task_id,i.item_id);
end $$;

create function collab.mutate(actor uuid,b jsonb) returns jsonb language plpgsql set search_path=pg_catalog,pg_temp as $$
declare
  op text:=b->>'action'; node uuid:=(b->>'node')::uuid; task uuid:=(b->>'task')::uuid; item uuid:=(b->>'item')::uuid;
  parent uuid:=(b->>'parent')::uuid; person uuid:=(b->>'person')::uuid; source uuid:=(b->>'source')::uuid;
  ws uuid; owner_uid uuid; ident uuid; dest uuid; section_id uuid; scope_kind text; level_no integer; access_no integer; direct_no integer;
  title text; new_stage uuid; assignee uuid; grant_row collab.grants; n collab.nodes; t public.tasks; link_row collab.tasks; freed integer:=0;
begin
  if op in ('invite','create-link','create-task') then
    if num_nonnulls(node,task,item)<>1 or (op='create-task' and task is not null) then raise exception 'Выберите одну карточку.'; end if;
    scope_kind:=collab.target(node,task,item);
    select workspace_id,owner_id into ws,owner_uid from collab.objects where target=scope_kind and id=coalesce(node,task,item);
  elsif op in ('respond','role','revoke') then
    select workspace_id into ws from collab.access_register where id=(b->>'grant')::uuid and (owner_id=actor or person_id=actor);
  elsif op='cancel-link' then
    select workspace_id into ws from collab.invite_register where id=(b->>'link')::uuid and issuer_id=actor;
  elsif op='node' and parent is null then
    select id,user_id into ws,owner_uid from public.workspaces where id=(b->>'workspace')::uuid and user_id=actor;
  elsif op in ('node','describe') then
    select workspace_id,owner_id into ws,owner_uid from collab.objects where target='node' and id=case when op='node' then parent else node end;
  elsif op in ('save-task','comment','place') then
    select workspace_id,owner_id into ws,owner_uid from collab.objects where target='task' and id=task;
  else raise exception 'Неизвестное действие.'; end if;
  if ws is null then raise exception using errcode='42501',message='Карточка недоступна.'; end if;
  perform collab.lock_workspace(ws);
  if op in ('create-link','invite','role') then
    level_no:=(b->>'level')::integer;
    if level_no is null or level_no not between 1 and 4 then raise exception 'Выберите права доступа.'; end if;
  end if;

  if op in ('create-link','invite') then
    if owner_uid<>actor then raise exception using errcode='42501',message='Приглашать может владелец.'; end if;
    if op='create-link' then
      insert into collab.invitations(issuer_id,node_id,task_id,item_id,level) values(actor,node,task,item,level_no) returning id into ident;
    else
      if person=actor or not exists(select 1 from collab.contacts(actor) c where c.id=person) then
        raise exception 'Для нового участника создайте ссылку.'; end if;
      if exists(select 1 from collab.grants g where g.person_id=person and (g.node_id=node or g.task_id=task or g.item_id=item)) then
        raise exception 'У участника уже есть доступ или приглашение.'; end if;
      insert into collab.grants(owner_id,person_id,node_id,task_id,item_id,level) values(actor,person,node,task,item,level_no) returning id into ident;
    end if;
  elsif op='cancel-link' then
    update collab.invitations set revoked_at=coalesce(revoked_at,clock_timestamp()) where id=(b->>'link')::uuid and issuer_id=actor and used_at is null returning id into ident;
    if ident is null then raise exception 'Ссылку уже приняли. Измените доступ участника.'; end if;
  elsif op in ('respond','role','revoke') then
    select * into grant_row from collab.grants where id=(b->>'grant')::uuid for update;
    if grant_row.id is null or grant_row.revision is distinct from (b->>'revision')::integer then raise exception 'Доступ изменился. Обновите карточку.'; end if;
    if op='respond' then
      if grant_row.person_id<>actor or grant_row.accepted or jsonb_typeof(b->'accept') is distinct from 'boolean' then raise exception 'Приглашение недоступно.'; end if;
      if (b->>'accept')::boolean then update collab.grants set accepted=true,revision=revision+1 where id=grant_row.id;
      else delete from collab.grants where id=grant_row.id; end if;
      return collab.destination(grant_row.node_id,grant_row.task_id,grant_row.item_id);
    end if;
    if grant_row.owner_id<>actor then raise exception using errcode='42501',message='Доступом управляет владелец.'; end if;
    if op='role' then
      if not grant_row.accepted then raise exception 'Участник ещё не принял приглашение.'; end if;
      update collab.grants set level=level_no,revision=revision+1 where id=grant_row.id;
    else delete from collab.grants where id=grant_row.id; end if;
    update collab.tasks l set assignee_id=null,revision=revision+1 from public.tasks x
      where l.assignee_id=grant_row.person_id and x.id=l.task_id and x.workspace_id=ws and collab.task_level(l.assignee_id,l.task_id,l.node_id)<3
      and not exists(select 1 from public.statuses s where s.id=x.status_id and s.is_final);
    get diagnostics freed=row_count;
    return jsonb_build_object('released',freed);
  elsif op='node' then
    if owner_uid<>actor then raise exception using errcode='42501',message='Структурой управляет владелец.'; end if;
    title:=trim(b->>'name');
    if title is null or length(title) not between 1 and 150 then raise exception 'Введите название до 150 символов.'; end if;
    if parent is null then scope_kind:='project';
    else select * into strict n from collab.nodes where id=parent and workspace_id=ws;
      scope_kind:=case n.kind when 'project' then 'section' when 'section' then 'element' end;
      if scope_kind is null then raise exception 'В элементе можно создать задачу.'; end if;
    end if;
    if source is not null and (scope_kind<>'element' or not exists(select 1 from public.group_items i where i.id=source and i.workspace_id=ws and i.user_id=actor)) then
      raise exception 'Значение группы недоступно.'; end if;
    if exists(select 1 from collab.nodes x where x.workspace_id=ws and x.parent_id is not distinct from parent and lower(x.name)=lower(title)) then
      raise exception 'Такое название уже есть в этом разделе.'; end if;
    insert into collab.nodes(workspace_id,parent_id,kind,name,source_item) values(ws,parent,scope_kind,title,source) returning id into ident;
  elsif op='describe' then
    if collab.node_level(actor,node)<4 then raise exception using errcode='42501',message='Нужно право редактирования.'; end if;
    if length(coalesce(b->>'description',''))>3000 then raise exception 'Описание длиннее 3000 символов.'; end if;
    update collab.nodes set description=coalesce(b->>'description',''),revision=revision+1 where id=node and revision=(b->>'revision')::integer returning id into ident;
    if ident is null then raise exception 'Карточка изменилась. Обновите её.'; end if;
  elsif op='create-task' then
    access_no:=case when item is null then collab.node_level(actor,node) else
      coalesce((select r.access from collab.item_people r where r.item_id=item and r.person_id=actor),0) end;
    if access_no<3 then raise exception using errcode='42501',message='Для создания задачи нужно право исполнения.'; end if;
    title:=trim(b->>'name'); new_stage:=(b->>'status')::uuid;
    assignee:=case when b?'assignee' then (b->>'assignee')::uuid else actor end;
    if title is null or length(title) not between 1 and 220 then raise exception 'Введите название задачи до 220 символов.'; end if;
    if access_no=3 and assignee is distinct from actor then raise exception 'С этой ролью можно создать задачу только для себя.'; end if;
    if new_stage is not null and not exists(select 1 from public.statuses s where s.id=new_stage and s.workspace_id=ws and s.user_id=owner_uid) then raise exception 'Этап из другого пространства.'; end if;
    if item is not null then
      if new_stage is null and not (b?'status') then select s.id into new_stage from public.statuses s where s.workspace_id=ws and not s.is_final order by s.sort_order limit 1; end if;
      insert into public.tasks(user_id,workspace_id,name,status_id,item_ids) values(owner_uid,ws,title,new_stage,array[item]) returning id into ident;
    else
      insert into public.tasks(user_id,workspace_id,name,status_id,item_ids) values(owner_uid,ws,title,new_stage,
        array(select distinct on (i.group_id) i.id from collab.paths p join collab.nodes x on x.id=p.ancestor join public.group_items i on i.id=x.source_item
          where p.node_id=node and i.workspace_id=ws and i.user_id=owner_uid order by i.group_id,p.depth)) returning id into ident;
      update collab.tasks set node_id=node where task_id=ident;
    end if;
    select l.node_id into strict dest from collab.tasks l where l.task_id=ident;
    if assignee is not null and collab.task_level(assignee,ident,dest)<3 then raise exception 'Ответственному нужен доступ на исполнение.'; end if;
    update collab.tasks set author_id=actor,assignee_id=assignee where task_id=ident;
  else
    select x.* into t from public.tasks x where x.id=task and x.workspace_id=ws for update;
    select * into link_row from collab.tasks l where l.task_id=task for update;
    select r.access,r.direct_level into access_no,direct_no from collab.task_people r where r.task_id=task and r.person_id=actor;
    if coalesce(access_no,0)=0 then raise exception using errcode='42501',message='Задача недоступна.'; end if;
    if op='comment' then
      if access_no<2 then raise exception using errcode='42501',message='Для комментария нужны соответствующие права.'; end if;
      title:=trim(b->>'body');
      if title is null or length(title) not between 1 and 4000 then raise exception 'Введите комментарий до 4000 символов.'; end if;
      insert into public.comments(user_id,workspace_id,task_id,body) values(owner_uid,ws,task,title) returning id into ident;
      insert into collab.comment_authors(comment_id,person_id) values(ident,actor);
    else
      if (b->>'version') is distinct from (link_row.revision::text||'/'||t.updated_at::text) then raise exception 'Задача изменилась. Загрузите изменения.'; end if;
      if op='place' then
        if access_no<>5 or collab.node_level(actor,node)<>5 then raise exception using errcode='42501',message='Перенос доступен владельцу.'; end if;
        select p.ancestor into section_id from collab.paths p join collab.nodes x on x.id=p.ancestor where p.node_id=link_row.node_id and x.kind='section';
        if section_id is null or not exists(select 1 from collab.paths where node_id=node and ancestor=section_id) then raise exception 'Выберите карточку в этом разделе.'; end if;
        update collab.tasks l set node_id=node,revision=l.revision+1,
          assignee_id=case when collab.task_level(l.assignee_id,l.task_id,node)>=3 then l.assignee_id end from public.tasks x
          where x.id=l.task_id and x.workspace_id=ws and (x.id=coalesce(t.parent_id,t.id) or x.parent_id=coalesce(t.parent_id,t.id));
        get diagnostics freed=row_count; return jsonb_build_object('count',freed);
      end if;
      if access_no<4 and not(access_no=3 and (link_row.assignee_id is not distinct from actor or direct_no=3)) then
        raise exception using errcode='42501',message='Можно редактировать только порученные вам задачи.'; end if;
      assignee:=case when b?'assignee' then (b->>'assignee')::uuid else link_row.assignee_id end;
      if assignee is distinct from link_row.assignee_id then
        if access_no<4 then raise exception using errcode='42501',message='Ответственного назначает редактор или владелец.'; end if;
        if assignee is not null and collab.task_level(assignee,task,link_row.node_id)<3 then raise exception 'Ответственному нужен доступ на исполнение.'; end if;
      end if;
      title:=case when b?'name' then trim(b->>'name') else t.name end;
      if b?'name' and (title is null or length(title) not between 1 and 220) then raise exception 'Введите название до 220 символов.'; end if;
      new_stage:=case when b?'status' then (b->>'status')::uuid else t.status_id end;
      if new_stage is not null and not exists(select 1 from public.statuses s where s.workspace_id=ws and s.user_id=owner_uid and s.id=new_stage) then raise exception 'Этап из другого пространства.'; end if;
      if title is distinct from t.name or new_stage is distinct from t.status_id then update public.tasks set name=title,status_id=new_stage where id=task; end if;
      if assignee is not null and collab.task_level(assignee,task,link_row.node_id)<3 and not exists(select 1 from public.statuses where id=new_stage and is_final) then assignee:=null; end if;
      update collab.tasks set assignee_id=assignee,revision=revision+1 where task_id=task;
      ident:=task;
    end if;
  end if;
  return jsonb_build_object('id',ident);
end $$;

-- Публичный вход выполняется с правами вызывающего. Проверку личности и операции с закрытыми таблицами выполняет один диспетчер.
create function collab.dispatch(p_action text,p_args jsonb) returns jsonb language plpgsql security definer
set search_path=pg_catalog,pg_temp as $$
declare actor uuid:=auth.uid(); ident uuid; packet uuid; signature bytea; saved collab.commands; result jsonb;
begin
  if actor is null or not exists(select 1 from auth.users u where u.id=actor and not coalesce(u.is_anonymous,false)
       and (u.banned_until is null or u.banned_until<=clock_timestamp())) then
    raise exception using errcode='42501',message='Войдите в Semternity, чтобы продолжить.'; end if;
  if jsonb_typeof(p_args) is distinct from 'object' or octet_length(p_args::text)>32768 then raise exception 'Некорректные параметры.'; end if;
  case p_action
    when 'overview' then return collab.overview(actor);
    when 'discussion' then
      ident:=(p_args->>'task')::uuid;
      if not exists(select 1 from collab.task_people r where r.task_id=ident and r.person_id=actor) then raise exception using errcode='42501',message='Задача недоступна.'; end if;
      select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'body',c.body,'author_id',case when a.comment_id is null then c.user_id else a.person_id end,
        'author',case when a.comment_id is null then collab.label(c.user_id) else coalesce(collab.label(a.person_id),'Бывший участник') end,'created_at',c.created_at)
        order by c.created_at,c.id),'[]') into result from public.comments c join public.tasks t on t.id=c.task_id and t.user_id=c.user_id
        left join collab.comment_authors a on a.comment_id=c.id where c.task_id=ident;
      return result;
    when 'link' then
      ident:=(p_args->>'id')::uuid;
      if not exists(select 1 from collab.invite_register i where i.id=ident and i.issuer_id=actor and i.state='active') then raise exception 'Ссылка недоступна.'; end if;
      return jsonb_build_object('path','/join#invite='||collab.token(ident));
    when 'preview' then return collab.preview(actor,collab.read_token(p_args->>'invite'));
    when 'accept' then return collab.accept_invite(actor,collab.read_token(p_args->>'invite'),p_args->>'name');
    when 'command' then
      packet:=(p_args->>'requestId')::uuid;
      if packet is null then raise exception 'Не указан идентификатор операции.'; end if;
      perform pg_advisory_xact_lock(hashtextextended('semternity/collaboration/request/'||actor||'/'||packet,0));
      signature:=sha256(convert_to(p_args::text,'UTF8'));
      select * into saved from collab.commands c where c.actor=auth.uid() and c.request_id=packet;
      if found then
        if saved.signature<>signature then raise exception 'Идентификатор относится к другому изменению.'; end if;
        return saved.result;
      end if;
      result:=collab.mutate(actor,p_args);
      insert into collab.commands(actor,request_id,signature,result) values(actor,packet,signature,result);
      return result;
    else raise exception 'Неизвестная операция.';
  end case;
end $$;

create function public.collaboration(p_action text,p_args jsonb default '{}'::jsonb) returns jsonb
language sql security invoker set search_path='' as $$select collab.dispatch(p_action,p_args)$$;
revoke all on all tables in schema collab from public,anon,authenticated,service_role;
revoke all on all functions in schema collab from public,anon,authenticated,service_role;
revoke all on function public.collaboration(text,jsonb) from public,anon,authenticated,service_role;
grant usage on schema collab to authenticated;
grant execute on function collab.dispatch(text,jsonb),public.collaboration(text,jsonb) to authenticated;
notify pgrst,'reload schema';
