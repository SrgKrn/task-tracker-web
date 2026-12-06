import ExcelJS from 'exceljs'
import { resultStatus, type TaskResultRow } from './taskFeatures'
import type { ReportData } from './report'
import type { ClientSnapshot } from './clientReport'

/*
 * Excel — для своего анализа. Те же числа, что в PDF, но живые: настоящие даты и часы,
 * фильтры на каждом листе, полоски прямо в ячейках, а лист «Записи» — готовая таблица
 * для «Вставка → Сводная таблица».
 */

const BRASS = 'FFB4532A' // акцент дизайн-системы (терракота)
const HEAD_FILL = 'FFF0EEE8' // --surface-sunken
const WEEKEND_FILL = 'FFF7F6F2' // --bg
const MUTED = 'FF6B6860' // --text-secondary
const TERRA = 'FF8A1F38' // --danger-text: переработка и просрочка
const GREEN = 'FF1F6B3F' // --success-text
const HOURS = '0.00'
const MONEY = '#,##0.00'

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

/** дата как настоящая дата Excel: по ней работают сортировка, фильтры и группировка */
function excelDate(iso: string | null): Date | null {
  if (!iso) return null
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d))
}

/** часы в ячейке: формат показывает два знака, а хранится четыре — иначе суммы
 *  по сотням записей расходятся с итогом на сотые доли часа */
const round2 = (v: number) => Math.round(v * 10000) / 10000

interface Col {
  header: string
  key: string
  width: number
  fmt?: string
}

/** лист с шапкой, закреплённой строкой заголовков и фильтром */
function sheet(wb: ExcelJS.Workbook, name: string, cols: Col[]): ExcelJS.Worksheet {
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] })
  ws.columns = cols.map((c) => ({ header: c.header, key: c.key, width: c.width, style: c.fmt ? { numFmt: c.fmt } : {} }))
  const head = ws.getRow(1)
  head.font = { bold: true }
  head.alignment = { vertical: 'middle', wrapText: true }
  head.height = 30
  head.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEAD_FILL } }
    cell.border = { bottom: { style: 'thin', color: { argb: 'FFD6D2C8' } } }
  })
  return ws
}

function filter(ws: ExcelJS.Worksheet, columns: number) {
  if (ws.rowCount < 2) return
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: ws.rowCount, column: columns } }
}

/** полоски в ячейках: видно, где много, без отдельного графика */
function dataBar(ws: ExcelJS.Worksheet, ref: string) {
  ws.addConditionalFormatting({
    ref,
    rules: [
      {
        type: 'dataBar',
        priority: 1,
        gradient: false,
        minLength: 0,
        maxLength: 100,
        cfvo: [{ type: 'num', value: 0 }, { type: 'max' }],
        // в типах ExcelJS цвета полосы нет, а в файл он пишется
        ...({ color: { argb: BRASS } } as object),
      } as ExcelJS.DataBarRuleType,
    ],
  })
}

function addTaskResults(wb: ExcelJS.Workbook, rows: TaskResultRow[] = []) {
  if (!rows.length) return
  const ws = sheet(wb, 'Поля и KPI', [
    { header:'Проект', key:'project', width:24 }, { header:'Задача', key:'task', width:34 },
    { header:'Тип', key:'kind', width:12 }, { header:'Название', key:'name', width:30 },
    { header:'Значение поля', key:'value', width:32 }, { header:'План', key:'plan', width:14 },
    { header:'Факт', key:'actual', width:14 }, { header:'Ед.', key:'unit', width:10 },
    { header:'Выполнение', key:'status', width:18 },
  ])
  for (const row of rows) {
    const base = {project:row.project, task:row.taskName}
    for (const f of row.fields) ws.addRow({...base,kind:'Поле',name:f.name,value:f.value})
    for (const m of row.metrics) {
      const status = resultStatus(m)
      const entry = ws.addRow({...base,kind:'KPI',name:m.name,plan:m.plan,actual:m.actual,unit:m.unit,status:status.label})
      entry.getCell('status').font = {color: {argb: {success: GREEN, danger: TERRA, neutral: MUTED}[status.tone]}}
    }
  }
  ws.getColumn('value').alignment = {wrapText:true,vertical:'top'}
  filter(ws,9)
}

