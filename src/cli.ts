#!/usr/bin/env ts-node

import path from 'path'

import { Command } from 'commander'

import { handleConvert } from './convert/handleConvert'
import { handleScore } from './score/handleScore'
import { handleReport } from './report/handleReport'
import { startReviewServer } from './review/server'
import {
  DEFAULT_PDF_INPUT_DIR,
  DEFAULT_TEXT_OUTPUT_DIR,
  DEFAULT_RESULTS_DIR,
  SCORING_CONCURRENCY,
} from './constants'

const program = new Command()
program.description('Resume Screening CLI — OCR, score, and generate tracker')
program.version('0.1.0')

program
  .command('convert')
  .description('OCR all PDFs from source dir to text files')
  .option('--input <dir>', 'Input PDF directory', DEFAULT_PDF_INPUT_DIR)
  .option('--output <dir>', 'Output text directory', DEFAULT_TEXT_OUTPUT_DIR)
  .option('--concurrency <n>', 'Parallel OCR workers (default: CPU count)')
  .action(handleConvert)

program
  .command('score')
  .description('Score text files against screening criteria using Claude')
  .option('--input <dir>', 'Input text directory', DEFAULT_TEXT_OUTPUT_DIR)
  .option('--output <dir>', 'Results directory (working file lives here)', DEFAULT_RESULTS_DIR)
  .option('--concurrency <n>', 'Parallel API calls', String(SCORING_CONCURRENCY))
  .option('--limit <n>', 'Max resumes to score in this run')
  .action(handleScore)

program
  .command('report')
  .description('Generate Candidate_Tracker.xlsx from screening results')
  .option('--input <dir>', 'Directory containing screening-results.json', DEFAULT_RESULTS_DIR)
  .option('--output <dir>', 'Output XLSX directory', DEFAULT_RESULTS_DIR)
  .action(handleReport)

program
  .command('run')
  .description('Run full pipeline: convert → score → report')
  .option('--pdf-dir <dir>', 'Source PDF directory', DEFAULT_PDF_INPUT_DIR)
  .option('--text-dir <dir>', 'Intermediate text directory', DEFAULT_TEXT_OUTPUT_DIR)
  .option('--results-dir <dir>', 'Results directory', DEFAULT_RESULTS_DIR)
  .option('--concurrency <n>', 'Parallel scoring calls', String(SCORING_CONCURRENCY))
  .action(async (options) => {
    console.log('=== Step 1/3: Converting PDFs to text ===\n')
    await handleConvert({ input: options.pdfDir, output: options.textDir })

    console.log('\n=== Step 2/3: Scoring resumes with Claude ===\n')
    await handleScore({
      input: options.textDir,
      output: options.resultsDir,
      concurrency: options.concurrency,
    })

    console.log('\n=== Step 3/3: Generating tracker spreadsheet ===\n')
    await handleReport({ input: options.resultsDir, output: options.resultsDir })

    console.log('\n=== Done! ===')
  })

program
  .command('review')
  .description('Launch web UI to review and pass/fail candidates')
  .option('--port <n>', 'Port number', '3333')
  .option('--results-dir <dir>', 'Results directory', DEFAULT_RESULTS_DIR)
  .option('--text-dir <dir>', 'Text files directory', DEFAULT_TEXT_OUTPUT_DIR)
  .action((options) => {
    startReviewServer({
      port: parseInt(options.port),
      resultsDir: options.resultsDir,
      textDir: options.textDir,
    })
  })

program.parseAsync()
