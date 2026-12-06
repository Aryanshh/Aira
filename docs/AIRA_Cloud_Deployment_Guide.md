# AIRA 100% Free Cloud Architecture & Deployment Guide

This setup puts **all heavy services (Frontend, Backend API, Database, AI Speech/LLM, and Voice Synthesis)** in **free cloud tiers**, so the **Raspberry Pi 3B+** only connects to Wi-Fi and acts as a lightweight physical hardware terminal (Boya mic + Mivi Play speaker + 3.5" display).

---

## 1. Free Cloud Architecture Overview

| Layer | Free Cloud Provider | What Runs There | Cost |
| :--- | :--- | :--- | :--- |
| **Web Frontend** (`apps/web`) | **Vercel** (Hobby Plan) | Caregiver dashboard (`/status`, `/medicines`, `/sos`, `/team`) & Elder view (`/elder`). Proxies `/api/v1/*` to Render via `API_BASE_URL`. | **$0 / mo** |
| **Backend API** (`apps/api`) | **Render** (Free Web Service) | FastAPI REST API, authentication, medicine schedules, SOS escalation, and live sync. Configured via `render.yaml`. | **$0 / mo** |
| **Persistent Database** | **Neon.tech** (Free Postgres, 0.5 GB) *or* **SQLite fallback** | Stores elder profiles, medicines, dose history, and contacts permanently across Render restarts/sleeps. | **$0 / mo** |
| **Speech Recognition + AI Brain** | **Google AI Studio** (`GEMINI_API_KEY` Free Tier) | Audio-to-text transcription + Hindi/English conversational companion (`gemini-2.5-flash`). | **$0 / mo** |
| **Neural Voice TTS** | **Microsoft Edge TTS** (`hi-IN-SwaraNeural`) | High-fidelity female Hindi/Hinglish speech generation over internet. | **$0 / mo** |
| **Raspberry Pi 3B+** (`device/`) | Local Hardware Edge | Captures Boya mic audio, plays Mivi Play speaker, shows 3.5" touch screen, and stays synced over Wi-Fi. | Hardware only |

> **Keeping Render Awake 24/7 (Zero Sleep):** Render's free web service sleeps after 15 minutes of zero inbound traffic. While your Raspberry Pi is powered on, `MedicineAlarmDaemon` keeps it warm automatically. To keep it awake **even when the Pi is powered off**, the repo includes `.github/workflows/keepalive.yml` (pings `/health` every 10 min), and for strict 5-minute precision you can add a free monitor on **UptimeRobot** or **cron-job.org** targeting `https://aira-api-xszs.onrender.com/health` (or upgrade Render to Starter \$7/mo to disable spin-down completely).

---

## 2. Step-by-Step Free Cloud Deployment

### Step 1: Persistent Free Database on Neon (Recommended — 2 Minutes)
Without external Postgres, Render's free local disk (`sqlite`) resets whenever Render restarts or redeploys.
1. Sign up free at **neon.tech** (GitHub login, no credit card required) and create a project named `aira`.
2. Copy the **Connection String** (looks like `postgresql://user:pass@ep-xxx.aws.neon.tech/neondb?sslmode=require`).
   - AIRA's `apps/api/app/core/db.py` automatically converts `postgresql://...` + `sslmode=require` into `postgresql+asyncpg://...` with SSL enabled!

### Step 2: Deploy Backend API on Render (`aira-api`)
1. Go to **dashboard.render.com** -> **New +** -> **Blueprint** (or **Web Service** connected to `Aryanshh/Aira`).
2. `render.yaml` auto-configures:
   - **Root Directory:** `apps/api`
   - **Build Command:** `pip install -r requirements.txt`
   - **Start Command:** `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
3. In Render **Environment**, set:
   - `DATABASE_URL` = your Neon Postgres connection string *(or leave default SQLite for ephemeral testing)*
   - `WEB_ORIGIN` = `*` *(already configured with regex CORS support in `apps/api/app/main.py`)*
4. Deploy and copy your live Render URL, e.g. `https://aira-api-xszs.onrender.com`.
5. Verify in browser: `https://aira-api-xszs.onrender.com/health` returns `{"status":"ok",...}`.

### Step 3: Deploy Web App on Vercel & Link to Render
So that **the Webapp and the Raspberry Pi share the exact same live database**, link Vercel to Render:
1. Go to **vercel.com** -> Import `Aryanshh/Aira` (`vercel.json` is pre-configured).
2. Under **Settings -> Environment Variables**, add:
   - `API_BASE_URL` = `https://aira-api-xszs.onrender.com` *(no trailing slash)*
3. Click **DeployMENTS -> Redeploy** (important: Next.js `rewrites()` evaluates `API_BASE_URL` at build time!).
4. Now every change in your browser (`https://<your-app>.vercel.app`) goes straight to Render/Neon and appears immediately on the Raspberry Pi!

### Step 4: Connect Raspberry Pi as a Thin Cloud Terminal
On the Raspberry Pi:
```bash
cd ~/Aira
git pull origin main
bash device/setup_autostart_pi.sh
```
When prompted:
- **Backend API URL:** `https://aira-api-xszs.onrender.com` (your Render URL)
- **Gemini API Key:** paste your free Google AI Studio key from `aistudio.google.com`
- **Access Code / PIN:** `AIRA-7K3Q` / `1234`

Reboot (`sudo reboot`), and on every boot the Pi automatically:
1. Connects to Wi-Fi and wakes your Render cloud API.
2. Connects **Mivi Play** Bluetooth speaker and boosts **Boya** USB mic sensitivity (`2.5x` gain + 85Hz hum filter + AGC).
3. Starts `aira_chat.py` (voice companion + medicine alarms) and `aira_screen.py` (3.5" touch screen).
