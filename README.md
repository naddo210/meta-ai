# PixelForge — All-in-One Image Optimization & Developer Toolkit

**Tagline:** *Your Images. Smaller. Smarter. Better.*

PixelForge is a free, publicly accessible, privacy-first image optimization platform built for web developers, designers, SEO specialists, agencies, photographers, and everyday creators.

- **Zero accounts:** No login, no signup, no API keys required to use tools, no subscriptions, and no paywalls.
- **No permanent storage:** No database (`MongoDB` omitted intentionally). Server uploads use isolated UUID temporary files deleted immediately after processing plus a periodic expiry sweep.
- **Hybrid processing:** Runs locally in the browser (`Canvas`, `OffscreenCanvas`, Web Workers, `svgo/browser`, `exifr`) whenever feasible, and routes specialized operations (`AVIF`, `TIFF`, lossless PNG optimization, ExifTool verified metadata read/edit/clean, favicon `.ico` packaging) to the Node/Express + Sharp + ExifTool backend.

---

## Features & Routes

| Tool | Route | Engine |
| :--- | :--- | :--- |
| Home & Quick Workspace | `/` | Local + Router |
| Image Compressor (10–15 KB target, Quality, Smart, Lossless) | `/image-compressor` | Hybrid (Worker + Sharp) |
| Image Format Converter (JPG, PNG, WebP, AVIF, TIFF) | `/image-converter` | Hybrid (Worker + Sharp) |
| Metadata Editor (EXIF, IPTC, XMP read, edit & verify) | `/image-metadata-editor` | Server (`ExifTool`) |
| Metadata Cleaner (Lossless strip without altering pixels) | `/image-metadata-cleaner` | Server (`ExifTool`) |
| Image Resizer (Custom px, %, multi-presets, crop/fit modes) | `/image-resizer` | Hybrid (Worker + Sharp) |
| Image SEO Optimizer (Descriptive slugs, alt text, weight audit) | `/image-seo-optimizer` | Local + SEO API |
| Bulk Image Processor (Queue, folder upload, concurrency, ZIP) | `/bulk-image-processor` | Hybrid + JSZip |
| Image Analyzer (Signature, dimensions, alpha, complexity) | `/image-analyzer` | Local (`Browser` + `exifr`) |
| Responsive Image Generator (`<picture>`, `srcset`, `sizes`) | `/responsive-image-generator` | Hybrid (Worker + Sharp) |
| SVG Optimizer (SVGO minification, `viewBox` preservation) | `/svg-optimizer` | Local (`svgo/browser`) |
| Favicon Generator (`.ico`, 16–512 PNGs, `site.webmanifest`) | `/favicon-generator` | Server (`Sharp` + `JSZip`) |
| Base64 Converter (Two-way Image ↔ Base64 with validation) | `/base64-converter` | Local (`Browser`) |
| Color Palette Extractor (HEX, RGB, HSL, CSS variables, JSON) | `/color-palette-extractor` | Local (`Browser`) |
| Privacy Policy & About | `/privacy-policy`, `/about` | Static |

---

## Tech Stack

- **Frontend (`/client`):** React 19, Vite, TypeScript, Tailwind CSS v4, Radix UI primitives, Lucide React, Zustand, React Router, JSZip, `exifr`, `svgo/browser`.
- **Backend (`/server`):** Node.js, Express 5, TypeScript, Sharp, `exiftool-vendored`, Multer (memory storage + strict size/count limits), SVGO, JSZip, Zod, Helmet, `express-rate-limit`.

---

## Local Development

### Prerequisites
- Node.js `>= 20` (tested on Node `24.22.1`)
- npm `>= 10`

### 1. Install dependencies
```bash
npm install
npm --prefix server install
npm --prefix client install
```

### 2. Configure environment variables (optional)
Copy `.env.example` to `.env` at the project root (defaults work out-of-the-box for local development):
```bash
cp .env.example .env
```

### 3. Run backend & frontend concurrently
In two terminals:
```bash
# Terminal 1 — Express API on http://localhost:4000
npm run dev:server

# Terminal 2 — Vite React App on http://localhost:5173 (proxies /api -> localhost:4000)
npm run dev:client
```

---

## Testing & Production Builds

```bash
# Run backend integration tests (Sharp, ExifTool, SVGO, JSZip, security checks)
npm run test:server

# Run frontend unit tests
npm run test:client

# Typecheck & compile production builds for both server and client
npm run build
```

Start the compiled backend in production:
```bash
npm --prefix server run start
```

---

## Production Deployment

