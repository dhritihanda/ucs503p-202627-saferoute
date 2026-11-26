"""Sending the SOS message. Real SMS through Twilio when keys are set, otherwise simulated."""
import base64, json, os, re, urllib.parse, urllib.request


def normalize_phone(raw):
    """'+91 98765-43210' -> '+919876543210'. A bare 10-digit number gets DEFAULT_COUNTRY_CODE (+91)."""
    digits = re.sub(r"[^\d+]", "", raw or "")
    if digits.startswith("+"):
        return digits
    digits = digits.lstrip("0")
    if len(digits) == 10:
        return os.environ.get("DEFAULT_COUNTRY_CODE", "+91") + digits
    return "+" + digits


def send_sms(to, body):
    """Returns {'mode': 'twilio' | 'simulated' | 'failed', ...}. Never raises."""
    sid = os.environ.get("TWILIO_ACCOUNT_SID")
    token = os.environ.get("TWILIO_AUTH_TOKEN")
    sender = os.environ.get("TWILIO_FROM")
    to = normalize_phone(to)
    if not (sid and token and sender):
        print(f"[SMS simulated] to {to}: {body}", flush=True)
        return {"mode": "simulated"}
    base = os.environ.get("TWILIO_API_BASE", "https://api.twilio.com")
    req = urllib.request.Request(
        f"{base}/2010-04-01/Accounts/{sid}/Messages.json",
        data=urllib.parse.urlencode({"To": to, "From": sender, "Body": body}).encode(),
    )
    req.add_header("Authorization", "Basic " + base64.b64encode(f"{sid}:{token}".encode()).decode())
    try:
        with urllib.request.urlopen(req, timeout=10) as res:
            payload = json.load(res)
        print(f"[SMS sent] to {to} (twilio {payload.get('sid')}, status {payload.get('status')})", flush=True)
        return {"mode": "twilio", "sid": payload.get("sid"), "status": payload.get("status")}
    except Exception as exc:  # network error, bad credentials, unverified number ...
        print(f"[SMS failed] to {to}: {exc}", flush=True)
        return {"mode": "failed", "error": str(exc)}
