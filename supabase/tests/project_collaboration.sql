-- Регрессия для локальной базы: три учётные записи, операции через тот же RPC, что и у приложения.
begin;
create function pg_temp.command(packet jsonb) returns jsonb language sql as $$
  select public.collaboration('command',jsonb_build_object('requestId',gen_random_uuid())||packet)
$$;
create function pg_temp.check_result(ok boolean, scenario text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'Не пройден сценарий: %',scenario; end if; end $$;
do $$
declare
  owner_uid uuid:=gen_random_uuid(); colleague uuid:=gen_random_uuid(); viewer uuid:=gen_random_uuid();
  ws uuid:=gen_random_uuid(); outside uuid; project uuid; section_id uuid; element_id uuid; task_id uuid;
  inv uuid; grant_id uuid; direct_id uuid; created uuid; task_code text; node_code text; expired_code text;
  overview jsonb; item jsonb; result jsonb; request jsonb; blocked boolean; ver text;
  group_id uuid:=gen_random_uuid(); flat_id uuid:=gen_random_uuid(); flat_code text; flat_created uuid;
begin
  insert into auth.users(id,email) values(owner_uid,'owner-'||owner_uid||'@example.invalid'),
    (colleague,'colleague-'||colleague||'@example.invalid'),(viewer,'viewer-'||viewer||'@example.invalid');
  insert into public.workspaces(id,user_id,name) values(ws,owner_uid,'Проектная работа');
  insert into public.tasks(user_id,workspace_id,name) values(owner_uid,ws,'Личная задача') returning id into outside;
  perform pg_temp.check_result(not has_function_privilege('anon','public.collaboration(text,jsonb)','execute'),'закрыт анонимный RPC');
  perform pg_temp.check_result(not has_table_privilege('authenticated','collab.grants','select') and
    not has_table_privilege('authenticated','collab.signing_key','select'),'закрыты таблицы и подпись приглашений');

  set local role authenticated;
  perform set_config('request.jwt.claim.sub',owner_uid::text,true);
  project:=(pg_temp.command(jsonb_build_object('action','node','name','Сайт','workspace',ws))->>'id')::uuid;
  section_id:=(pg_temp.command(jsonb_build_object('action','node','name','Маркетинг','parent',project))->>'id')::uuid;
  element_id:=(pg_temp.command(jsonb_build_object('action','node','name','Проверка спроса','parent',section_id))->>'id')::uuid;
  request:=jsonb_build_object('requestId',gen_random_uuid(),'action','create-task','node',element_id,'name','Первая задача');
  result:=public.collaboration('command',request);
  task_id:=(result->>'id')::uuid;
  perform pg_temp.check_result(public.collaboration('command',request)=result,'повтор одного запроса');
  inv:=(pg_temp.command(jsonb_build_object('action','create-link','task',task_id,'level',1))->>'id')::uuid;
  task_code:=split_part(public.collaboration('link',jsonb_build_object('id',inv))->>'path','#invite=',2);
  inv:=(pg_temp.command(jsonb_build_object('action','create-link','node',section_id,'level',3))->>'id')::uuid;
  node_code:=split_part(public.collaboration('link',jsonb_build_object('id',inv))->>'path','#invite=',2);
  perform set_config('request.jwt.claim.sub',viewer::text,true);
  overview:=public.collaboration('overview','{}');
  perform pg_temp.check_result(jsonb_array_length(overview->'tasks')=0 and jsonb_array_length(overview->'people')=1,'приватность до принятия');
  perform pg_temp.check_result(public.collaboration('preview',jsonb_build_object('invite',task_code))->>'name'='Первая задача','предпросмотр одной задачи');
  result:=public.collaboration('accept',jsonb_build_object('invite',task_code,'name','Лена'));
  perform pg_temp.check_result(result->>'task'=task_id::text and public.collaboration('accept',jsonb_build_object('invite',task_code))=result,'однократное принятие тем же аккаунтом');
  overview:=public.collaboration('overview','{}');
  perform pg_temp.check_result(jsonb_array_length(overview->'tasks')=1 and jsonb_array_length(overview->'items')=0 and
    not exists(select 1 from jsonb_array_elements(overview->'nodes') n where (n->>'access')::integer>0),'получатель видит одну задачу');
  perform pg_temp.check_result(not exists(select 1 from public.tasks where id=task_id),'личный REST владельца по-прежнему закрыт');
  ver:=overview#>>'{tasks,0,version}'; blocked:=false;
  begin perform pg_temp.command(jsonb_build_object('action','save-task','task',task_id,'version',ver,'name','Правка'));
  exception when insufficient_privilege then blocked:=true; end;
  perform pg_temp.check_result(blocked,'запрет правки с чтением');
  blocked:=false;
  begin perform pg_temp.command(jsonb_build_object('action','create-link','task',task_id,'level',4));
  exception when insufficient_privilege then blocked:=true; end;
  perform pg_temp.check_result(blocked,'ссылками управляет владелец');
  perform set_config('request.jwt.claim.sub',colleague::text,true);
  perform pg_temp.check_result(public.collaboration('preview',jsonb_build_object('invite',task_code))->>'state'='used','занятая ссылка');
  perform public.collaboration('accept',jsonb_build_object('invite',node_code,'name','Оля'));
  overview:=public.collaboration('overview','{}');
  perform pg_temp.check_result(jsonb_array_length(overview->'tasks')=1 and (overview#>>'{tasks,0,access}')::int=3,'наследование от раздела');
  created:=(pg_temp.command(jsonb_build_object('action','create-task','node',element_id,'name','Задача коллеги'))->>'id')::uuid;
  perform pg_temp.command(jsonb_build_object('action','comment','task',created,'body','Начала работу'));
  perform set_config('request.jwt.claim.sub',owner_uid::text,true);
  overview:=public.collaboration('overview','{}');
  select x into item from jsonb_array_elements(overview->'tasks') x where x->>'id'=created::text;
  perform pg_temp.check_result(item->>'author_id'=colleague::text and item->>'assignee_id'=colleague::text,'общая задача и ответственный у владельца');
  perform pg_temp.check_result(public.collaboration('discussion',jsonb_build_object('task',created))#>>'{0,author}'='Оля','автор комментария в общей задаче');
  perform pg_temp.command(jsonb_build_object('action','save-task','task',task_id,'version',ver,'assignee',colleague));
  select (x->>'id')::uuid into grant_id from jsonb_array_elements(overview->'grants') x where x->>'person_id'=colleague::text;
  select (x->>'id')::uuid into direct_id from jsonb_array_elements(overview->'grants') x where x->>'person_id'=viewer::text;
  perform pg_temp.command(jsonb_build_object('action','role','grant',direct_id,'revision',1,'level',3));
  perform set_config('request.jwt.claim.sub',viewer::text,true);
  item:=public.collaboration('overview','{}')#>'{tasks,0}';
  perform pg_temp.command(jsonb_build_object('action','save-task','task',task_id,'version',item->>'version','name','Проверено вместе'));
  perform set_config('request.jwt.claim.sub',owner_uid::text,true);
  select name into ver from public.tasks where id=task_id;
  perform pg_temp.check_result(ver='Проверено вместе','соисполнитель изменил каноническую задачу');
  perform pg_temp.command(jsonb_build_object('action','role','grant',grant_id,'level',2,'revision',1));
  overview:=public.collaboration('overview','{}');
  perform pg_temp.check_result(not exists(select 1 from jsonb_array_elements(overview->'tasks') x where x->>'assignee_id'=colleague::text),'снято назначение после понижения роли');
  perform pg_temp.command(jsonb_build_object('action','revoke','grant',direct_id,'revision',2));
  perform set_config('request.jwt.claim.sub',viewer::text,true);
  perform pg_temp.check_result(jsonb_array_length(public.collaboration('overview','{}')->'tasks')=0 and
    public.collaboration('preview',jsonb_build_object('invite',task_code))->>'state'='closed','отзыв принятой ссылки');
  perform set_config('request.jwt.claim.sub',owner_uid::text,true);
  inv:=(pg_temp.command(jsonb_build_object('action','invite','task',outside,'person',colleague,'level',1))->>'id')::uuid;
  perform set_config('request.jwt.claim.sub',colleague::text,true);
  perform pg_temp.check_result(jsonb_array_length(public.collaboration('overview','{}')->'invites')=1,'приглашение знакомому коллеге');
  perform pg_temp.command(jsonb_build_object('action','respond','grant',inv,'accept',true,'revision',1));
  perform pg_temp.check_result(jsonb_array_length(public.collaboration('overview','{}')->'tasks')=3,'точечная задача добавлена к разделу');
  perform set_config('request.jwt.claim.sub',owner_uid::text,true);
  inv:=(pg_temp.command(jsonb_build_object('action','create-link','task',outside,'level',1))->>'id')::uuid;
  expired_code:=split_part(public.collaboration('link',jsonb_build_object('id',inv))->>'path','#invite=',2);
  reset role;
  update collab.invitations set expires_at=now()-interval '1 minute' where id=inv;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',viewer::text,true);
  perform pg_temp.check_result(public.collaboration('preview',jsonb_build_object('invite',expired_code))->>'state'='expired','истечение ссылки');
  perform set_config('request.jwt.claim.sub',owner_uid::text,true);
  insert into public.groups(id,user_id,workspace_id,name,item_name) values(group_id,owner_uid,ws,'Площадки','Площадка');
  insert into public.group_items(id,group_id,user_id,workspace_id,name) values(flat_id,group_id,owner_uid,ws,'Сайт');
  update public.tasks set item_ids=array[flat_id] where id=outside;
  inv:=(pg_temp.command(jsonb_build_object('action','create-link','item',flat_id,'level',4))->>'id')::uuid;
  flat_code:=split_part(public.collaboration('link',jsonb_build_object('id',inv))->>'path','#invite=',2);
  perform set_config('request.jwt.claim.sub',viewer::text,true);
  result:=public.collaboration('accept',jsonb_build_object('invite',flat_code));
  overview:=public.collaboration('overview','{}');
  perform pg_temp.check_result(result->>'sharedItem'=flat_id::text and jsonb_array_length(overview->'tasks')=1
    and overview#>>'{tasks,0,id}'=outside::text,'открыты только задачи выбранного значения группы');
  flat_created:=(pg_temp.command(jsonb_build_object('action','create-task','item',flat_id,'name','Задача по площадке','assignee',viewer))->>'id')::uuid;
  perform set_config('request.jwt.claim.sub',owner_uid::text,true);
  perform pg_temp.check_result(exists(select 1 from public.tasks t where t.id=flat_created and t.item_ids @> array[flat_id]),
    'задача редактора появилась у владельца в выбранной группе');
  reset role;
end $$;
rollback;
