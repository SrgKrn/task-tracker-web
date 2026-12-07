import type {NativeCatalog} from './nativeTasks'
export type Kind='project'|'section'|'element'
export type Person={id:string;label:string}
export type TeamNode={id:string;parent_id:string|null;workspace_id:string;workspace:string;kind:Kind;name:string;description:string|null;source_item:string|null;source_head:string|null;revision:number;access:number}
export type TeamTask={id:string;name:string;description:string|null;status_id:string|null;workspace_id:string;node_id:string;author_id:string|null;assignee_id:string|null;version:string;done:boolean|null;access:number;direct_level:number}
export type Grant={id:string;node_id:string|null;task_id:string|null;item_id:string|null;person_id:string;level:number;accepted:boolean;revision:number;kind:Kind|'task'|'item';name:string;workspace:string;group_name:string|null;via_link:boolean}
export type InviteLink={id:string;name:string;kind:Kind|'task';workspace:string;level:number;expires_at:string;state:'active'|'expired'|'revoked';node_id:string|null;task_id:string|null;item_id:string|null}
export type SharedItem={id:string;workspace_id:string;workspace:string;name:string;group_name:string;legacy:string|null;item_name:string;archived:boolean;access:number;task_ids:string[]}
export type Membership={id:string;label:string;access:number}
export type TeamData={native?:NativeCatalog;me:Person;nodes:TeamNode[];tasks:TeamTask[];items:SharedItem[];statuses:{id:string;label:string;workspace_id:string;is_final:boolean}[];
  people:Person[];members:(Membership&{node_id:string})[];taskMembers:(Membership&{task_id:string})[];itemMembers:(Membership&{item_id:string})[];grants:Grant[];
  invites:Grant[];links:InviteLink[];contacts:string[]}
export type TeamCommand=(body:Record<string,unknown>,message:string)=>Promise<{id?:string;node?:string;released?:number;count?:number}|null>
export const kinds={project:'Проект',section:'Раздел',element:'Элемент раздела'}
export const roles=['Только путь','Чтение','Комментарии','Исполнение','Редактирование','Владелец']
export const rights=['Виден путь к общей карточке.','Видны задачи, статусы и обсуждения.','Можно читать задачи и писать комментарии.','Можно создавать задачи себе и изменять порученные задачи.','Можно редактировать карточку и все задачи, назначать ответственных.','Можно управлять структурой, задачами и правами участников.']
export function ancestry(nodes:TeamNode[],id:string) {
  const map=new Map(nodes.map(n=>[n.id,n]))
  const result:TeamNode[]=[]
  for(let n=map.get(id);n;n=n.parent_id?map.get(n.parent_id):undefined)result.unshift(n)
  return result
}
export const personName=(data:TeamData,id:string|null)=>data.people.find(p=>p.id===id)?.label??'Без ответственного'
