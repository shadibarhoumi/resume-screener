import express from 'express'
import fs from 'fs'
import os from 'os'
import path from 'path'

import ExcelJS from 'exceljs'

import { WorkingData } from '../types'
import { DEFAULT_RESULTS_DIR, DEFAULT_TEXT_OUTPUT_DIR } from '../constants'

function resolveHome(dir: string): string {
  if (dir.startsWith('~')) return path.join(os.homedir(), dir.slice(1))
  return dir
}

export function startReviewServer(options: {
  port: number
  resultsDir: string
  textDir: string
}) {
  const resultsDir = resolveHome(options.resultsDir || DEFAULT_RESULTS_DIR)
  const textDir = resolveHome(options.textDir || DEFAULT_TEXT_OUTPUT_DIR)
  const workingFile = path.join(resultsDir, 'screening-results.json')

  function loadData(): WorkingData {
    return JSON.parse(fs.readFileSync(workingFile, 'utf-8'))
  }

  function saveData(data: WorkingData) {
    data.metadata.last_updated = new Date().toISOString()
    fs.writeFileSync(workingFile, JSON.stringify(data, null, 2))
  }

  const app = express()
  app.use(express.json())

  // Serve the frontend
  app.get('/', (_req, res) => {
    res.sendFile(path.join(__dirname, 'frontend.html'))
  })

  // API: get all candidates + analytics
  app.get('/api/candidates', (_req, res) => {
    const data = loadData()
    const results = Object.entries(data.results).map(([key, r]) => ({
      id: key,
      ...r,
    }))
    res.json({ metadata: data.metadata, results })
  })

  // API: get resume text
  app.get('/api/resume/:id', (req, res) => {
    const textFile = path.join(textDir, `${req.params.id}.txt`)
    if (!fs.existsSync(textFile)) {
      return res.status(404).json({ error: 'Resume text not found' })
    }
    res.type('text/plain').send(fs.readFileSync(textFile, 'utf-8'))
  })

  // API: update candidate verdict (pass/fail)
  app.post('/api/verdict/:id', (req, res) => {
    const { verdict, notes } = req.body // verdict: "pass" | "fail" | null
    const data = loadData()
    const result = data.results[req.params.id]
    if (!result) return res.status(404).json({ error: 'Candidate not found' })

    ;(result as any).verdict = verdict
    ;(result as any).verdict_notes = notes || null
    ;(result as any).verdict_at = new Date().toISOString()
    saveData(data)
    res.json({ ok: true })
  })

  // API: export Excel with verdicts
  app.post('/api/export', async (_req, res) => {
    const data = loadData()
    const results = Object.values(data.results)

    const workbook = new ExcelJS.Workbook()

    // Sheet 1: Screen Candidates (with verdicts)
    const screenSheet = workbook.addWorksheet('Screen Candidates')
    const hdrFill: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4472C4' } }
    const hdrFont: Partial<ExcelJS.Font> = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 }

    screenSheet.columns = [
      { header: 'Verdict', key: 'verdict', width: 10 },
      { header: 'Tier', key: 'tier', width: 6 },
      { header: 'Name', key: 'name', width: 25 },
      { header: 'Email', key: 'email', width: 30 },
      { header: 'School (Degree)', key: 'school', width: 40 },
      { header: 'Key Web App Experience', key: 'key_web_experience', width: 55 },
      { header: 'AI/LLM Experience', key: 'ai_llm_experience', width: 40 },
      { header: 'Why Screen', key: 'why_screen', width: 50 },
      { header: 'Notes', key: 'notes', width: 30 },
      { header: 'Resume File', key: 'resume_file', width: 30 },
    ]

    screenSheet.getRow(1).eachCell((cell) => {
      cell.fill = hdrFill; cell.font = hdrFont
      cell.alignment = { vertical: 'middle', wrapText: true }
    })

    const screened = results
      .filter((r) => r.tier === 1 || r.tier === 2)
      .sort((a, b) => {
        if (a.tier !== b.tier) return (a.tier as number) - (b.tier as number)
        return a.name.localeCompare(b.name)
      })

    const passFill: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2EFDA' } }
    const failFill: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFCE4EC' } }

    for (const r of screened) {
      const v = (r as any).verdict
      const row = screenSheet.addRow({
        verdict: v ? v.toUpperCase() : '',
        tier: r.tier,
        name: r.name,
        email: r.email || '',
        school: r.school,
        key_web_experience: r.key_web_experience,
        ai_llm_experience: r.ai_llm_experience,
        why_screen: r.why_screen,
        notes: (r as any).verdict_notes || '',
        resume_file: r.filename,
      })
      row.eachCell((cell) => { cell.alignment = { vertical: 'top', wrapText: true } })
      if (v === 'pass') row.eachCell((cell) => { cell.fill = passFill })
      if (v === 'fail') row.eachCell((cell) => { cell.fill = failFill })
    }

    screenSheet.views = [{ state: 'frozen', ySplit: 1 }]

    // Sheet 2: Skipped
    const skipSheet = workbook.addWorksheet('Skipped (with reasons)')
    const skipFill: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFED7D31' } }

    skipSheet.columns = [
      { header: 'Name', key: 'name', width: 25 },
      { header: 'School', key: 'school', width: 40 },
      { header: 'Reason Skipped', key: 'skip_reason', width: 70 },
    ]
    skipSheet.getRow(1).eachCell((cell) => {
      cell.fill = skipFill; cell.font = hdrFont
      cell.alignment = { vertical: 'middle', wrapText: true }
    })

    results
      .filter((r) => r.tier === 'skip')
      .sort((a, b) => a.name.localeCompare(b.name))
      .forEach((r) => {
        const row = skipSheet.addRow({
          name: r.name,
          school: r.school,
          skip_reason: r.skip_reason || '',
        })
        row.eachCell((cell) => { cell.alignment = { vertical: 'top', wrapText: true } })
      })

    skipSheet.views = [{ state: 'frozen', ySplit: 1 }]

    const outputPath = path.join(resultsDir, 'Candidate_Tracker.xlsx')
    await workbook.xlsx.writeFile(outputPath)
    res.json({ ok: true, path: outputPath })
  })

  // API: analytics data
  app.get('/api/analytics', (_req, res) => {
    const data = loadData()
    const results = Object.values(data.results)

    // Skip reason categories
    const skipReasons: Record<string, number> = {}
    results
      .filter((r) => r.tier === 'skip')
      .forEach((r) => {
        const reason = categorizeSkipReason(r.skip_reason || '')
        skipReasons[reason] = (skipReasons[reason] || 0) + 1
      })

    // School distribution for screened candidates
    const schools: Record<string, number> = {}
    results
      .filter((r) => r.tier === 1 || r.tier === 2)
      .forEach((r) => {
        const school = extractSchoolName(r.school)
        schools[school] = (schools[school] || 0) + 1
      })

    // Education gate stats
    const mastersTotal = results.filter((r) => r.education_check?.has_masters).length
    const mastersSkipped = results.filter(
      (r) => r.education_check?.has_masters && !r.education_check?.education_gate_passed,
    ).length
    const noUndergradListed = results.filter(
      (r) =>
        r.education_check?.has_masters &&
        !r.education_check?.undergrad_institution &&
        !r.education_check?.education_gate_passed,
    ).length

    // Verdict stats
    const verdicts = { pass: 0, fail: 0, pending: 0 }
    results
      .filter((r) => r.tier === 1 || r.tier === 2)
      .forEach((r) => {
        const v = (r as any).verdict
        if (v === 'pass') verdicts.pass++
        else if (v === 'fail') verdicts.fail++
        else verdicts.pending++
      })

    // Tier breakdown
    const tiers = {
      tier1: results.filter((r) => r.tier === 1).length,
      tier2: results.filter((r) => r.tier === 2).length,
      skip: results.filter((r) => r.tier === 'skip').length,
    }

    res.json({
      total: results.length,
      tiers,
      verdicts,
      skipReasons: Object.entries(skipReasons)
        .sort((a, b) => b[1] - a[1])
        .map(([reason, count]) => ({ reason, count })),
      schools: Object.entries(schools)
        .sort((a, b) => b[1] - a[1])
        .map(([school, count]) => ({ school, count })),
      educationGate: {
        mastersTotal,
        mastersSkipped,
        noUndergradListed,
        passRate: mastersTotal > 0
          ? ((mastersTotal - mastersSkipped) / mastersTotal * 100).toFixed(1)
          : '0',
      },
    })
  })

  app.listen(options.port, () => {
    console.log(`\n  Review UI running at http://localhost:${options.port}\n`)
  })
}

