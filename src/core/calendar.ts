export type ResetEvent={name:string;at:number;id:string}

const stamp=(time:number)=>new Date(time).toISOString().replace(/[-:]/g,'').slice(0,15)+'Z'
const escape=(value:string)=>value.replace(/\\/g,'\\\\').replace(/[\r\n]+/g,'\\n').replace(/[,;]/g,'\\$&')
const encoder=new TextEncoder()

// iCalendar content lines fold at 75 octets, not 75 UTF-16 code units.
function fold(line:string){
  let length=0,result=''
  for(const c of line){
    const size=encoder.encode(c).length
    if(length+size>75){result+='\r\n ';length=1}
    result+=c
    length+=size
  }
  return result
}

export function resetCalendar(events:ResetEvent[],now:number){
  const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//QuotaFlow//Reset//ZH','CALSCALE:GREGORIAN']
  for(const {name,at,id} of events){
    if(!/^[A-Za-z0-9_-]{1,90}$/.test(id)||at<=now)continue
    const remaining=(at-now)/60000
    const trigger=remaining>30?'-PT30M':remaining>5?'-PT5M':remaining>1?'-PT1M':'PT0S'
    lines.push('BEGIN:VEVENT','UID:'+id+'-'+at+'@quotaflow','DTSTAMP:'+stamp(now),
      'DTSTART:'+stamp(at),'DTEND:'+stamp(at+5*60000),'SUMMARY:'+escape(name)+' 重置',
      'BEGIN:VALARM','TRIGGER:'+trigger,'ACTION:DISPLAY','DESCRIPTION:'+escape(name)+' 即将重置',
      'END:VALARM','END:VEVENT')
  }
  lines.push('END:VCALENDAR','')
  return lines.map(fold).join('\r\n')
}
