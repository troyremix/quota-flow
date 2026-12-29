import {test} from 'node:test'
import assert from 'node:assert/strict'
import {resetCalendar} from '../src/core/calendar'

const now=Date.parse('2026-06-28T03:10:00.000Z')

test('calendar files use UTC and a future alarm time for each upcoming reset',()=>{
  const events=[60,10,2,0.5,-1].map((minutes,i)=>({name:'订阅 '+i,id:'q'+i,at:now+minutes*60000}))
  const ics=resetCalendar(events,now)
  assert.equal(ics.match(/BEGIN:VEVENT/g)?.length,4)
  assert.match(ics,/DTSTART:20260628T041000Z/)
  assert.match(ics,/DTEND:20260628T041500Z/)
  assert.deepEqual([...ics.matchAll(/TRIGGER:(.+)\r\n/g)].map(m=>m[1]),['-PT30M','-PT5M','-PT1M','PT0S'])
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'))
})
test('Chinese titles fold on valid characters and cannot add extra calendar lines',()=>{
  const title='新的中文名字🎈'.repeat(16)+',;\nBEGIN:VEVENT'
  const ics=resetCalendar([{name:title,at:now+200000,id:'quota-id'}],now)
  assert.ok(ics.split('\r\n').every(line=>Buffer.byteLength(line)<=75))
  assert.equal(ics.split('\r\n').filter(l=>l==='BEGIN:VEVENT').length,1)
  assert.equal(ics.replace(/\r\n /g,'').includes('\\,\\;\\nBEGIN:VEVENT'),true)
})
