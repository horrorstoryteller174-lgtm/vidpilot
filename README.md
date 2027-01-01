# VidPilot — YouTube on autopilot

VidPilot is a self-hosted YouTube automation workspace. A connected channel gets a video
pipeline that plans an idea, writes the storyboard and SEO package, renders AI scenes,
assembles the MP4, uploads it to YouTube on a weekly schedule, and turns YouTube Analytics
into concrete improvements.

VidPilot uses real YouTube channels only. Enter your Google OAuth keys and Pixazo key
inside the app on **Channels → Setup**. There is no demo channel and no sample analytics.

## What works

- **Channels** — connect a YouTube channel with Google OAuth, connect more channels,
  switch the active channel, reconnect tokens, remove a channel and revoke its Google
  grant. Each channel has separate automation, jobs and analytics.
- **Pipeline** — "Upload & auto-edit" for your own screen recordings, manual "Create video
  now" with an optional topic, due-job scheduling,
  publishing days, uploads per day (1–6) and upload times in a chosen timezone,
  long-form (16:9) or Shorts (9:16), privacy, category, audience settings and subscriber
  notifications.
- **Autopilot worker** — runs inside the Node server. It creates jobs when a scheduled
  slot arrives and processes queued jobs without a browser open. Turn autopilot on once
  and close the site: uploads continue on schedule.
- **Screen recording upload** — upload your own recording (MP4, MOV, M4V, WebM, MKV or
  AVI, no size limit; the file streams straight to disk). VidPilot runs an auto-montage
  with FFmpeg: it finds the lively parts by audio loudness, cuts quiet gaps, trims long
  videos to 6 minutes (58 seconds for Shorts), normalizes audio and re-encodes a clean
  MP4. It then writes the title, description, chapters and tags, extracts a thumbnail,
  shows a preview on the job page and uploads to YouTube. Real footage is not flagged as
  synthetic media. YouTube uploads also stream from disk, so large files do not fill
  memory.
- **AI video** — Pixazo Magi 2 renders each storyboard scene with sound. FFmpeg joins the
  scenes, extracts a thumbnail and reports the final duration.
- **SEO package** — title, description, chapters, tags, hashtags, alternate titles, a
  focus keyword, a 0–100 score and a checklist. Metadata can be edited before or after
  upload; for a published real video it is pushed to YouTube with `videos.update`.
- **YouTube upload** — resumable `videos.insert`, title/description/tags/category,
  privacy, made-for-kids, notify-subscribers, synthetic-media disclosure, and a custom
  thumbnail from the opening frame.
- **Analytics** — 28-day totals versus the previous 28 days, daily trend chart for views,
  watch time and subscribers, top videos, retention, traffic sources and net subscriber
  growth. Every number comes from YouTube Analytics API.
- **Channel monitor** — the Analytics page shows live channel status (subscribers,
  total views, videos, connection) and the latest uploads with views and likes straight
  from YouTube, so you do not need to open YouTube Studio. Cached for 5 minutes;
  **Refresh live status** forces a new check.
- **Trends** — the Trends page searches YouTube for the channel's own niche and shows
  the newest videos (last 7 days), the most viewed videos (last 30 days) and the best
  engagement (likes + comments per view). Results are cached for one hour to protect the
  YouTube Data API quota, and your own channel's videos are left out.
- **Coach** — turns analytics into a few concrete actions. You can apply a format, focus
  keyword or cadence to the automation, make a suggested video, or dismiss the suggestion.
  Applied actions are kept in an experiment log.
- **In-app keys** — paste the Google OAuth Client ID, Client Secret and Pixazo key on
  Channels → Setup. Secrets are encrypted in the local database and never shown again.
  Server environment variables still work as a fallback.

## Quick start

Requirements: Node.js 22.5+ (Node 24 recommended, for the built-in `node:sqlite`) and
FFmpeg available on `PATH` for video assembly, auto-montage and thumbnails. Without
FFmpeg, screen-recording uploads cannot be edited, and AI scene joins and thumbnail
extraction are skipped.

```bash
npm install
npm run dev
```

Open `http://localhost:3000`. On first launch the database is created in `data/`. Open
**Channels → Setup**, paste your Google and Pixazo keys, then click **Connect YouTube
channel** and sign in with Google. No password is given to VidPilot.

For a production-style run:

```bash
npm run build
npm start
```

