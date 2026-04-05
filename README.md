# Resume Screener

CLI tool that OCRs PDF resumes, screens them against configurable criteria using Claude AI, and provides a web UI for reviewing candidates.

## Prerequisites

- **Node.js 18+**
- **Ghostscript** — required for PDF rasterization
  ```bash
  # macOS
  brew install ghostscript

  # Ubuntu/Debian
  sudo apt-get install ghostscript
  ```
- **Anthropic API key** — for Claude-powered screening

## Setup

```bash
git clone <repo-url>
cd resume-screener
npm install

# Set your API key
export ANTHROPIC_API_KEY=sk-ant-api03-...
```

## Usage

### Full pipeline

```bash
npx tsx src/cli.ts run --pdf-dir ~/Downloads/resumes
```

This runs all 3 steps: convert → score → report.

### Individual commands

```bash
# 1. OCR all PDFs to text (parallel, uses all CPU cores)
npx tsx src/cli.ts convert --input ~/Downloads/resumes --output ~/Downloads/resumes-text

# 2. Score resumes with Claude (idempotent, interruptible)
npx tsx src/cli.ts score --limit 10          # score 10 at a time
npx tsx src/cli.ts score                     # score all remaining
npx tsx src/cli.ts score --concurrency 10    # faster, more parallel API calls

# 3. Export Excel tracker
npx tsx src/cli.ts report

# 4. Launch web review UI
npx tsx src/cli.ts review --port 3456
```

### npm scripts (shortcuts)

```bash
npm run convert -- --input ~/Downloads/resumes
npm run score -- --limit 10
npm run report
npm run review
```

## Web Review UI

```bash
npx tsx src/cli.ts review
# Opens at http://localhost:3333
```

Features:
- **Dashboard** — cohort analysis, skip reason breakdown, tier distribution, school distribution, education gate stats
- **Review** — side-by-side resume text + scoring data, pass/fail buttons, notes
- **Keyboard shortcuts** — `P` pass, `F` fail, `↑↓` or `j/k` navigate
- **Export** — click "Export Excel" to regenerate `Candidate_Tracker.xlsx` with verdicts

## How it works

### 1. Convert (OCR)

Each PDF is rasterized at 300 DPI using Ghostscript, preprocessed with Sharp (greyscale, normalize, sharpen), then OCR'd with Tesseract.js with table detection enabled. All pages are concatenated into a single `.txt` per resume. Runs in parallel (one worker per CPU core).

### 2. Score

Each resume's text is sent to Claude Sonnet with a detailed screening prompt that enforces:

1. **Education gate** (first) — Masters candidates must show a US undergrad. BS/BA candidates must have a US school. No US school listed = skip.
2. **Hard filters** — graduation by end of 2026, web app dev as primary focus (role descriptions, not skills list), 2+ professional web roles, modern stack in practice
3. **Tier assignment** — Tier 1 (strong builder signals, multiple web roles, top school, AI/LLM in web products) vs Tier 2 (clear web focus, missing one dimension) vs Skip

All results are persisted to a single `screening-results.json` working file. The process is fully **idempotent** — you can interrupt and resume at any time. Already-scored resumes are never re-scored.

### 3. Report

Reads `screening-results.json` and generates `Candidate_Tracker.xlsx` with two sheets:
- **Screen Candidates** — Tier 1 & 2 with verdict, school, web experience, AI/LLM experience, why screen
- **Skipped (with reasons)** — all skipped candidates with specific skip reasons

## Customizing screening criteria

Edit `src/score/screeningPrompt.ts` to change:
- Education requirements
- Hard filters
- Tier 1/Tier 2 definitions
- Skip reason categories

## Output locations (defaults)

| Output | Path |
|---|---|
| Text files | `~/Downloads/resumes-text/` |
| Working file | `~/Downloads/resumes-results/screening-results.json` |
| Excel tracker | `~/Downloads/resumes-results/Candidate_Tracker.xlsx` |

All paths are configurable via CLI flags. Run any command with `--help` for options.
