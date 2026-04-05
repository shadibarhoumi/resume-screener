import fs from 'fs'
import os from 'os'
import path from 'path'

import ExcelJS from 'exceljs'

import { ReportOptions, WorkingData, ScreeningResult } from '../types'
import { DEFAULT_RESULTS_DIR } from '../constants'

function resolveHome(dir: string): string {
  if (dir.startsWith('~')) {
    return path.join(os.homedir(), dir.slice(1))
  }
  return dir
}

export async function handleReport(options: ReportOptions): Promise<void> {
  const outputDir = resolveHome(options.output || DEFAULT_RESULTS_DIR)
  // Input defaults to same dir as output (working file lives there)
  const inputDir = resolveHome(options.input || outputDir)

  const workingFile = path.join(inputDir, 'screening-results.json')

  if (!fs.existsSync(workingFile)) {
    console.error(`No working file found at ${workingFile}. Run 'score' first.`)
    process.exit(1)
  }

  const data: WorkingData = JSON.parse(fs.readFileSync(workingFile, 'utf-8'))
  const results = Object.values(data.results)

  console.log(`Read ${results.length} scored resumes from ${workingFile}`)

  // Separate into screened and skipped
  const screened = results
    .filter((r) => r.tier === 1 || r.tier === 2)
    .sort((a, b) => {
      if (a.tier !== b.tier) return (a.tier as number) - (b.tier as number)
      return a.name.localeCompare(b.name)
    })

  const skipped = results
    .filter((r) => r.tier === 'skip')
    .sort((a, b) => a.name.localeCompare(b.name))

  console.log(`Tier 1: ${screened.filter((r) => r.tier === 1).length}`)
  console.log(`Tier 2: ${screened.filter((r) => r.tier === 2).length}`)
  console.log(`Skipped: ${skipped.length}`)

  const workbook = new ExcelJS.Workbook()

  // --- Sheet 1: Screen Candidates ---
  const screenSheet = workbook.addWorksheet('Screen Candidates')

  const headerFill: ExcelJS.Fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF4472C4' },
  }
  const headerFont: Partial<ExcelJS.Font> = {
    bold: true,
    color: { argb: 'FFFFFFFF' },
    size: 11,
  }

  screenSheet.columns = [
    { header: 'Tier', key: 'tier', width: 6 },
    { header: 'Name', key: 'name', width: 25 },
    { header: 'Email', key: 'email', width: 30 },
    { header: 'School (Degree)', key: 'school', width: 40 },
    { header: 'Key Web App Experience', key: 'key_web_experience', width: 55 },
    { header: 'AI/LLM Experience', key: 'ai_llm_experience', width: 40 },
    { header: 'Why Screen', key: 'why_screen', width: 50 },
    { header: 'Resume File', key: 'resume_file', width: 30 },
    { header: 'Batch Date', key: 'batch_date', width: 12 },
    { header: 'Outreach Status', key: 'outreach_status', width: 15 },
  ]

  const headerRow = screenSheet.getRow(1)
  headerRow.eachCell((cell) => {
    cell.fill = headerFill
    cell.font = headerFont
    cell.alignment = { vertical: 'middle', wrapText: true }
  })

  const batchDate = new Date().toISOString().split('T')[0]

  for (const r of screened) {
    const row = screenSheet.addRow({
      tier: r.tier,
      name: r.name,
      email: r.email || '',
      school: r.school,
      key_web_experience: r.key_web_experience,
      ai_llm_experience: r.ai_llm_experience,
      why_screen: r.why_screen,
      resume_file: r.filename,
      batch_date: batchDate,
      outreach_status: '',
    })
    row.eachCell((cell) => {
      cell.alignment = { vertical: 'top', wrapText: true }
    })
  }

  screenSheet.views = [{ state: 'frozen', ySplit: 1 }]
  if (screened.length > 0) {
    screenSheet.autoFilter = { from: 'A1', to: `J${screened.length + 1}` }
  }

  // --- Sheet 2: Skipped (with reasons) ---
  const skipSheet = workbook.addWorksheet('Skipped (with reasons)')

  const skipHeaderFill: ExcelJS.Fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFED7D31' },
  }

  skipSheet.columns = [
    { header: 'Name', key: 'name', width: 25 },
    { header: 'School', key: 'school', width: 40 },
    { header: 'Reason Skipped', key: 'skip_reason', width: 70 },
    { header: 'Batch Date', key: 'batch_date', width: 12 },
  ]

  const skipHeaderRow = skipSheet.getRow(1)
  skipHeaderRow.eachCell((cell) => {
    cell.fill = skipHeaderFill
    cell.font = headerFont
    cell.alignment = { vertical: 'middle', wrapText: true }
  })

  for (const r of skipped) {
    const row = skipSheet.addRow({
      name: r.name,
      school: r.school,
      skip_reason: r.skip_reason || 'No specific reason recorded',
      batch_date: batchDate,
    })
    row.eachCell((cell) => {
      cell.alignment = { vertical: 'top', wrapText: true }
    })
  }

  skipSheet.views = [{ state: 'frozen', ySplit: 1 }]
  if (skipped.length > 0) {
    skipSheet.autoFilter = { from: 'A1', to: `D${skipped.length + 1}` }
  }

  const outputPath = path.join(outputDir, 'Candidate_Tracker.xlsx')
  await workbook.xlsx.writeFile(outputPath)
  console.log(`\nTracker written to ${outputPath}`)
}