`npm run dev` and `npm start` both run `server.ts`, which serves Next.js and starts the
autopilot worker in the same process. Keep one long-running instance. Multiple instances
would race on the same SQLite database.

## Free deploy on Render

Render's free web service does not need a card, but its disk is ephemeral (data is lost
on every redeploy, restart or sleep) and it sleeps after 15 idle minutes. VidPilot covers
both with a GitHub backup of the database and an external keep-alive ping.

1. **Push the code to GitHub** (public or private repo).
2. **Create a private backup repo** (for example `your-name/vidpilot-backup`) with an
   initial README so the `main` branch exists.
3. **Create a GitHub token** for the backup repo: GitHub → Settings → Developer settings
   → Fine-grained tokens → only that repo → Contents: Read and write.
4. **Create the Render service:** Render → New → Blueprint → pick your code repo. Render
   reads `render.yaml`. Or use New → Web Service → Runtime Docker → Dockerfile
   `Dockerfile`, plan Free. The Docker image includes FFmpeg.
5. **Set Render environment variables:**
   - `APP_URL` — your Render URL, for example `https://vidpilot.onrender.com`
     (add `https://vidpilot.onrender.com/api/youtube/callback` to Google Cloud).
   - `BACKUP_GITHUB_TOKEN` — the token from step 3.
   - `BACKUP_GITHUB_REPO` — `your-name/vidpilot-backup`.
   - `APP_ENCRYPTION_KEY` and `CRON_SECRET` — Blueprint generates both. If you create
     the service by hand, set two long random strings.
6. **Keep it awake:** create a free monitor on cron-job.org or UptimeRobot. Call
   `https://vidpilot.onrender.com/api/cron?secret=<CRON_SECRET>` every 10 minutes. Each
   call wakes the service, runs one worker tick and keeps it from sleeping. Without a
   secret the URL is `https://vidpilot.onrender.com/api/health`.

The database is saved to the backup repo about every 2 minutes, when it changed, and on
shutdown. On boot, if `data/vidpilot.db` is missing, VidPilot restores the latest backup.
The backup repo also holds the local encryption key when `APP_ENCRYPTION_KEY` is not set,
so keep the backup repo private. Uploaded recordings and rendered media are not backed
up: after a restart, retry the job and upload the recording again.

Render may restart a free service at any time, so a job that was mid-render can fail.
Free instances also have 0.1 CPU and 512 MB RAM, so FFmpeg montage is slow. For 24/7
use, a small always-on server (for example Oracle Cloud Always Free) with `npm start` is
more reliable.

## Connect real services