function categorizeSkipReason(reason: string): string {
  const r = reason.toLowerCase()
  if (r.includes('non-us undergrad') || r.includes('no us undergrad')) return 'Non-US Undergrad (Masters)'
  if (r.includes('non-us') && !r.includes('masters')) return 'Non-US Undergrad (BS/BA)'
  if (r.includes('ml/research') || r.includes('ml primary') || r.includes('research primary')) return 'ML/Research Focus'
  if (r.includes('data science') || r.includes('data analyst')) return 'Data Science Focus'
  if (r.includes('backend') || r.includes('infra only') || r.includes('systems')) return 'Backend/Infra Only'
  if (r.includes('mobile') || r.includes('ios')) return 'Mobile/iOS Only'
  if (r.includes('single web') || r.includes('one brief')) return 'Single Web Touchpoint'
  if (r.includes('keyword') || r.includes('skills section')) return 'Keywords Only (No Web Roles)'
  if (r.includes('2027') || r.includes('too junior') || r.includes('no professional')) return 'Too Junior / Late Graduation'
  if (r.includes('enterprise') || r.includes('legacy')) return 'Enterprise/Legacy Stack'
  return 'Other'
}

function extractSchoolName(school: string): string {
  // "Georgia Tech — M.S. CS (3.8)" → "Georgia Tech"
  const dash = school.indexOf('—')
  const hyphen = school.indexOf(' - ')
  const sep = dash !== -1 ? dash : hyphen !== -1 ? hyphen : school.length
  return school.slice(0, sep).trim()
}
