"""Conservative link and credential-request policy for automated messages."""

import os
import re
import unicodedata
from urllib.parse import urlsplit

LINK = re.compile(
    r"(?i)(?:(?:[a-z][a-z0-9+.-]*://|(?<!:)//|www\.)[^\s<>]+|"
    r"(?<![@\w.-])(?:[\w-]+\.)+[a-z]{2,}(?=$|[^\w-])[^\s<>]*)"
)
UNSAFE_SCHEME = re.compile(r"\b(?:javascript|data|file|mailto):(?=\S)")
SENSITIVE = re.compile(
    r"\b(?:passwords?|one[ -]time (?:codes?|passwords?)|(?:verification|security|recovery) codes?|otps?|"
    r"seed phrases?|private keys?|credit card numbers?|cvv)\b"
)
REQUEST = re.compile(r"\b(?:send|share|enter|provide|give|submit|reply with|tell me|confirm|type)\b")
SAFE_REPLY = "Please use your usual contact method for account or payment questions."


def should_block(text: str) -> bool:
    normalized = unicodedata.normalize("NFKC", text).casefold()
    normalized = "".join(char for char in normalized if unicodedata.category(char) != "Cf")
    allowed_hosts = {host.strip().casefold() for host in os.getenv("OMNI_TRUSTED_LINK_HOSTS", "").split(",") if host.strip()}
    if UNSAFE_SCHEME.search(normalized):
        return True
    for match in LINK.finditer(normalized):
        candidate = match.group().rstrip(".,!?;:)]}")
        if candidate.startswith("//"):
            return True
        if "://" not in candidate:
            candidate = "https://" + candidate
        try:
            url = urlsplit(candidate)
            if (url.scheme != "https" or url.username is not None or url.port not in (None, 443)
                    or url.hostname not in allowed_hosts):
                return True
        except ValueError:
            return True
    return bool(SENSITIVE.search(normalized) and REQUEST.search(normalized))


def safe_text(text: str) -> str:
    return SAFE_REPLY if should_block(text) else text