/** Книга без скачивания — её же можно открыть и проверить содержимое. */
export function buildWorkbook(r: ReportData): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook()
  wb.creator = 'Semternity'
  wb.created = r.generatedAt
  const prevCol = r.prevName === 'прошлый период' ? 'Прошлый период' : r.prevName[0].toUpperCase() + r.prevName.slice(1)
  const curCol = r.curName === 'этот период' ? 'Этот период' : r.curName[0].toUpperCase() + r.curName.slice(1)

  /* ── Сводка — те же цифры, что на первом листе PDF ─────────────── */
  const ov = wb.addWorksheet('Сводка')
  ov.columns = [{ width: 34 }, { width: 16 }, { width: 16 }, { width: 14 }]
  ov.getCell('A1').value = `Отчёт за период: ${r.label}`
  ov.getCell('A1').font = { bold: true, size: 14 }
  ov.getCell('A2').value = `Сравнение — с ${r.prevWith}. Сформирован ${r.generatedAt.toLocaleString('ru-RU')}`
  ov.getCell('A2').font = { color: { argb: MUTED } }

  const head = ov.getRow(4)
  head.values = ['Показатель', curCol, prevCol, 'Разница']
  head.font = { bold: true }
  head.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEAD_FILL } }
  })
  const kpis: [string, number | null, number | null, string][] = [
    ['Часов всего', round2(r.total), round2(r.prevTotal), HOURS],
    ['Цель периода, ч', r.target ? round2(r.target.hours) : null, null, HOURS],
    ['Выполнение цели', r.target && r.target.hours > 0 ? r.total / r.target.hours : null, null, '0%'],
    ['В среднем за рабочий день, ч', r.avgPerWeekday !== null ? round2(r.avgPerWeekday) : null, null, HOURS],
    ['Прогноз на месяц, ч', r.forecast ? round2(r.forecast.hours) : null, null, HOURS],
    ['Дней с записями', r.daysWithEntries, null, '0'],
    ['Задач в работе', r.inWorkCount, null, '0'],
    ['Закрыто', r.closedCount, null, '0'],
    ['Вышли за план (спринтов)', r.overCount, null, '0'],
    ['Часов сверх плана', round2(r.overHours), null, HOURS],
    ['Срок прошёл, не закрыты', r.overdueCount, null, '0'],
    ['Часов без плана', round2(r.unplannedHours), null, HOURS],
    ['Подтверждено таймером', r.total > 0 ? Math.min(1, r.composition.timer / r.total) : null, null, '0%'],
  ]
  kpis.forEach(([label, cur, prev, fmt], i) => {
    const row = ov.getRow(5 + i)
    row.values = [label, cur, prev, cur !== null && prev !== null ? round2(cur - prev) : null]
    for (const c of [2, 3, 4]) row.getCell(c).numFmt = fmt
  })
  let line = 5 + kpis.length + 1
  // к оплате — по валютам: разные клиенты платят в разных валютах
  for (const t of r.billing) {
    const row = ov.getRow(line++)
    row.values = [`К оплате, ${t.currency}`, t.due]
    row.getCell(2).numFmt = MONEY
    row.font = { bold: true }
    if (t.overAmount > 0) {
      const o = ov.getRow(line++)
      o.values = [
        r.options.includeOvertime ? `  в т. ч. сверх плана, ${t.currency}` : `  сверх плана, не в итоге, ${t.currency}`,
        t.overAmount,
      ]
      o.getCell(2).numFmt = MONEY
      o.font = { color: { argb: TERRA } }
    }
  }
  if (r.billing.length) line++
  if (r.prevIncompleteSince) {
    ov.getCell(`A${line}`).value = `Учёт ведётся с ${r.prevIncompleteSince.split('-').reverse().join('.')} — ${r.prevName} учтён не целиком, рост к нему завышен.`
    ov.getCell(`A${line}`).font = { italic: true, color: { argb: MUTED } }
    line += 2
  }
  if (r.insights.length) {
    ov.getCell(`A${line}`).value = 'Главное'
    ov.getCell(`A${line}`).font = { bold: true }
    for (const s of r.insights) {
      line += 1
      ov.getCell(`A${line}`).value = `• ${s}`
    }
  }

  // клиенты: часы, доля, сравнение и сумма
  const block = (title: string) => {
    line += 2
    ov.getCell(`A${line}`).value = title
    ov.getCell(`A${line}`).font = { bold: true }
    line += 1
  }
  if (r.clients.length) {
    block('Клиенты')
    const h = ov.getRow(line)
    h.values = ['Клиент', curCol, prevCol, 'Доля', 'К оплате']
    h.font = { bold: true }
    h.eachCell((cell) => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEAD_FILL } }
    })
    for (const c of r.clients) {
      const row = ov.getRow(++line)
      row.values = [
        c.name,
        round2(c.hours),
        round2(c.prevHours),
        r.total > 0 ? c.hours / r.total : null,
        c.money.map((m) => `${m.amount.toFixed(2).replace('.', ',')} ${m.currency}`).join(' · ') || null,
      ]
      row.getCell(2).numFmt = HOURS
      row.getCell(3).numFmt = HOURS
      row.getCell(4).numFmt = '0%'
    }
  }
  // из чего сложился учёт
  block('Из чего сложился учёт')
  const parts: [string, number | string, string][] = [
    ['Таймер, ч', round2(r.work.timer), HOURS],
    ['Фокус (Pomodoro и 90/30), ч', round2(r.work.focus), HOURS],
    ['Встречи из календаря, ч', round2(r.work.meetings), HOURS],
    ['Вручную, ч', round2(r.work.manual), HOURS],
    ['Pomodoro, отрезков', r.work.pomodoro, '0'],
    ['Глубоких сессий 90/30', r.work.deep, '0'],
    ['Встреч засчитано', r.work.meetingCount, '0'],
    ['Самый долгий заход, ч', round2(r.work.longest), HOURS],
  ]
  for (const [label, value, fmt] of parts) {
    const row = ov.getRow(line++)
    row.values = [label, value]
    row.getCell(2).numFmt = fmt
  }
  if (r.method) {
    block(`По методике: ${r.method.title}`)
    for (const m of r.method.rows) {
      const row = ov.getRow(line++)
      row.values = [m.label, round2(m.hours), null, r.total > 0 ? m.hours / r.total : null]
      row.getCell(2).numFmt = HOURS
      row.getCell(4).numFmt = '0%'
    }
  }
  ov.getColumn(5).width = 22

  /* ── По дням ───────────────────────────────────────────────── */
  const days = sheet(wb, 'По дням', [
    { header: 'Дата', key: 'date', width: 12, fmt: 'dd.mm.yyyy' },
    { header: 'День', key: 'weekday', width: 7 },
    { header: 'Неделя', key: 'week', width: 9 },
    { header: 'Таймер, ч', key: 'timer', width: 11, fmt: HOURS },
    { header: 'Добавлено правками, ч', key: 'added', width: 13, fmt: HOURS },
    { header: 'Убрано правками, ч', key: 'removed', width: 13, fmt: HOURS },
    { header: 'Итого, ч', key: 'hours', width: 11, fmt: HOURS },
    { header: 'Норма, ч', key: 'norm', width: 10, fmt: HOURS },
    { header: 'Отклонение, ч', key: 'diff', width: 13, fmt: HOURS },
  ])
  const weekOf = new Map<string, string>()
  for (const w of r.weeks) for (const d of r.days) if (d.date >= w.from && d.date <= w.to) weekOf.set(d.date, w.label)
  for (const d of r.days) {
    const row = days.addRow({
      date: excelDate(d.date),
      weekday: d.weekday,
      week: weekOf.get(d.date) ?? '',
      timer: round2(d.timer),
      added: round2(d.added),
      removed: round2(d.removed),
      hours: round2(d.hours),
      norm: round2(d.norm),
      diff: round2(d.hours - d.norm),
    })
    if (d.weekend) {
      row.eachCell((cell) => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: WEEKEND_FILL } }
      })
    }
    if (d.hours < 0) row.getCell('hours').font = { color: { argb: TERRA } }
  }
  const lastDay = days.rowCount
  filter(days, 9)
  if (lastDay > 1) {
    dataBar(days, `G2:G${lastDay}`)
    const total = days.addRow({ date: null, weekday: 'Итого' })
    total.font = { bold: true }
    // результат записан рядом с формулой: просмотрщики без пересчёта (Быстрый просмотр
    // на iPhone) иначе показали бы пустую строку итогов
    const sums: Record<string, number> = {
      D: r.days.reduce((a, d) => a + d.timer, 0),
      E: r.days.reduce((a, d) => a + d.added, 0),
      F: r.days.reduce((a, d) => a + d.removed, 0),
      G: r.days.reduce((a, d) => a + d.hours, 0),
      H: r.days.reduce((a, d) => a + d.norm, 0),
      I: r.days.reduce((a, d) => a + d.hours - d.norm, 0),
    }
    for (const [key, result] of Object.entries(sums)) {
      total.getCell(key).value = { formula: `SUM(${key}2:${key}${lastDay})`, result: round2(result) }
      total.getCell(key).numFmt = HOURS
    }
  }

  /* ── Первая группа ─────────────────────────────────────────── */
  // имена листов — из названий групп; Excel не принимает в них : \ / ? * [ ] и повторы
  const taken = new Set(['Сводка', 'По дням', 'Спринты', 'Журнал', 'Записи', 'Поля и KPI'])
  const sheetName = (name: string) => {
    const base = name.replace(/[:\\/?*[\]]/g, ' ').trim().slice(0, 28) || 'Группа'
    let out = base
    for (let i = 2; taken.has(out); i++) out = `${base} ${i}`
    taken.add(out)
    return out
  }
  if (r.outer) {
    const dirCols: Col[] = [
      { header: r.outer.item, key: 'name', width: 24 },
      { header: `${curCol}, ч`, key: 'hours', width: 13, fmt: HOURS },
      { header: 'Доля', key: 'share', width: 9, fmt: '0%' },
      { header: `${prevCol}, ч`, key: 'prev', width: 13, fmt: HOURS },
      { header: 'Доля тогда', key: 'prevShare', width: 11, fmt: '0%' },
      { header: 'Разница, ч', key: 'diff', width: 11, fmt: HOURS },
    ]
    if (r.inner) dirCols.push({ header: r.inner.name, key: 'children', width: 12 })
    const dirs = sheet(wb, sheetName(r.outer.name), dirCols)
    for (const d of r.directions) {
      dirs.addRow({
        name: d.name,
        hours: round2(d.hours),
        share: d.share,
        prev: round2(d.prevHours),
        prevShare: d.prevShare,
        diff: round2(d.hours - d.prevHours),
        ...(r.inner ? { children: d.childCount } : {}),
      })
    }
    filter(dirs, dirCols.length)
    if (dirs.rowCount > 1) dataBar(dirs, `B2:B${dirs.rowCount}`)
  }

  /* ── Вторая группа внутри первой ───────────────────────────── */
  if (r.outer && r.inner) {
  const projects = sheet(wb, sheetName(r.inner.name), [
    { header: r.outer.item, key: 'section', width: 22 },
    { header: r.inner.item, key: 'name', width: 24 },
    { header: `${curCol}, ч`, key: 'hours', width: 13, fmt: HOURS },
    { header: 'Доля', key: 'share', width: 9, fmt: '0%' },
    { header: `${prevCol}, ч`, key: 'prev', width: 13, fmt: HOURS },
    { header: 'Разница, ч', key: 'diff', width: 11, fmt: HOURS },
    { header: 'Изменение', key: 'change', width: 12 },
  ])
  for (const g of r.groups) {
    for (const p of g.rows) {
      const row = projects.addRow({
        section: g.name,
        name: p.name,
        hours: round2(p.hours),
        share: r.total > 0 ? p.hours / r.total : 0,
        prev: round2(p.prevHours),
        diff: round2(p.hours - p.prevHours),
        change: p.prevHours <= 0.004 && p.hours > 0.004 ? 'новый' : p.hours <= 0.004 && p.prevHours > 0.004 ? 'выпал' : '',
      })
      if (row.getCell('change').value === 'выпал') row.font = { color: { argb: MUTED } }
    }
  }
  filter(projects, 7)
  if (projects.rowCount > 1) dataBar(projects, `C2:C${projects.rowCount}`)
  }

  /* ── Спринты ───────────────────────────────────────────────── */
  const groupName = { over: 'Вышли за план', inplan: 'В плане', noplan: 'Без плана' }
  // колонки групп — только тех, что есть
  const dimCols = (): Col[] => [
    ...(r.inner ? [{ header: r.inner.item, key: 'inner', width: 18 }] : []),
    ...(r.outer ? [{ header: r.outer.item, key: 'outer', width: 20 }] : []),
  ]
  const sprintCols: Col[] = [
    { header: 'Итог', key: 'group', width: 15 },
    { header: 'Спринт', key: 'name', width: 30 },
    ...dimCols(),
    { header: 'План, ч', key: 'plan', width: 9, fmt: HOURS },
    { header: 'Факт за всё время, ч', key: 'factTotal', width: 13, fmt: HOURS },
    { header: '% плана', key: 'pct', width: 9, fmt: '0%' },
    { header: 'Сверх плана, ч', key: 'over', width: 11, fmt: HOURS },
    { header: 'Факт за период, ч', key: 'factPeriod', width: 12, fmt: HOURS },
    { header: 'Статус', key: 'status', width: 14 },
    { header: 'Срок с', key: 'start', width: 11, fmt: 'dd.mm.yyyy' },
    { header: 'Срок до', key: 'end', width: 11, fmt: 'dd.mm.yyyy' },
    { header: 'Срок прошёл', key: 'overdue', width: 11 },
    // ставки заданы — колонки суммы; нет — лист как раньше
    ...(r.billing.length
      ? [
          { header: 'Ставка в час', key: 'rate', width: 11, fmt: MONEY },
          { header: 'Валюта', key: 'currency', width: 8 },
          { header: 'К оплате, ч', key: 'billHours', width: 11, fmt: HOURS },
          { header: 'Сумма', key: 'amount', width: 12, fmt: MONEY },
          { header: 'Сверх плана, сумма', key: 'overAmount', width: 14, fmt: MONEY },
        ]
      : []),
  ]
  const sprints = sheet(wb, 'Спринты', sprintCols)
  for (const s of r.sprints) {
    const row = sprints.addRow({
      group: groupName[s.group],
      name: s.name,
      inner: s.inner,
      outer: s.outer,
      plan: s.plan > 0 ? round2(s.plan) : null,
      factTotal: round2(s.factTotal),
      pct: s.pct !== null ? s.pct / 100 : null,
      over: s.over > 0 ? round2(s.over) : null,
      factPeriod: round2(s.factPeriod),
      status: s.status,
      start: excelDate(s.startDate),
      end: excelDate(s.endDate),
      overdue: s.overdue ? 'да' : '',
      ...(s.bill
        ? {
            rate: s.bill.rate,
            currency: s.bill.currency,
            billHours: round2(s.bill.hours),
            amount: s.bill.amount,
            overAmount: s.bill.overAmount > 0 ? s.bill.overAmount : null,
          }
        : {}),
    })
    if (s.group === 'over') {
      row.getCell('pct').font = { color: { argb: TERRA } }
      row.getCell('over').font = { color: { argb: TERRA } }
    }
    if (s.overdue) row.getCell('overdue').font = { color: { argb: TERRA } }
    if (s.isFinal) row.getCell('status').font = { color: { argb: GREEN } }
  }
  filter(sprints, sprintCols.length)
  // «Факт за период» сдвигается вместе с колонками групп
  const factCol = sprints.getColumn('factPeriod').letter
  if (sprints.rowCount > 1) dataBar(sprints, `${factCol}2:${factCol}${sprints.rowCount}`)

  /* ── Журнал ────────────────────────────────────────────────── */
  const withComments = r.options.includeComments
  const journalCols: Col[] = [
    { header: 'Дата', key: 'date', width: 12, fmt: 'dd.mm.yyyy' },
    { header: 'День', key: 'weekday', width: 7 },
    { header: 'Задача', key: 'title', width: 40 },
    ...dimCols(),
    { header: 'Часы', key: 'hours', width: 9, fmt: HOURS },
  ]
  if (withComments) journalCols.push({ header: 'Комментарии', key: 'comments', width: 60 })
  const journal = sheet(wb, 'Журнал', journalCols)
  for (const day of r.journal) {
    for (const row of day.rows) {
      const added = journal.addRow({
        date: excelDate(day.date),
        weekday: day.weekday,
        title: row.title,
        inner: row.inner,
        outer: row.outer,
        hours: round2(row.hours),
        ...(withComments ? { comments: row.comments.join(' · ') } : {}),
      })
      if (withComments) added.getCell('comments').alignment = { wrapText: true, vertical: 'top' }
    }
  }
  filter(journal, journalCols.length)

  /* ── Записи: каждая запись строкой — для сводных таблиц ────── */
  const records = wb.addWorksheet('Записи', { views: [{ state: 'frozen', ySplit: 1 }] })
  // имена колонок таблицы должны быть разными — группа «Часы» не должна сломать файл
  const fixed = new Set(['Дата', 'Неделя', 'День', 'Спринт', 'Подзадача', 'Часы', 'Источник', 'Начало', 'Конец'])
  const groupCols = r.groupNames.map((name) => {
    let out = name.trim() || 'Группа'
    while (fixed.has(out)) out = `${out} (группа)`
    fixed.add(out)
    return { name: out, width: 20 }
  })
  const recordCols: { name: string; width: number; fmt?: string }[] = [
    { name: 'Дата', width: 12, fmt: 'dd.mm.yyyy' },
    { name: 'Неделя', width: 9 },
    { name: 'День', width: 7 },
    ...groupCols,
    { name: 'Спринт', width: 30 },
    { name: 'Подзадача', width: 26 },
    { name: 'Часы', width: 9, fmt: HOURS },
    { name: 'Источник', width: 11 },
    { name: 'Начало', width: 9 },
    { name: 'Конец', width: 9 },
  ]
  recordCols.forEach((c, i) => {
    records.getColumn(i + 1).width = c.width
    if (c.fmt) records.getColumn(i + 1).numFmt = c.fmt
  })
  records.addTable({
    name: 'Zapisi',
    ref: 'A1',
    headerRow: true,
    style: { theme: 'TableStyleLight1', showRowStripes: true },
    columns: recordCols.map((c) => ({ name: c.name, filterButton: true })),
    rows: r.records.length
      ? r.records.map((e) => [
          excelDate(e.date),
          e.week,
          e.weekday,
          ...e.dims,
          e.sprint,
          e.subtask,
          round2(e.hours),
          e.source,
          e.start,
          e.end,
        ])
      : [recordCols.map(() => null)],
  })
  records.getRow(1).height = 22
  // формат столбцов таблица не наследует — проставляем ячейкам явно
  const hoursCol = records.getColumn(recordCols.findIndex((c) => c.name === 'Часы') + 1).letter
  for (let i = 2; i <= records.rowCount; i++) {
    records.getCell(`A${i}`).numFmt = 'dd.mm.yyyy'
    records.getCell(`${hoursCol}${i}`).numFmt = HOURS
  }
  addTaskResults(wb,r.taskResults)
  return wb
}

