import fs from 'fs'
import os from 'os'
import path from 'path'

import asyncPool from 'tiny-async-pool'

import { ScoreOptions, WorkingData, ScreeningResult } from '../types'
import {
  DEFAULT_TEXT_OUTPUT_DIR,
  DEFAULT_RESULTS_DIR,
  SCORING_CONCURRENCY,
} from '../constants'
import { sendToClaudeForScreening } from './sendToClaudeForScreening'
import { runEducationAudit } from './educationAudit'

function resolveHome(dir: string): string {
  if (dir.startsWith('~')) {
    return path.join(os.homedir(), dir.slice(1))
  }
  return dir
}

function loadWorkingData(filePath: string): WorkingData {
  if (fs.existsSync(filePath)) {
    return JSON.parse(fs.readFileSync(filePath, 'utf-8'))
  }
  return {
    metadata: {
      created_at: new Date().toISOString(),
      last_updated: new Date().toISOString(),
      total_resumes: 0,
      scored: 0,
      errors: 0,
      education_audit_run: false,
    },
    results: {},
    errors: {},
  }
}

function saveWorkingData(filePath: string, data: WorkingData): void {
  data.metadata.last_updated = new Date().toISOString()
  data.metadata.scored = Object.keys(data.results).length
  data.metadata.errors = Object.keys(data.errors).length
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2))
}

export async function handleScore(options: ScoreOptions): Promise<void> {
  const inputDir = resolveHome(options.input || DEFAULT_TEXT_OUTPUT_DIR)
  const outputDir = resolveHome(options.output || DEFAULT_RESULTS_DIR)
  const concurrency = parseInt(options.concurrency) || SCORING_CONCURRENCY
  const limit = options.limit ? parseInt(options.limit) : undefined

  fs.mkdirSync(outputDir, { recursive: true })

  const workingFile = path.join(outputDir, 'screening-results.json')
  const data = loadWorkingData(workingFile)

  // List text files
  const textFiles = fs
    .readdirSync(inputDir)
    .filter((f) => f.endsWith('.txt'))
    .sort()

  data.metadata.total_resumes = textFiles.length

  // Filter out already-scored (idempotent)
  let filesToProcess = textFiles.filter((f) => {
    const basename = f.replace('.txt', '')
    return !data.results[basename] && !data.errors[basename]
  })

  // Apply limit if set
  if (limit && limit > 0) {
    filesToProcess = filesToProcess.slice(0, limit)
  }

  console.log(`Working file: ${workingFile}`)
  console.log(`Total text files: ${textFiles.length}`)
  console.log(`Already scored: ${Object.keys(data.results).length}`)
  console.log(`Previous errors: ${Object.keys(data.errors).length}`)
  console.log(`To process: ${filesToProcess.length}`)
  console.log(`Concurrency: ${concurrency}\n`)

  if (filesToProcess.length === 0) {
    console.log('Nothing new to score.')
  } else {
    let processed = 0
    const total = filesToProcess.length
    const startTime = Date.now()

    const processFile = async (filename: string) => {
      const basename = filename.replace('.txt', '')
      const textPath = path.join(inputDir, filename)
      const resumeText = fs.readFileSync(textPath, 'utf-8')
      const fileStart = Date.now()

      try {
        const { result, rawText } = await sendToClaudeForScreening(
          resumeText,
          filename.replace('.txt', '.pdf'),
        )

        if (result) {
          data.results[basename] = result
        } else {
          data.errors[basename] = `Parse error: ${rawText.slice(0, 200)}`
        }
      } catch (error) {
        data.errors[basename] = String(error)
      }

      // Persist after every result
      saveWorkingData(workingFile, data)

      processed++
      const elapsed = ((Date.now() - fileStart) / 1000).toFixed(1)
      const tier = data.results[basename]?.tier
      const label = tier ? `tier ${tier}` : 'error'
      console.log(`[${processed}/${total}] ${filename} — ${label} (${elapsed}s)`)

      return { filename }
    }

    for await (const _ of asyncPool(concurrency, filesToProcess, processFile)) {
      // progress logged inside processFile
    }

    const wallTime = ((Date.now() - startTime) / 1000).toFixed(1)
    console.log(`\nScoring complete. ${processed} processed in ${wallTime}s.`)
  }

  // Print summary
  const tier1 = Object.values(data.results).filter((r) => r.tier === 1).length
  const tier2 = Object.values(data.results).filter((r) => r.tier === 2).length
  const skips = Object.values(data.results).filter((r) => r.tier === 'skip').length
  console.log(`\nRunning totals: ${tier1} Tier 1 | ${tier2} Tier 2 | ${skips} Skip | ${Object.keys(data.errors).length} errors`)

  saveWorkingData(workingFile, data)
}