Open **Channels → Setup** in the app. Paste keys into the forms there; they are saved
encrypted in the database. You can also set the environment variables in `.env.local` (or
your host's secrets) and restart. Keys saved in the app win over environment variables.

### 1. Google OAuth and YouTube

1. Create a project in [Google Cloud Console](https://console.cloud.google.com/).
2. Enable **YouTube Data API v3** and **YouTube Analytics API**.
3. Configure the OAuth consent screen as **External**. While the app is in testing, add
   your Google account as a test user.
4. Create an OAuth client ID of type **Web application**.
5. Add the authorized redirect URI: `<APP_URL>/api/youtube/callback` (for local use:
   `http://localhost:3000/api/youtube/callback`).
6. Paste the **Client ID** and **Client Secret** into Channels → Setup and save. Then
   click **Connect YouTube channel** and choose the channel in Google's account chooser.
   (You can also set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in the environment.)

Requested scopes:

- `youtube.upload` — upload videos and set thumbnails
- `youtube.readonly` — read channel details
- `youtube.force-ssl` — update video metadata
- `yt-analytics.readonly` — read channel and per-video analytics

Google notes:

- New Google Cloud projects may be restricted to private uploads through the API until the
  project passes a YouTube API audit. Request the audit before expecting public uploads.
- A Google account can have more than one channel (for example a brand channel). Pick the
  intended channel in the account chooser. `Reconnect` checks that Google returns the same
  channel you chose; otherwise it stops with a clear message.
- If Google does not return a refresh token, remove VidPilot from your Google Account
  permissions and connect again.

### 2. AI video with Pixazo

1. Create a [Pixazo.ai](https://www.pixazo.ai) account and add credits.
2. Copy the subscription key.
3. Paste it into Channels → Setup and save. (You can also set `PIXAZO_API_KEY` in the
   environment.)

VidPilot calls the gateway endpoint `POST https://gateway.pixazo.ai/magi-2/v1/text-to-video`
with `Ocp-Apim-Subscription-Key`, polls
`GET https://gateway.pixazo.ai/v2/requests/status/{request_id}`, and downloads
`output.media_url[0]` when the status is `COMPLETED`.

A long-form job submits 4 scenes (8 seconds each); a Short submits 3 scenes (6 seconds
each). Scenes are submitted in parallel and each is a separate paid request. A failed job
keeps its storyboard and can be retried. Check current model pricing before enabling
autopilot. `PIXAZO_VIDEO_PATH` can point to another text-to-video model path on the same
gateway.

### 3. Worker and security

- Run through `npm run dev` or `npm start` so the worker starts with the server.
- Set `APP_URL` to the app's public URL. It is used for OAuth returns and share links.
- Behind a preview URL or reverse proxy that rewrites the host, add the public hostname to
  `NEXT_ALLOWED_DEV_ORIGINS` (comma-separated). The server trusts these hosts so Server
  Actions, redirects and the OAuth callback use the public address.
- Set `APP_ENCRYPTION_KEY` to a long random secret. Tokens are encrypted with AES-256-GCM.
  If it is missing, a key is generated once at `data/.encryption-key` (mode 600).
- Optional: set `CRON_SECRET` and call `POST /api/cron` with
  `Authorization: Bearer <secret>` from an external scheduler if your host sleeps. A
  long-running server does not need this.

## Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `APP_URL` | Recommended | Public base URL used for OAuth callback and links |
| `GOOGLE_CLIENT_ID` | Optional | Google OAuth web client ID (or save it in Channels → Setup) |
| `GOOGLE_CLIENT_SECRET` | Optional | Google OAuth web client secret (or save it in Channels → Setup) |
| `GOOGLE_REDIRECT_URI` | Optional | Overrides `<APP_URL>/api/youtube/callback` |
| `PIXAZO_API_KEY` | Optional | Pixazo subscription key (or save it in Channels → Setup) |
| `PIXAZO_GATEWAY_URL` | Optional | Defaults to `https://gateway.pixazo.ai` |
| `PIXAZO_VIDEO_PATH` | Optional | Defaults to `magi-2/v1/text-to-video` |
| `APP_ENCRYPTION_KEY` | Recommended | Encrypts YouTube tokens at rest |
| `CRON_SECRET` | Optional | Protects `/api/cron`. Pass it as `Authorization: Bearer <secret>` or `?secret=<secret>` |
| `BACKUP_GITHUB_TOKEN` | Optional | GitHub token with Contents read/write on the backup repo |
| `BACKUP_GITHUB_REPO` | Optional | Backup repo, `owner/repo` (private). Enables database backup and restore |
| `BACKUP_GITHUB_BRANCH` | Optional | Backup branch (default `main`) |
| `BACKUP_GITHUB_PATH` | Optional | Database path in the backup repo (default `vidpilot.db`) |
| `BACKUP_INTERVAL_MS` | Optional | Backup interval in ms (default `120000`, minimum `30000`) |
| `FFMPEG_PATH` | Optional | FFmpeg binary if not on `PATH` |
| `FFPROBE_PATH` | Optional | ffprobe binary if not next to FFmpeg |
| `VIDPILOT_DATA_DIR` | Optional | SQLite, tokens and renders directory (default `data/`) |
| `WORKER_INTERVAL_MS` | Optional | Queue poll interval (default `4000`) |
| `WORKER_CONCURRENCY` | Optional | Max concurrent jobs (default `2`, capped at `4`) |
| `PIXAZO_POLL_MS` | Optional | Pixazo status poll interval (default `10000`) |
| `NEXT_ALLOWED_DEV_ORIGINS` | Optional previews | Trusted public hostnames for proxies and dev assets (comma-separated) |

## How a job runs

1. **Plan** — `enqueueJob` builds a storyboard, hook, title, description, chapters, tags,
   hashtags, alternate titles and an SEO score. The job starts as `queued`.
2. **Claim** — the worker atomically moves the oldest due `queued` job to `generating`.
3. **Render** — submit each scene to Pixazo, poll until `COMPLETED`, download the clips.
4. **Assemble** — FFmpeg joins clips, extracts a 1280×720 thumbnail, and probes duration.
   If the stream copy does not line up, it falls back to a consistent H.264 re-encode.
5. **Upload** — YouTube resumable upload with metadata and
   `status.containsSyntheticMedia: true`; then `thumbnails.set`.
6. **Learn** — analytics and coach refresh after a real publish and every 15 minutes while
   the worker runs.

Every stage writes a timestamped event that appears in the job's activity log. A job that
was mid-render when the server stopped for more than two minutes is marked failed on the
next start so it can be retried safely.

## Scheduling

Pick publishing days (Monday–Sunday), uploads per day (1–6) and one upload time per daily
upload in Pipeline, plus a timezone. For example: Mon/Wed/Fri at 09:00, 15:00 and 21:00.
The next run is the earliest upcoming time across all selected days and times in that
timezone, including daylight-saving changes. When the slot arrives, the worker creates the
next job and advances to the next slot. If a channel still has an active job at that
moment, the slot waits. If a real channel has a token error, the due slot waits until the
channel is reconnected. If a scheduled job cannot be created, the next slot is computed
and the error is logged.

The worker runs in the Node server, not in the browser. Leave `npm start` running on a
server and the schedule keeps working with every phone and computer switched off. If the
host freezes the process, call `POST /api/cron` from an external scheduler to run the same
tick.

## Data and privacy

- SQLite database: `data/vidpilot.db` (WAL mode, foreign keys on).
- Rendered files: `data/media/<jobId>/video.mp4`, `thumbnail.jpg`, `scene-N.mp4`.
- OAuth access and refresh tokens are stored encrypted in the `channels` table.
- Google and Pixazo keys saved in the app are stored encrypted in `app_meta`.
- VidPilot never receives your Google password. Google OAuth grants limited scopes only.
- Removing a real channel calls Google's revoke endpoint, deletes the channel row, and
  cascades its automation, jobs, events, coach actions and analytics cache. Uploaded
  YouTube videos are not deleted.
- Deleting a job removes its dashboard record and local media. It does not delete a video
  that is already live on YouTube.
- To reset a local workspace completely, stop the app and delete the `data/` directory.
  This removes saved keys, connected channel tokens and all jobs.

## API routes

| Route | Method | Purpose |
| --- | --- | --- |
| `/api/youtube/start?mode=new` | GET | Start Google OAuth for a new channel |
| `/api/youtube/start?mode=reconnect&channelId=...` | GET | Reconnect an existing channel |
| `/api/youtube/callback` | GET | Exchange the code, store the channel, sync analytics |
| `/api/media/[jobId]/[file]` | GET | Stream `video.mp4` or `thumbnail.jpg` with range support |
| `/api/cron` | GET/POST | Run one worker tick (requires `CRON_SECRET` if set; header or `?secret=`) |
| `/api/health` | GET | Simple health check, returns `{ ok: true }` |

## Checks and troubleshooting

```bash
npm run typecheck
npm run lint
npm run build
```

- **"YouTube setup guide" instead of Connect** — Google keys are missing; save them
  in Channels → Setup (or set the environment variables).
- **`redirect_uri_mismatch`** — the URI shown in Channels → Setup must be added exactly
  in Google Cloud. Set `APP_URL` when using a preview hostname or custom domain.
- **Uploaded videos stay private** — check the Google Cloud project audit status. New
  projects may be limited to private API uploads until audited.
- **FFmpeg missing** — scene joins and thumbnails are skipped; install FFmpeg or set `FFMPEG_PATH`.
- **Worker not detected** — start with `npm run dev` or `npm start`; `next dev` alone
  does not start the worker.
- **A job shows "Needs attention"** — open the job to read the exact error and use
  **Retry render**. Auth, quota, Pixazo balance and render failures all land there.
- **Analytics are stale** — use **Refresh from YouTube** on Analytics. Cached data is
  shown if a refresh fails; new channels can take one to three days to report data.

## Not included

- Automatic uploads on hosts that freeze or stop Node processes after a response
  (use a long-running server, container or VM, or an external scheduler plus `/api/cron`).
  Render free works with the keep-alive ping and GitHub backup described above.
- Payments, multi-user accounts or role-based access. This is a single-workspace app.
- Video editing timeline, voice cloning, automatic comments/replies, or paid promotion.
- Translation/localization of titles and descriptions. Videos default to English.
