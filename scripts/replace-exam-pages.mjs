// Replaces the pages (`images`, or `answerImages` with --answers) of an existing exam with the
// pages of a PDF, e.g. after re-typesetting a scanned exam in export-exams/:
//
//   node --env-file=.env scripts/replace-exam-pages.mjs <file.pdf> <grade>/<section>/<subject>/<exam>
//   ACCESS_TOKEN=… node --env-file=.env scripts/replace-exam-pages.mjs <file.pdf> <…/exam> --write
//   node --env-file=.env scripts/replace-exam-pages.mjs <file.pdf> <…/exam> --write --firebase-login
//
// Pages are rendered to ≤2000px WebP with pdf.js and uploaded to the exam's Cloudinary folder like
// import-exam-pdfs.mjs does. The old files stay on Cloudinary (run cleanup-cloudinary.mjs later);
// their ExamImage list is printed before the update so it can be restored.

import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, sep } from 'node:path'

const [pdf, target] = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const WRITE = process.argv.includes('--write')
const FIELD = process.argv.includes('--answers') ? 'answerImages' : 'images'
if (!pdf || target?.split('/').length !== 4) {
  throw new Error('usage: replace-exam-pages.mjs <file.pdf> <grade>/<section>/<subject>/<exam> [--answers] [--write]')
}
const [gradeId, sectionId, subjectId, examId] = target.split('/')

const PROJECT = process.env.VITE_FIREBASE_PROJECT_ID
const CLOUD = process.env.VITE_CLOUDINARY_CLOUD_NAME
const PRESET = process.env.VITE_CLOUDINARY_UPLOAD_PRESET
const DB = `projects/${PROJECT}/databases/(default)/documents`
const API = `https://firestore.googleapis.com/v1/${DB}`
const EXAM_PATH = `grades/${gradeId}/sections/${sectionId}/subjects/${subjectId}/exams/${examId}`

// Same as src/lib/cloudinary.js, src/lib/paths.js and import-exam-pdfs.mjs
const ROOT_FOLDER = 'azhar-exams'
const THUMB_TRANSFORM = 'c_limit,w_480,f_auto,q_auto'
const FULL_TRANSFORM = 'f_auto,q_auto'
const MAX_SIDE = 2000
const FOLDER = `${ROOT_FOLDER}/exams/${gradeId}/${sectionId}/${subjectId}/${examId}${FIELD === 'answerImages' ? '/answers' : ''}`

function encode(value) {
  if (value === null || value === undefined) return { nullValue: null }
  if (value instanceof Date) return { timestampValue: value.toISOString() }
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encode) } }
  if (typeof value === 'string') return { stringValue: value }
  if (typeof value === 'number') return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value }
  return { mapValue: { fields: Object.fromEntries(Object.entries(value).map(([k, v]) => [k, encode(v)])) } }
}

async function renderPages(file) {
  const require = createRequire(import.meta.url)
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const { createCanvas } = require('@napi-rs/canvas')
  const root = dirname(require.resolve('pdfjs-dist/package.json')).split(sep).join('/')
  const doc = await getDocument({
    data: new Uint8Array(readFileSync(file)),
    cMapUrl: `${root}/cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${root}/standard_fonts/`,
    wasmUrl: `${root}/wasm/`,
    verbosity: 0,
  }).promise
  const pages = []
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n)
    const base = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale: MAX_SIDE / Math.max(base.width, base.height) })
    const canvas = createCanvas(Math.round(viewport.width), Math.round(viewport.height))
    const canvasContext = canvas.getContext('2d')
    canvasContext.fillStyle = 'white'
    canvasContext.fillRect(0, 0, canvas.width, canvas.height)
    await page.render({ canvasContext, viewport, canvas }).promise
    pages.push(canvas.toBuffer('image/webp', 85))
  }
  await doc.loadingTask.destroy()
  return pages
}

async function upload(buffer) {
  const id = crypto.randomUUID()
  const form = new FormData()
  form.append('file', new Blob([buffer], { type: 'image/webp' }), `${id}.webp`)
  form.append('upload_preset', PRESET)
  form.append('folder', FOLDER)
  form.append('public_id', id)
  const res = await fetch(`https://api.cloudinary.com/v1_1/${CLOUD}/image/upload`, { method: 'POST', body: form })
  const body = await res.json()
  if (!res.ok) throw new Error(`Cloudinary ${res.status}: ${body.error?.message ?? JSON.stringify(body)}`)
  const transformed = (t) => body.secure_url.replace('/image/upload/', `/image/upload/${t}/`)
  return {
    id,
    publicId: body.public_id,
    url: transformed(FULL_TRANSFORM),
    thumbUrl: transformed(THUMB_TRANSFORM),
    width: body.width,
    height: body.height,
    size: body.bytes,
    uploadedAt: new Date(),
  }
}

for (const [name, value] of Object.entries({ VITE_FIREBASE_PROJECT_ID: PROJECT, VITE_CLOUDINARY_CLOUD_NAME: CLOUD, VITE_CLOUDINARY_UPLOAD_PRESET: PRESET })) {
  if (!value) throw new Error(`Missing ${name} in .env`)
}
const res = await fetch(`${API}/${EXAM_PATH}`)
if (!res.ok) throw new Error(`GET ${EXAM_PATH}: ${res.status} ${await res.text()}`)
const exam = await res.json()
const old = exam.fields[FIELD]?.arrayValue?.values ?? []
const pages = await renderPages(pdf)
console.log(`${EXAM_PATH} (${exam.fields.name?.stringValue}): ${FIELD} ${old.length} pages → ${pages.length} pages from ${pdf}`)
if (!WRITE) {
  console.log('Dry run; pass --write (with ACCESS_TOKEN) to replace.')
  process.exit(0)
}
// --firebase-login: take the token from the Firebase CLI login (firebase-tools in node_modules)
async function firebaseCliToken() {
  const auth = createRequire(import.meta.url)('firebase-tools/lib/auth.js')
  const account = auth.getGlobalDefaultAccount()
  if (!account?.tokens?.refresh_token) throw new Error('not logged in to the Firebase CLI (npx firebase login)')
  return (await auth.getAccessToken(account.tokens.refresh_token, [])).access_token
}
const token = process.env.ACCESS_TOKEN || (process.argv.includes('--firebase-login') ? await firebaseCliToken() : null)
if (!token) throw new Error('ACCESS_TOKEN is not set (or pass --firebase-login)')

console.log(`old ${FIELD}:`, JSON.stringify(old))
const images = []
for (const page of pages) images.push(await upload(page))
const commit = await fetch(`${API.replace(/\/documents$/, '/documents:commit')}`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({
    writes: [{
      update: { name: `${DB}/${EXAM_PATH}`, fields: { [FIELD]: encode(images) } },
      updateMask: { fieldPaths: [FIELD] },
      // Fails if someone changed the exam since it was read above
      currentDocument: { updateTime: exam.updateTime },
      updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
    }],
  }),
})
if (!commit.ok) throw new Error(`commit ${EXAM_PATH}: ${commit.status} ${await commit.text()} (uploaded files: ${images.map((i) => i.publicId).join(', ')})`)
console.log(`replaced ${FIELD} of ${EXAM_PATH}: ${images.length} pages`)