### One-Click Render Blueprint (`render.yaml`)
A root [`render.yaml`](./render.yaml) Blueprint is included to provision both the Node API (`pixelforge-api`) and Static Frontend (`pixelforge-web`) automatically:
1. In Render, choose **New Blueprint Instance** and connect this repository.
2. Leave **Blueprint Path** at the default `render.yaml`.
3. Render builds `server` (`pixelforge-api`), builds `client` (`pixelforge-web`), and wires `VITE_API_BASE_URL` automatically.

### Keep-Alive Cron Job (Prevent Render Free Spin-Down)
Render free web services sleep after 15 minutes with no external HTTP traffic.
- A free GitHub Actions cron workflow at [`.github/workflows/render-keepalive.yml`](./.github/workflows/render-keepalive.yml) pings `https://pixelforge-api-derx.onrender.com/api/health` every 10 minutes (`*/10 * * * *`) and can also be triggered manually via **Actions -> Render Backend Keep-Alive -> Run workflow**.
- You can override the target URL anytime by setting a repository variable named `RENDER_HEALTH_URL`.
- Note: GitHub Actions scheduled crons can occasionally be delayed by a few minutes under high queue load; if you need guaranteed sub-minute precision, pair it with an uptime pinger (e.g. UptimeRobot / cron-job.org) or upgrade `pixelforge-api` / uncomment the paid Render `cron` block in `render.yaml`.

### Frontend (Vercel)
1. Import repository in Vercel with Root Directory set to `client`.
2. Build Command: `npm run build` · Output Directory: `dist`.
3. `client/vercel.json` is preconfigured for client-side SPA routing rewrites.
4. Set environment variable `VITE_API_BASE_URL` to your deployed backend origin (default production fallback: `https://pixelforge-api-derx.onrender.com`).

### Backend (Render or Node Host)
1. Set Root Directory to `server`.
2. Build Command: `npm install --include=dev && npm run build`.
3. Start Command: `npm run start`.
4. Live hosted API URL: `https://pixelforge-api-derx.onrender.com`
5. Configure environment variables:
   - `NODE_ENV=production`
   - `PORT=4000` (or host-assigned port)
   - `CLIENT_ORIGIN=https://*.onrender.com,https://*.vercel.app`
   - `MAX_FILE_SIZE_MB=25`
   - `MAX_BULK_FILES=30`
   - `MAX_CONCURRENT_JOBS=3`
   - `PROCESSING_TIMEOUT_MS=30000`
   - `TMP_TTL_MS=300000`

---

## Backend API Reference

All endpoints are open/public (protected by magic-byte file validation, upload limits, concurrency pool, timeouts, and IP rate limiting).

- `GET /api/health` — Service health, configured limits, and worker pool status.
- `POST /api/compress` (`multipart/form-data`: `file`, `mode`, `targetBytes`, `quality`, `preset`, `outputFormat`, `allowResize`, `preserveTransparency`, `backgroundColor`, `stripMetadata`) — Returns compressed image bytes + base64 JSON summary in `X-PixelForge-Result`.
- `POST /api/convert` (`multipart/form-data`: `file`, `targetFormat`, `quality`, `backgroundColor`, `flattenTransparency`, `stripMetadata`) — Returns verified converted image bytes + `X-PixelForge-Result`.
- `POST /api/resize` (`multipart/form-data`: `file`, `width`, `height`, `percentage`, `fit`, `position`, `backgroundColor`, `withoutEnlargement`, `outputFormat`, `quality`) — Returns resized image bytes + `X-PixelForge-Result`.
- `POST /api/metadata/read` (`multipart/form-data`: `file`) — Returns structured EXIF, IPTC, XMP, summary flags, and sanitized tag map.
- `POST /api/metadata/edit` (`multipart/form-data`: `file`, `metadata` JSON) — Writes metadata via ExifTool, re-reads output to verify each field, and returns JSON (or binary when `?output=binary`).
- `POST /api/metadata/clean` (`multipart/form-data`: `file`, granular strip flags) — Strips metadata losslessly without touching pixels and returns before/after verification diff.
- `POST /api/seo/rename` (`application/json`: `{ items, aiAltRequest? }`) — Generates descriptive SEO filename slugs and weight/dimension recommendations.
- `POST /api/bulk/process` (`multipart/form-data`: `files[]`, `options` JSON) — Processes up to 30 images in a bounded queue and returns a `.zip` archive containing outputs + `pixelforge-report.json`.
- `POST /api/svg/optimize` (`multipart/form-data` or `application/json`: `file` or `svg` string + SVGO flags) — Sanitizes and minifies SVG markup while preserving `viewBox`.
- `POST /api/favicon/generate` (`multipart/form-data`: `file`, `appName`, `themeColor`) — Generates `favicon.ico`, PNG icons (16–512), `site.webmanifest`, HTML snippet, and ZIP archive.
