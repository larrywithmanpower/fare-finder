"""把 CloudWatch 告警從 SNS 轉成 Resend 信件寄給維運者

SNS 的 email 管道在本帳號寄不出去（訂閱確認信從未送達），
改用專案既有且已驗證可用的 Resend 作為告警出口。
"""
import json
import os
import urllib.request

import boto3

SECRETS = boto3.client("secretsmanager")
RESEND_API = "https://api.resend.com/emails"
# 不帶 User-Agent 會被 Cloudflare 擋 (error code: 1010)
UA = "flight-alert-notifier/1.0"
ALERT_TO = os.environ["ALERT_TO"]

_secret_cache = None


def get_resend():
    global _secret_cache
    if _secret_cache is None:
        raw = SECRETS.get_secret_value(SecretId="flight/resend")["SecretString"]
        _secret_cache = json.loads(raw)
    return _secret_cache


def render(alarm):
    """把 CloudWatch 告警內容攤成人看得懂的信件"""
    state = alarm.get("NewStateValue", "UNKNOWN")
    name = alarm.get("AlarmName", "(未命名告警)")
    mark = "🔴" if state == "ALARM" else "✅" if state == "OK" else "⚪"
    label = "觸發" if state == "ALARM" else "已解除" if state == "OK" else state

    rows = [
        ("告警名稱", name),
        ("狀態", f"{state}（{label}）"),
        ("說明", alarm.get("AlarmDescription") or "—"),
        ("原因", alarm.get("NewStateReason") or "—"),
        ("時間", alarm.get("StateChangeTime") or "—"),
        ("區域", alarm.get("Region") or "—"),
    ]
    subject = f"{mark} [{label}] {name}"
    text = "\n".join(f"{k}: {v}" for k, v in rows)
    body = "".join(
        f'<tr><td style="padding:6px 12px;color:#666;white-space:nowrap;vertical-align:top">{k}</td>'
        f'<td style="padding:6px 12px">{v}</td></tr>'
        for k, v in rows
    )
    html = (
        f'<div style="font-family:system-ui,sans-serif;max-width:640px">'
        f'<h2 style="margin:0 0 12px">{mark} {name}</h2>'
        f'<table style="border-collapse:collapse;font-size:14px">{body}</table>'
        f'</div>'
    )
    return subject, html, text


def send_email(cfg, subject, html, text):
    payload = json.dumps({
        "from": cfg["from"],
        "to": ALERT_TO,
        "subject": subject,
        "html": html,
        "text": text,
    }, ensure_ascii=False).encode("utf-8")

    req = urllib.request.Request(
        RESEND_API,
        data=payload,
        headers={
            "Authorization": f"Bearer {cfg['api_key']}",
            "Content-Type": "application/json",
            "User-Agent": UA,
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        return json.loads(resp.read())


def handler(event, _context):
    cfg = get_resend()
    for record in event.get("Records", []):
        raw = record["Sns"]["Message"]
        try:
            alarm = json.loads(raw)
        except json.JSONDecodeError:
            # 不是 CloudWatch 告警格式（例如手動 publish 的純文字），原樣轉寄
            alarm = {"AlarmName": record["Sns"].get("Subject") or "SNS 訊息",
                     "NewStateReason": raw}
        subject, html, text = render(alarm)
        result = send_email(cfg, subject, html, text)
        print(f"alert forwarded: {subject} resend_id={result.get('id')}")
    return {"ok": True}
