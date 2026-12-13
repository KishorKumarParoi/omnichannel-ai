"""Route signed Meta events using operator-provisioned sender credentials."""

import json
import os
from urllib import request

CHANNEL_CONFIG = {
    "whatsapp": ("whatsapp_phone_number_id", "whatsapp_access_token"),
    "messenger": ("meta_page_id", "page_access_token"),
    "instagram": ("instagram_account_id", "page_access_token"),
}


def resolve_sender(channel: str, account_id: str) -> tuple[str, str] | None:
    if not isinstance(account_id, str) or not account_id.isascii() or not account_id.isdecimal():
        return None
    account_key, token_key = CHANNEL_CONFIG[channel]
    accounts = json.loads(os.getenv("META_TENANT_CREDENTIALS_JSON", "{}"))
    if "salon" not in accounts:
        accounts["salon"] = {
            "whatsapp_phone_number_id": os.getenv("WHATSAPP_PHONE_NUMBER_ID"),
            "meta_page_id": os.getenv("META_PAGE_ID"),
            "instagram_account_id": os.getenv("INSTAGRAM_ACCOUNT_ID"),
            "whatsapp_access_token": os.getenv("META_PERMANENT_ACCESS_TOKEN") or os.getenv("WHATSAPP_TOKEN") or os.getenv("META_ACCESS_TOKEN"),
            "page_access_token": os.getenv("META_PAGE_ACCESS_TOKEN") or os.getenv("META_ACCESS_TOKEN"),
        }
    matches = [(tenant, entry[token_key]) for tenant, entry in accounts.items()
               if entry.get(account_key) == account_id and entry.get(token_key)]
    return matches[0] if len(matches) == 1 else None


def send_reply(channel: str, account_id: str, token: str, recipient: str, text: str) -> None:
    if channel == "whatsapp":
        payload = {
            "messaging_product": "whatsapp", "to": recipient, "type": "text",
            "text": {"preview_url": False, "body": text},
        }
    else:
        payload = {"recipient": {"id": recipient}, "message": {"text": text}}
        if channel == "messenger":
            payload["messaging_type"] = "RESPONSE"
    url = f"https://graph.facebook.com/v21.0/{account_id}/messages"
    req = request.Request(url, data=json.dumps(payload).encode(), headers={
        "Authorization": f"Bearer {token}", "Content-Type": "application/json",
    })
    with request.urlopen(req, timeout=8) as response:
        if json.load(response).get("error"):
            raise RuntimeError("Meta refused the reply")
