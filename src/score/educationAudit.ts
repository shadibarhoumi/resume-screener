import fs from 'fs'
import path from 'path'

import { WorkingData } from '../types'
import { sendEducationAudit } from './sendToClaudeForScreening'

export async function runEducationAudit(
  workingFile: string,
  textDir: string,
): Promise<{ corrected: number; flagged: number }> {
  const data: WorkingData = JSON.parse(fs.readFileSync(workingFile, 'utf-8'))

  let corrected = 0
  let flagged = 0

  for (const [basename, result] of Object.entries(data.results)) {
    if (!result.education_check?.has_masters) continue
    if (!result.education_check?.education_gate_passed) continue

    if (!result.education_check.undergrad_institution) {
      console.log(`  FLAGGED: ${result.name} — Masters candidate, undergrad unknown`)
      flagged++
      continue
    }

    const textFile = path.join(textDir, `${basename}.txt`)
    if (!fs.existsSync(textFile)) {
      console.log(`  WARN: No text file for ${basename}, skipping audit`)
      continue
    }

    const resumeText = fs.readFileSync(textFile, 'utf-8')
    console.log(`  Auditing: ${result.name} (${result.education_check.undergrad_institution})`)

    const { result: auditResult } = await sendEducationAudit(
      resumeText,
      result.education_check.undergrad_institution,
      result.education_check.undergrad_country,
    )

    if (!auditResult) {
      console.log(`  WARN: Audit parse failed for ${result.name}`)
      flagged++
      continue
    }

    if (!auditResult.original_correct) {
      console.log(`  CORRECTION: ${result.name} — ${auditResult.audit_notes}`)

      result.education_check.undergrad_institution = auditResult.corrected_undergrad_institution
      result.education_check.undergrad_country = auditResult.corrected_undergrad_country
      result.education_check.has_masters = auditResult.corrected_has_masters
      result.education_check.education_gate_passed = auditResult.corrected_education_gate_passed

      if (!auditResult.corrected_education_gate_passed) {
        result.tier = 'skip'
        result.skip_reason = `Non-US undergrad (${auditResult.corrected_undergrad_institution}, ${auditResult.corrected_undergrad_country}) for Masters candidate [caught by audit]`
      }

      corrected++
    }
  }

  // Save updates
  data.metadata.education_audit_run = true
  data.metadata.last_updated = new Date().toISOString()
  fs.writeFileSync(workingFile, JSON.stringify(data, null, 2))

  return { corrected, flagged }
}
