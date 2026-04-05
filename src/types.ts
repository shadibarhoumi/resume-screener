export interface EducationCheck {
  has_masters: boolean
  undergrad_institution: string | null
  undergrad_country: string | null
  education_gate_passed: boolean
}

export interface ScreeningResult {
  filename: string
  name: string
  email: string | null
  school: string
  education_check: EducationCheck
  tier: 1 | 2 | 'skip'
  key_web_experience: string
  ai_llm_experience: string
  why_screen: string
  skip_reason: string | null
}

export interface EducationAuditResult {
  original_correct: boolean
  corrected_undergrad_institution: string
  corrected_undergrad_country: string
  corrected_has_masters: boolean
  corrected_education_gate_passed: boolean
  audit_notes: string
}

/** Persistent working file schema */
export interface WorkingData {
  metadata: {
    created_at: string
    last_updated: string
    total_resumes: number
    scored: number
    errors: number
    education_audit_run: boolean
  }
  results: Record<string, ScreeningResult>  // keyed by basename (no extension)
  errors: Record<string, string>            // keyed by basename, value is error message
}

export interface ConvertOptions {
  input: string
  output: string
}

export interface ScoreOptions {
  input: string
  output: string
  concurrency: string
  limit?: string
}

export interface ReportOptions {
  input: string
  output: string
}

export interface RunOptions {
  pdfDir: string
  textDir: string
  resultsDir: string
  concurrency: string
}
