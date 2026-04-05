import fs from 'fs'
import os from 'os'
import path from 'path'

import { PDFDocument } from 'pdf-lib'
import { fromPath } from 'pdf2pic'
import sharp from 'sharp'
import { PSM, createWorker, Worker } from 'tesseract.js'
import asyncPool from 'tiny-async-pool'

import { ConvertOptions } from '../types'
import { DEFAULT_PDF_INPUT_DIR, DEFAULT_TEXT_OUTPUT_DIR } from '../constants'

function resolveHome(dir: string): string {
  if (dir.startsWith('~')) {
    return path.join(os.homedir(), dir.slice(1))
  }
  return dir
}

async function ocrPdf(
  pdfPath: string,
  outputDir: string,
  worker: Worker,
): Promise<{ filename: string; timeMs: number; skipped: boolean }> {
  const start = Date.now()
  const filename = path.basename(pdfPath)
  const basename = filename.replace('.pdf', '')
  const outputFilePath = path.join(outputDir, `${basename}.txt`)

  if (fs.existsSync(outputFilePath)) {
    return { filename, timeMs: Date.now() - start, skipped: true }
  }

  const pdfBuffer = fs.readFileSync(pdfPath)
  const pdfDoc = await PDFDocument.load(new Uint8Array(pdfBuffer))
  const numPages = pdfDoc.getPageCount()

  // Use a unique temp dir per file to avoid collisions in parallel
  const tempDir = path.join(outputDir, `.tmp-${basename}`)
  fs.mkdirSync(tempDir, { recursive: true })

  const pageTexts: string[] = []

  for (let pageNum = 1; pageNum <= numPages; pageNum++) {
    const convert = fromPath(pdfPath, {
      density: 300,
      saveFilename: `${basename}_p${pageNum}`,
      savePath: tempDir,
      format: 'png',
      width: 2000,
      height: 2000,
      preserveAspectRatio: true,
    })

    const result = await convert(pageNum, { responseType: 'image' })

    if (result.path) {
      const preprocessedPath = result.path.replace('.png', '_pre.png')
      await sharp(result.path)
        .greyscale()
        .normalize()
        .sharpen()
        .toFile(preprocessedPath)

      const {
        data: { text },
      } = await worker.recognize(preprocessedPath)

      pageTexts.push(text)

      fs.unlinkSync(result.path)
      fs.unlinkSync(preprocessedPath)
    } else {
      pageTexts.push('')
    }
  }

  // Clean up temp dir
  try {
    fs.rmSync(tempDir, { recursive: true, force: true })
  } catch {}

  const combined = pageTexts.join('\n\n--- Page Break ---\n\n')
  fs.writeFileSync(outputFilePath, combined)

  return { filename, timeMs: Date.now() - start, skipped: false }
}

export async function handleConvert(options: ConvertOptions): Promise<void> {
  const inputDir = resolveHome(options.input || DEFAULT_PDF_INPUT_DIR)
  const outputDir = resolveHome(options.output || DEFAULT_TEXT_OUTPUT_DIR)
  const concurrency = parseInt((options as any).concurrency) || os.cpus().length

  fs.mkdirSync(outputDir, { recursive: true })

  const pdfFiles = fs
    .readdirSync(inputDir)
    .filter((f) => f.toLowerCase().endsWith('.pdf'))
    .sort()

  console.log(`Found ${pdfFiles.length} PDFs in ${inputDir}`)
  console.log(`Output directory: ${outputDir}`)
  console.log(`Parallelism: ${concurrency} workers\n`)

  // Pre-create a pool of tesseract workers
  console.log('Initializing tesseract workers...')
  const workers: Worker[] = []
  for (let i = 0; i < concurrency; i++) {
    const worker = await createWorker('eng')
    await worker.setParameters({
      preserve_interword_spaces: '1',
      tessedit_pageseg_mode: PSM.AUTO,
      tessjs_create_hocr: '1',
      tessjs_create_tsv: '1',
      textord_tablefind_recognize_tables: '1',
      textord_tabfind_find_tables: '1',
    })
    workers.push(worker)
  }
  console.log(`${concurrency} workers ready.\n`)

  let processed = 0
  let skipped = 0
  const total = pdfFiles.length
  const times: number[] = []
  const globalStart = Date.now()

  // Round-robin worker assignment via index
  let workerIdx = 0
  const getWorker = () => {
    const w = workers[workerIdx % workers.length]
    workerIdx++
    return w
  }

  const processFile = async (filename: string) => {
    const worker = getWorker()
    try {
      const result = await ocrPdf(
        path.join(inputDir, filename),
        outputDir,
        worker,
      )
      processed++
      if (result.skipped) {
        skipped++
        console.log(`[${processed}/${total}] ${filename} — skipped (exists)`)
      } else {
        times.push(result.timeMs)
        const sec = (result.timeMs / 1000).toFixed(1)
        const avg = (times.reduce((a, b) => a + b, 0) / times.length / 1000).toFixed(1)
        console.log(`[${processed}/${total}] ${filename} — ${sec}s (avg ${avg}s)`)
      }
      return result
    } catch (error) {
      processed++
      console.error(`[${processed}/${total}] ${filename} — ERROR: ${error}`)
      const errorPath = path.join(
        outputDir,
        `${filename.replace('.pdf', '')}.error`,
      )
      fs.writeFileSync(errorPath, String(error))
      return { filename, timeMs: 0, skipped: false }
    }
  }

  for await (const _ of asyncPool(concurrency, pdfFiles, processFile)) {
    // progress logged inside processFile
  }

  // Terminate all workers
  await Promise.all(workers.map((w) => w.terminate()))

  const totalTime = ((Date.now() - globalStart) / 1000).toFixed(1)
  const avgTime = times.length > 0
    ? (times.reduce((a, b) => a + b, 0) / times.length / 1000).toFixed(1)
    : '0'

  console.log(`\n=== Convert Summary ===`)
  console.log(`Total: ${total} | Processed: ${times.length} | Skipped: ${skipped}`)
  console.log(`Avg time/resume: ${avgTime}s | Total wall time: ${totalTime}s`)
}
