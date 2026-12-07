-- Изолированная регрессия обычной карточки и границ приглашений.
begin;
create function pg_temp.act(packet jsonb) returns jsonb language sql as $$
  select public.collaboration('command',packet||jsonb_build_object('requestId',gen_random_uuid()))
$$;
create function pg_temp.check_native(ok boolean, scenario text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'Не пройден сценарий: %',scenario; end if; end $$;
create function pg_temp.link_for(target uuid,level_no int) returns text language sql as $$
  select split_part(public.collaboration('link',pg_temp.act(jsonb_build_object('action','create-link','task',target,'level',level_no)))->>'path','#invite=',2)
$$;
do $$
declare
  owner_id uuid:=gen_random_uuid(); editor uuid:=gen_random_uuid(); reader uuid:=gen_random_uuid(); executor uuid:=gen_random_uuid();
  ws uuid:=gen_random_uuid(); head uuid:=gen_random_uuid(); child uuid:=gen_random_uuid(); outside uuid:=gen_random_uuid();
  sibling uuid:=gen_random_uuid(); field_id uuid:=gen_random_uuid(); kpi uuid:=gen_random_uuid(); added uuid;
  edit_link text; read_link text; work_link text; snapshot jsonb; rev text; grant_row jsonb; denied boolean;
begin
  insert into auth.users(id,email) select u,u||'@example.invalid' from unnest(array[owner_id,editor,reader,executor]) u;
  insert into public.workspaces(id,user_id,name,kpi_enabled) values(ws,owner_id,'Тест спринта',true);
  insert into public.tasks(id,user_id,workspace_id,name,description,planned_hours,end_date) values
    (head,owner_id,ws,'Спринт','Полное описание',8,'2026-12-22'),(outside,owner_id,ws,'Личная задача','',0,null);
  insert into public.tasks(id,user_id,workspace_id,parent_id,name) values(child,owner_id,ws,head,'Первый шаг'),(sibling,owner_id,ws,head,'Второй шаг');
  insert into public.task_fields(id,user_id,workspace_id,name,kind) values(field_id,owner_id,ws,'Цели','text');
  insert into public.kpi_metrics(id,user_id,workspace_id,name) values(kpi,owner_id,ws,'Результат');
  insert into public.task_field_values(user_id,workspace_id,task_id,field_id,value) values(owner_id,ws,outside,field_id,'Личное значение');
  insert into public.workspace_features(workspace_id,key,value) values(ws,'check.'||outside,'[{"text":"Личное условие","done":false}]');
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  edit_link:=pg_temp.link_for(head,4); read_link:=pg_temp.link_for(child,1); work_link:=pg_temp.link_for(head,3);
  perform set_config('request.jwt.claim.sub',editor::text,true);
  perform public.collaboration('accept',jsonb_build_object('invite',edit_link));
  snapshot:=public.collaboration('overview','{}');
  perform pg_temp.check_native(jsonb_array_length(snapshot#>'{native,tasks}')=3 and exists(
    select 1 from jsonb_array_elements(snapshot#>'{native,tasks}') t where t->>'id'=head::text and t->>'description'='Полное описание' and (t->>'planned_hours')::numeric=8),'канонические поля и вложенные задачи');
  perform pg_temp.check_native(jsonb_array_length(snapshot#>'{native,values}')=0 and jsonb_array_length(snapshot#>'{native,workflow}')=0,'личное содержимое не попало в общую карточку');
  select t->>'version' into rev from jsonb_array_elements(snapshot->'tasks') t where t->>'id'=child::text;
  perform pg_temp.act(jsonb_build_object('action','native-update','task',child,'version',rev,'fields',jsonb_build_object('description','Правка коллеги','planned_hours',2)));
  added:=(pg_temp.act(jsonb_build_object('action','native-child','task',head,'name','Новая подзадача'))->>'id')::uuid;
  perform pg_temp.act(jsonb_build_object('action','native-field','task',head,'field',field_id,'value',E'1. План\n  2. Итог'));
  perform pg_temp.act(jsonb_build_object('action','native-kpi','task',head,'metric',kpi,'fields','{"plan":10}'::jsonb));
  perform pg_temp.act(jsonb_build_object('action','native-kpi','task',head,'metric',kpi,'fields','{"actual":7}'::jsonb));
  perform pg_temp.act(jsonb_build_object('action','native-workflow','task',head,'key','subtask-blocks.'||head,'revision',0,'value',
    jsonb_build_array(jsonb_build_object('key','stage','title','Подготовка','taskIds',jsonb_build_array(child,added)))));
  denied:=false;
  begin perform pg_temp.act(jsonb_build_object('action','native-workflow','task',head,'key','subtask-blocks.'||head,'revision',0,'value','[]'::jsonb));
  exception when raise_exception then denied:=true; end;
  perform pg_temp.check_native(denied,'конфликт двух правок блоков');
  perform pg_temp.act(jsonb_build_object('action','comment','task',child,'body','Готово к проверке'));
  insert into public.attachments(task_id,name,path,mime,size) values(child,'Протокол.txt',editor::text||'/tasks/'||child||'/minutes.txt','text/plain',8);
  perform public.timer_start(child,now()-interval '2 minutes','UTC');
  perform public.timer_stop(now(),'UTC');
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  perform pg_temp.check_native((select description='Правка коллеги' and planned_hours=2 and fact_hours>0 from public.tasks where id=child),'сохранение свойств и времени в исходной задаче');
  perform pg_temp.check_native((select parent_id=head from public.tasks where id=added),'новая подзадача владельца');
  perform pg_temp.check_native(exists(select 1 from public.attachments where task_id=child and name='Протокол.txt'),'общий файл виден владельцу');
  perform pg_temp.check_native(exists(select 1 from public.time_entries where task_id=child and user_id=editor),'владелец видит время коллеги');
  perform pg_temp.check_native(exists(select 1 from public.workspace_features where key='subtask-blocks.'||head and value#>>'{0,title}'='Подготовка'),'общий блок');
  perform pg_temp.check_native(exists(select 1 from public.task_kpi_values where task_id=head and plan=10 and actual=7),'частичное изменение KPI');
  perform set_config('request.jwt.claim.sub',reader::text,true);
  perform public.collaboration('accept',jsonb_build_object('invite',read_link));
  snapshot:=public.collaboration('overview','{}');
  perform pg_temp.check_native(jsonb_array_length(snapshot#>'{native,tasks}')=1 and snapshot#>>'{native,tasks,0,id}'=child::text,'отдельная подзадача без соседей');
  perform pg_temp.check_native(exists(select 1 from public.attachments where task_id=child) and exists(select 1 from public.time_entries where task_id=child),'читателю доступны история времени и файлы задачи');
  perform pg_temp.check_native(not public.can_track_task(child) and not public.can_track_task(head),'ограничения на таймер для чтения');
  denied:=false;
  begin perform pg_temp.act(jsonb_build_object('action','native-update','task',child,'fields','{"name":"Не сохранять"}'::jsonb));
  exception when insufficient_privilege then denied:=true; end;
  perform pg_temp.check_native(denied,'режим чтения');
  perform set_config('request.jwt.claim.sub',executor::text,true);
  perform public.collaboration('accept',jsonb_build_object('invite',work_link));
  snapshot:=public.collaboration('overview','{}');
  perform pg_temp.check_native(jsonb_array_length(snapshot#>'{native,tasks}')=4 and public.can_track_task(head) and not public.can_track_task(child),'новые подзадачи и роль соисполнителя');
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  select g into grant_row from jsonb_array_elements(public.collaboration('overview','{}')->'grants') g where g->>'person_id'=editor::text;
  perform pg_temp.act(jsonb_build_object('action','revoke','grant',grant_row->>'id','revision',grant_row->>'revision'));
  perform set_config('request.jwt.claim.sub',editor::text,true);
  perform pg_temp.check_native(jsonb_array_length(public.collaboration('overview','{}')#>'{native,tasks}')=0 and not public.can_track_task(added),'отзыв распространяется на новые и старые подзадачи');
end $$;
rollback;
