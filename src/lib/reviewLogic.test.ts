import {describe,it,expect} from 'vitest'
import {uncovered,parseQuick} from './reviewLogic'
describe('Свободное время встречи',()=>{
 it('вычитает объединение вложенных и пересекающихся интервалов',()=>expect(uncovered(10,100,[{s:0,e:20},{s:15,e:40},{s:55,e:70},{s:58,e:63},{s:90,e:106}])).toEqual([{s:40,e:55},{s:70,e:90}]))
 it('сохраняет точность границы и пустой результат',()=>{expect(uncovered(0,7200000,[{s:6905615,e:8000000}])).toEqual([{s:0,e:6905615}]);expect(uncovered(12,18,[{s:12,e:18}])).toEqual([])})
})
describe('Разбор короткой записи',()=>{it('извлекает день и длительность',()=>expect(parseQuick('Созвон пн 45м',new Date(2026,10,27))).toEqual({name:'Созвон',date:'2026-11-30',hours:.75}));it('оставляет название без признаков без изменения',()=>expect(parseQuick('Отчёт за месяц')).toBeNull())})
