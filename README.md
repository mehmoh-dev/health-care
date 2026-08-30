# AI Patient Pre-Diagnosis Agent

A chat-based triage assistant that reduces clinic overcrowding by pre-screening
patients before they arrive. It collects symptoms conversationally, asks dynamic
follow-up questions, classifies each case as **mild / urgent / critical**,
redirects emergencies immediately, books an appointment, and sends an email
confirmation. The same engine powers the **website widget, WhatsApp, and
Facebook Messenger**.

> Triage guidance only — not a medical diagnosis. Emergencies are routed to local
> emergency services.

## Features

| Deliverable | Where it lives |
|---|---|
| Chatbot flow (dynamic follow-ups) | `src/lib/conversation.ts` + `src/lib/triage.ts` |
| AI triage (mild / urgent / critical) | `src/lib/triage.ts` (rule engine) + optional LLM (`src/lib/llm.ts`) |
| Emergency redirect | Red-flag detection in `triage.ts`, short-circuits to an emergency turn |
| Appointment booking | `src/lib/slots.ts` + `src/lib/store.ts` + `/api/chat` |
| Email confirmation | `src/lib/email.ts` (nodemailer, console fallback) |
| Website integration | `/` landing page with embedded `ChatWidget` |
| WhatsApp integration | `/api/webhook/whatsapp` (Meta Cloud API) |
| Facebook integration | `/api/webhook/facebook` (Messenger) |
| Clinic dashboard | `/admin` |

**It runs with zero API keys.** Triage is deterministic and rule-based; emails
and channel replies are logged to the console when credentials are absent. Add
env vars to enable the real integrations.

## Quick start

```bash
npm install
cp .env.example .env.local   # optional — app runs without it
npm run dev
```

Open http://localhost:3000 for the patient chat and
http://localhost:3000/admin for the clinic dashboard.

### Try it

- Routine: `I've had a fever and cough for 3 days` → answer the follow-ups → book a slot.
- Emergency: `severe chest pain radiating to my left arm` → instant emergency redirect.

## How triage works

1. **Red-flag scan** on every message (chest pain, stroke signs, severe bleeding,
   trouble breathing, anaphylaxis, self-harm, etc.). Any match → **critical** →
   emergency redirect, no appointment offered.
2. **Symptom categorisation** (fever, respiratory, headache, abdominal, injury,
   skin, mental health, general) drives the dynamic follow-up questions.
3. **Scoring** combines category baseline, reported severity (1–10), duration,
   temperature, warning-sign answers, and age. Thresholds map the score to
   `mild`, `urgent`, or `critical`.
4. **Booking**: urgent cases are offered the earliest same-day slots; mild cases
   get next-day business slots. Booking triggers an email confirmation.

### AI emergency detection (Gemini)

Set `GEMINI_API_KEY` and the app adds an AI layer that reads the free-text chat
and flags emergencies the keyword rules might miss — burns, poisoning, atypical
heart-attack wording, etc. It works on any message the patient types, not just
the quick-reply chips.

The AI **augments** the rules, it does not replace them:

- Emergency if the **rules OR the AI** flag one (higher sensitivity, fewer misses).
- The AI can only **raise** urgency (mild → urgent), never downgrade a rule-detected concern.
- All safety-critical red flags still fire instantly from the deterministic rules.
- No key? The app runs on the rule engine alone.

Get a free key at https://aistudio.google.com/apikey, then:

```
GEMINI_API_KEY=your-key
```

`LLM_PROVIDER` is optional (auto-detected). Verify it quickly:

```bash
node scripts/verify-gemini.mjs "burned my whole arm with boiling oil"
```

## Configuration

Copy `.env.example` to `.env.local`. Everything is optional:

- **Clinic details** — name, address, phone, emergency number (shown in chat + email).
- **AI (Gemini/OpenAI)** — `GEMINI_API_KEY` (or `OPENAI_API_KEY`) for AI emergency detection + warmer wording.
- **Email** — Gmail (`GMAIL_USER`, `GMAIL_APP_PASSWORD`) or generic SMTP. See below.
- **WhatsApp** — `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`.
- **Facebook** — `FB_VERIFY_TOKEN`, `FB_PAGE_ACCESS_TOKEN`.
- **Webhook security** — `META_APP_SECRET` to verify inbound webhook signatures.

## Email confirmation (Gmail)

The confirmation email is sent automatically the moment a booking is captured.
Transport priority is **Gmail → generic SMTP → console fallback**.

To send real email through a Gmail account:

1. Enable **2-Step Verification** on the Google account.
2. Create an **App Password**: https://myaccount.google.com/apppasswords
   (choose "Mail" / "Other"). Google shows a 16-character password.
3. In `.env.local`:
   ```
   GMAIL_USER=youraddress@gmail.com
   GMAIL_APP_PASSWORD=the16charapppassword
   MAIL_FROM="Saylani Care Clinic <youraddress@gmail.com>"
   ```