export async function exportExcel(r: ReportData) {
  const buffer = await buildWorkbook(r).xlsx.writeBuffer()
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  triggerDownload(blob, `Отчёт_${r.from}_${r.to}.xlsx`)
}

/* ── отчёт для клиента (0.66): задачи — часы — ставка — сумма ─────── */

/** Книга для клиента: лист «Отчёт» как документ и лист «Что сделано» по дням. */
export function buildClientWorkbook(s: ClientSnapshot): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook()
  wb.creator = s.owner || 'Semternity'
  wb.created = new Date(s.generatedAt)
  const ws = wb.addWorksheet('Отчёт')
  ws.columns = [{ width: 46 }, { width: 12 }, { width: 14 }, { width: 16 }, { width: 8 }]
  let line = 1
  const put = (text: string, font: Partial<ExcelJS.Font> = {}) => {
    const cell = ws.getCell(`A${line}`)
    cell.value = text
    cell.font = font
    cell.alignment = { wrapText: true, vertical: 'top' }
    line += 1
    return cell
  }
  put(`Отчёт о работе${s.number ? ` № ${s.number}` : ''}`, { bold: true, size: 14 })
  put(`Период: ${s.label}`)
  put(`Сформирован ${new Date(s.generatedAt).toLocaleString('ru-RU')}`, { color: { argb: MUTED } })
  line += 1
  // стороны: название и реквизиты построчно
  const party = (role: string, name: string, body?: string | null) => {
    put(role, { color: { argb: MUTED } })
    put(name, { bold: true })
    for (const row of (body ?? '').split(/\r?\n/).filter((x) => x.trim())) put(row.trim())
    line += 1
  }
  party('Исполнитель', s.owner || '—', s.requisites?.owner)
  party('Заказчик', s.client, s.requisites?.client)

  const head = ws.getRow(line)
  head.values = ['Задача', 'Часы', 'Ставка', 'Сумма', 'Валюта']
  head.font = { bold: true }
  head.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEAD_FILL } }
    cell.border = { bottom: { style: 'thin', color: { argb: 'FFD6D2C8' } } }
  })
  line += 1
  const first = line
  for (const sp of s.sprints) {
    const b = sp.bill
    const hours = b ? b.hours + (s.includeOvertime ? b.overHours : 0) : sp.factPeriod
    const row = ws.getRow(line)
    row.values = [sp.name, round2(hours), b ? b.rate : null, null, b ? b.currency : null]
    row.getCell(2).numFmt = HOURS
    row.getCell(3).numFmt = MONEY
    // сумма — формулой: клиент видит, из чего она сложилась, и может проверить
    if (b) row.getCell(4).value = { formula: `ROUND(B${line}*C${line},2)`, result: b.amount + (s.includeOvertime ? b.overAmount : 0) }
    row.getCell(4).numFmt = MONEY
    line += 1
    if (b && b.overHours > 0.004) {
      const note = ws.getRow(line)
      note.values = [`   сверх плана ${round2(b.overHours)} ч — ${s.includeOvertime ? 'в сумме' : 'не в сумме'}`]
      note.font = { color: { argb: TERRA }, size: 9 }
      line += 1
    }
    for (const sub of s.subs?.[sp.id] ?? []) {
      const r = ws.getRow(line)
      r.values = [`   ${sub.name}`, round2(sub.hours)]
      r.font = { color: { argb: MUTED }, size: 9 }
      r.getCell(2).numFmt = HOURS
      line += 1
    }
  }
  const last = line - 1
  line += 1
  for (const t of s.billing) {
    const row = ws.getRow(line)
    row.values = [`Итого к оплате, ${t.currency}`, round2(t.hours + (s.includeOvertime ? t.overHours : 0)), null, null, t.currency]
    // итог по валюте — суммой по строкам этой валюты
    row.getCell(4).value = { formula: `SUMIF(E${first}:E${last},"${t.currency}",D${first}:D${last})`, result: t.due }
    row.font = { bold: true }
    row.getCell(2).numFmt = HOURS
    row.getCell(4).numFmt = MONEY
    row.eachCell((cell) => {
      cell.border = { top: { style: 'thin', color: { argb: 'FF6B6860' } } }
    })
    line += 1
  }
  if (!s.billing.length) {
    const row = ws.getRow(line)
    row.values = ['Итого часов', round2(s.hours)]
    row.font = { bold: true }
    row.getCell(2).numFmt = HOURS
  }

  if(s.results?.length){const res=wb.addWorksheet('Результаты');res.addRow(['Дата','Результат','Запись']);for(const r of s.results)res.addRow([r.date,r.text,r.source]);res.getColumn(2).width=65}
  const journal = s.journal ?? []
  if (journal.length) {
    const j = sheet(wb, 'Что сделано', [
      { header: 'Дата', key: 'date', width: 12, fmt: 'dd.mm.yyyy' },
      { header: 'Задача', key: 'title', width: 50 },
      { header: 'Часы', key: 'hours', width: 10, fmt: HOURS },
      ...(s.withNotes ? [{ header: 'Комментарий', key: 'note', width: 60 }] : []),
    ])
    for (const day of journal) {
      for (const row of day.rows) {
        j.addRow({ date: excelDate(day.date), title: row.title, hours: round2(row.hours), note: row.notes.join(' · ') })
      }
    }
    filter(j, s.withNotes ? 4 : 3)
  }
  addTaskResults(wb,s.taskResults)
  return wb
}

export async function exportClientExcel(s: ClientSnapshot, filename: string) {
  const buffer = await buildClientWorkbook(s).xlsx.writeBuffer()
  triggerDownload(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), filename)
}
