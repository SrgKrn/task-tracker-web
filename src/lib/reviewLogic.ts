export function uncovered(start: number, end: number, sessions: {s:number;e:number}[]) {
  const parts: {s:number;e:number}[] = []
  let cursor=start
  for(const slot of [...sessions].sort((a,b)=>a.s-b.s)){
    if(slot.e<=cursor || slot.s>=end) continue
    if(slot.s>cursor) parts.push({s:cursor,e:slot.s})
    cursor=Math.max(cursor,slot.e)
  }
  if(cursor<end) parts.push({s:cursor,e:end})
  return parts
}
export function parseQuick(text:string,now=new Date()){
  const duration=text.match(/(?:^|\s)(\d+(?:[.,]\d+)?)\s*(ч(?:ас(?:а|ов)?)?|м(?:ин(?:ут)?)?)(?=\s|$)/i)
  const day=text.match(/(?:^|\s)(пн|вт|ср|чт|пт|сб|вс|сегодня|завтра)(?=\s|$)/i)
  if(!duration&&!day)return null
  let date:string|undefined
  if(day){const tag=day[1].toLowerCase(),i=['вс','пн','вт','ср','чт','пт','сб'].indexOf(tag),d=new Date(now);d.setDate(d.getDate()+(tag==='сегодня'?0:tag==='завтра'?1:(i-d.getDay()+7)%7||7));date=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')}
  let name=text;if(duration)name=name.replace(duration[0],' ');if(day)name=name.replace(day[0],' ')
  const hours=duration?Number(duration[1].replace(',','.'))/(duration[2][0].toLowerCase()==='м'?60:1):undefined
  return name.trim()&&(!duration||Number(hours)>0)?{name:name.trim().replace(/\s+/g,' '),hours,date}:null
}
