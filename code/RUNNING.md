# SafeRoute: run, configure and demo

Everything below is run from the project root (the folder that contains `code/`).

## 1. Quick start (two terminals)

**Terminal 1: backend + database**
```
cd "code/backend"
source ../../venv/bin/activate        # skip if (venv) already shows
pip install -r requirements.txt
python app.py                          # http://127.0.0.1:5000  (creates + seeds saferoute.db)
```
**Terminal 2: frontend**
```
cd "code/frontend"
npm install
npm run dev                            # open http://localhost:5173
```

## 2. One-server mode (needed for the phone / SMS demo)
```
cd code/frontend && npm install && npm run build
cd ../backend && python app.py         # open http://localhost:5000
```
Flask now serves the React app and the API on the same address.

## 3. Real SMS with Twilio
1. Create a Twilio account (twilio.com) and open the Console. Copy the **Account SID** and **Auth Token**, and get a **phone number** (trial accounts include one).
2. Trial accounts can only text numbers you have verified: Console, Phone Numbers, Verified Caller IDs, add the contact's number.
3. Sending to India needs Indian numbers enabled under Messaging, Settings, Geo permissions. Indian carriers also have extra rules (DLT registration), so a trial SMS may be blocked. If nothing arrives, open Monitor, Logs, Messaging in the Twilio Console for the exact error code.
4. Copy `code/backend/.env.example` to `code/backend/.env` and fill in:
   ```
   TWILIO_ACCOUNT_SID=AC...
   TWILIO_AUTH_TOKEN=...
   TWILIO_FROM=+1...            # your Twilio number
   PUBLIC_URL=https://...       # see section 4
   ```
   `.env` is already git-ignored. Never commit it.
5. Restart the backend. On the SOS screen it now says **SMS mode: real (Twilio)**. Press **Send test SMS** to check before using the real button.
Without these keys the app runs in **simulated** mode: the message is printed in the backend terminal.

## 4. Let the contact's phone open the link
`localhost` only exists on your own computer, so the link inside the SMS needs a public address. For a demo, use a tunnel while Flask runs in one-server mode (section 2):
```
ngrok http 5000                          # or: cloudflared tunnel --url http://localhost:5000
```
Put the https address it prints into `PUBLIC_URL` in `.env` and restart the backend. The https address also lets a phone use GPS (browsers block GPS on plain http). Open the app itself on that address when you want to use the phone as the sender.

## 5. Real-time tracking
The tracking page (`/track/<id>`) listens to `/api/sos/<id>/stream` (Server-Sent Events), so every location update appears within about a second. If the stream drops, the page falls back to polling every 3 seconds. The sender's tab updates its location every 5 seconds while the alert is active.

## 6. Looking at the database
- **Live page:** open `http://localhost:5000/admin` (only while the backend runs in debug mode, or with `SAFEROUTE_ADMIN=1`). It refreshes every 2 seconds and flashes new rows. Tables: `sos`, `reports`, `contacts`, `edges`, `nodes`.
- **VS Code:** install the "SQLite Viewer" extension and click `code/backend/saferoute.db`.
- **Terminal:** `sqlite3 code/backend/saferoute.db "select * from sos;"`
- **App:** "Reset demo data" on the home page restores the seeded data.

## 7. Tests
```
cd code/backend  && python -m pytest -q
cd code/frontend && npm test
```

## 8. Demo script (about 4 minutes)
1. Choose Thapar Gate 1 to Rajpura Bus Stand, switch Night mode on, toggle Fastest and Safest.
2. Open Safety heatmap and hover a road.
3. Report: pick Station Rd Jn + Poor lighting, submit, go back and see the routes change. Show the new row on `/admin`.
4. SOS: pick the contact, hold the button for 3 seconds. Show the SMS arriving on the phone, open its link, and watch the pin on the tracking page.
5. Press "I'm safe", and show the alert ended on `/admin`.

## 9. If something fails
| Symptom | Fix |
|---|---|
| Red "Cannot reach the backend" banner | Start the backend (section 1, terminal 1) |
| `Address already in use` on port 5000 | Stop the old server with Ctrl+C, or `lsof -i :5000` then `kill <PID>` |
| Map shows only dark squares | The computer is offline (the map tiles come from OpenStreetMap) |
| SMS mode says simulated | `.env` is missing or has empty values; restart the backend after editing |
| `/admin` shows 404 | Run with `python app.py`, or set `SAFEROUTE_ADMIN=1` |
