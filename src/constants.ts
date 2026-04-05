import os from 'os'
import path from 'path'

const home = os.homedir()

export const DEFAULT_PDF_INPUT_DIR = path.join(home, 'Downloads', 'resumes')
export const DEFAULT_TEXT_OUTPUT_DIR = path.join(home, 'Downloads', 'resumes-text')
export const DEFAULT_RESULTS_DIR = path.join(home, 'Downloads', 'resumes-results')
export const DEFAULT_SCORES_DIR = path.join(home, 'Downloads', 'resumes-results', 'scores')

export const CLAUDE_MODEL = 'claude-sonnet-4-20250514'
export const SCORING_CONCURRENCY = 5
export const MAX_RETRIES = 3