4. Restart the dev server. Bookings now email the patient; the server logs
   `[email] confirmation sent ... via gmail`.

> Use an App Password, not your normal Google password. Regular passwords are
> rejected by Gmail SMTP when 2FA is on.

Prefer another provider? Leave the Gmail vars blank and set `SMTP_HOST`,
`SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` instead (SendGrid, Mailgun, Outlook, etc.).

## Channel integration (WhatsApp + Facebook)

The webhooks reuse the exact same conversation engine as the website, so triage,
follow-ups, and booking behave identically across every channel.

### Step 0 — expose your local server

Meta needs a public HTTPS URL. During development, tunnel your local server:

```bash
npm run dev            # runs on http://localhost:3000
npx ngrok http 3000    # gives you https://<random>.ngrok-free.app
```

Use that HTTPS URL as `YOUR_HOST` below. In production, use your deployed domain
(Vercel, a VPS, etc.).

### WhatsApp (Meta Cloud API)

1. Create a Meta app at https://developers.facebook.com → **Add product →
   WhatsApp**. This gives you a test phone number, a temporary `access token`,
   and a `Phone number ID` under **WhatsApp → API Setup**.
2. Put these in `.env.local`:
   ```
   WHATSAPP_VERIFY_TOKEN=any-string-you-choose
   WHATSAPP_TOKEN=EAAG...        # the access token
   WHATSAPP_PHONE_NUMBER_ID=1234567890
   ```
3. **WhatsApp → Configuration → Webhook → Edit**:
   - Callback URL: `https://YOUR_HOST/api/webhook/whatsapp`
   - Verify token: the same `WHATSAPP_VERIFY_TOKEN`
   - Click **Verify and save** (this hits the GET handler).
4. Under **Webhook fields**, subscribe to **messages**.
5. Add your own number as a recipient (test mode) and message the test number.
   The bot replies with the triage flow.

### Facebook Messenger

1. In the same Meta app, **Add product → Messenger**.
2. Under **Messenger → Settings**, link your Facebook **Page** and generate a
   **Page Access Token**. Put it in `.env.local`:
   ```
   FB_VERIFY_TOKEN=any-string-you-choose
   FB_PAGE_ACCESS_TOKEN=EAAG...
   ```
3. **Messenger → Settings → Webhooks → Add Callback URL**:
   - Callback URL: `https://YOUR_HOST/api/webhook/facebook`
   - Verify token: the same `FB_VERIFY_TOKEN`
4. Subscribe the Page to the **messages** and **messaging_postbacks** fields.
5. Message your Page from Messenger to start the flow.

### Securing the webhooks (recommended)

Set `META_APP_SECRET` (Meta app → **Settings → Basic → App Secret**). When
present, both webhooks verify the `X-Hub-Signature-256` header and reject any
request that isn't signed by Meta. Leave it blank for local testing.

### No tokens? Still works.

Without channel tokens, both webhooks still run the full engine and **log the
outbound reply to the server console**, so you can test the webhook logic (e.g.
with the Meta "Test" button or curl) before wiring up live credentials.

## API reference

- `POST /api/chat` — body `{ sessionId, message?, init?, reset? }` → `AgentTurn`.
- `GET  /api/config` — public clinic info (name, address, phone, emergency number).
- `GET  /api/appointments` — list booked appointments (used by the dashboard).
- `GET/POST /api/webhook/whatsapp` — Meta verification + inbound messages.
- `GET/POST /api/webhook/facebook` — Messenger verification + inbound messages.

## Project structure

```
src/
  app/
    page.tsx              Landing page + embedded chat
    admin/page.tsx        Clinic appointments dashboard
    api/
      chat/route.ts       Web chat endpoint
      appointments/route.ts
      webhook/whatsapp/route.ts
      webhook/facebook/route.ts
  components/
    ChatWidget.tsx        Chat UI (quick replies, triage badge, emergency banner)
  lib/
    types.ts              Shared domain types
    triage.ts             Red flags, categories, scoring
    conversation.ts       Conversation state machine
    sessions.ts           In-memory session store
    slots.ts              Appointment slot generator
    store.ts              File-based appointment persistence
    email.ts              Nodemailer confirmation (console fallback)
    messaging.ts          WhatsApp / Facebook outbound senders
    llm.ts                Optional LLM wording layer
    config.ts             Clinic config from env
data/
  appointments.json       Created at runtime
```

## Production notes

- Swap the in-memory `sessions.ts` for Redis and the file-based `store.ts` for a
  real database if you run multiple instances.
- Replace `slots.ts` with a real calendar integration (Google Calendar, Cronofy).
- Keep the rule engine as the source of truth for safety-critical decisions even
  if you expand the LLM layer.
