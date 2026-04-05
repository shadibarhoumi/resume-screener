import Anthropic from '@anthropic-ai/sdk'

import { ScreeningResult, EducationAuditResult } from '../types'
import { CLAUDE_MODEL, MAX_RETRIES } from '../constants'
import { getSystemPrompt, getUserPrompt, getEducationAuditPrompt } from './screeningPrompt'

const anthropic = new Anthropic() // uses ANTHROPIC_API_KEY env var

function parseJsonResponse(text: string): any {
  // Strip markdown code fences if present
  const cleaned = text
    .replace(/^```json?\n?/m, '')
    .replace(/\n?```$/m, '')
    .trim()
  return JSON.parse(cleaned)
}

async function callWithRetry<T>(fn: () => Promise<T>): Promise<T> {
  let lastError: Error | null = null
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      return await fn()
    } catch (error) {
      lastError = error as Error
      if (attempt < MAX_RETRIES) {
        const delay = Math.pow(2, attempt - 1) * 1000 // 1s, 2s, 4s
        console.log(`  Retry ${attempt}/${MAX_RETRIES} after ${delay}ms...`)
        await new Promise((r) => setTimeout(r, delay))
      }
    }
  }
  throw lastError
}

export async function sendToClaudeForScreening(
  resumeText: string,
  filename: string,
): Promise<{ result: ScreeningResult | null; rawText: string }> {
  const response = await callWithRetry(() =>
    anthropic.messages.create({
      model: CLAUDE_MODEL,
      max_tokens: 1024,
      system: getSystemPrompt(),
      messages: [
        {
          role: 'user',
          content: getUserPrompt(resumeText, filename),
        },
      ],
    }),
  )

  const rawText =
    response.content[0].type === 'text' ? response.content[0].text : ''

  try {
    const result = parseJsonResponse(rawText) as ScreeningResult
    result.filename = filename
    return { result, rawText }
  } catch {
    return { result: null, rawText }
  }
}

export async function sendEducationAudit(
  resumeText: string,
  undergradInstitution: string | null,
  undergradCountry: string | null,
): Promise<{ result: EducationAuditResult | null; rawText: string }> {
  const response = await callWithRetry(() =>
    anthropic.messages.create({
      model: CLAUDE_MODEL,
      max_tokens: 512,
      messages: [
        {
          role: 'user',
          content: getEducationAuditPrompt(
            resumeText,
            undergradInstitution,
            undergradCountry,
          ),
        },
      ],
    }),
  )

  const rawText =
    response.content[0].type === 'text' ? response.content[0].text : ''

  try {
    const result = parseJsonResponse(rawText) as EducationAuditResult
    return { result, rawText }
  } catch {
    return { result: null, rawText }
  }
}
