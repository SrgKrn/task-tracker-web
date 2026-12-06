import { describe, expect, it } from 'vitest'
import { displayField, emptyKpi, parseQuantity, projectResults, resultStatus, taskUsesKpi, type TaskFeatures } from './taskFeatures'
import type { Group, GroupItem, Task } from './types'

const head = {id:'head', name:'Оффер', item_ids:['project'], parent_id:null, created_at:'2026-10-12T12:00:00Z'} as Task
const child = {...head,id:'child',name:'Встреча',parent_id:'head',item_ids:[]}
const stamp = '2026-12-05T12:00:00Z'
const features: TaskFeatures = {
  fields:[
    {id:'format',name:'Формат',kind:'list',in_report:true,archived:false,options:[{id:'p',label:'Письмо'}]},
    {id:'cost',name:'Затраты',kind:'number',in_report:false,archived:false,options:[]},
  ],
  metrics:[{id:'rate',name:'Конверсия',unit:'%',description:'',archived:false}],
  values:[{task_id:'head',field_id:'format',value:'p',updated_at:stamp},{task_id:'head',field_id:'cost',value:'54321',updated_at:stamp}],
  results:[{task_id:'child',metric_id:'rate',plan:12.5,actual:0,completed:true,updated_at:stamp}],
}
const groups=[{id:'g',legacy:'project',item_name:'Клиент'} as Group]
const items=[{id:'project',name:'Рэй',group_id:'g'} as GroupItem]
function report(tasks: Task[], enabled=true, month='12') {
  return projectResults(features,enabled,tasks,groups,items,[],[],`2026-${month}-01`,`2026-${month}-28`)
}
describe('Поля и KPI в сводке',()=>{
  it('показывает выбранные поля и сохраняет проект подзадачи',()=>{
    const rows=report([head,{...child,kpi_applies:true}])
    const row=rows.find(r=>r.taskId==='child')!
    expect(row.project).toBe('Рэй')
    expect(row.metrics[0]).toMatchObject({plan:12.5,actual:0,completed:true})
    expect(rows.find(r=>r.taskId==='head')!.fields).toEqual([{name:'Формат',value:'Письмо'}])
    expect(JSON.stringify(rows)).not.toContain('54321')
  })
  it('учитывает флаг задачи, флаг пространства, фильтр задач и выбранный период',()=>{
    expect(taskUsesKpi(head)).toBe(true)
    expect(taskUsesKpi(child)).toBe(false)
    expect(report([head,child]).some(row=>row.taskId==='child')).toBe(false)
    expect(report([{...head,kpi_applies:false}])[0].metrics).toEqual([])
    expect(report([head,{...child,kpi_applies:true}],false).flatMap(r=>r.metrics)).toEqual([])
    expect(report([])).toEqual([])
    expect(report([head,child],true,'11')).toEqual([])
    expect(report([{...head,end_date:'2026-11-18'}],true,'11')).toHaveLength(1)
  })
  it('различает пустое, ноль и дробные значения',()=>{
    expect(parseQuantity(' ')).toBeNull()
    expect(parseQuantity('0')).toBe(0)
    expect(parseQuantity('-2,5')).toBe(-2.5)
    expect(parseQuantity('1,2,3')).toBeUndefined()
    expect(parseQuantity('1e400')).toBeUndefined()
    expect(displayField({...features.fields[0],kind:'flag'},'false')).toBe('Нет')
  })
  it('сохраняет три ручных статуса независимо от плана и факта',()=>{
    const activeChild = {...child, kpi_applies:true}
    for (const [completed, label, tone] of [
      [true,'Выполнен','success'], [null,'Не заполнено','neutral'], [false,'Не выполнен','danger'],
    ] as const) {
      const data = {...features, results:[{...features.results[0], completed}]}
      const rows = projectResults(data,true,[head,activeChild],groups,items,[],[],'2026-12-01','2026-12-28')
      const metric = rows.find(row=>row.taskId===child.id)!.metrics[0]
      expect(metric).toMatchObject({plan:12.5,actual:0,completed,recorded:true})
      expect(resultStatus(metric)).toMatchObject({label,tone})
    }
    const missing = report([head])[0].metrics[0]
    expect(missing).toMatchObject({...emptyKpi,recorded:false})
    expect(resultStatus({...missing,completed:false}).label).toBe('Не заполнено')
  })
})
