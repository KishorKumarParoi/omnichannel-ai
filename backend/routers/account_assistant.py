"""Read-only product help for authenticated first-party accounts."""

import re
from typing import Literal

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from backend.routers.auth import get_current_user_from_token
from core.account_assistant import MAX_QUESTION_CHARS, answer_account_question, configured_mode

router = APIRouter(tags=["Account assistant"])


class AccountQuestion(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    question: str = Field(min_length=1, max_length=MAX_QUESTION_CHARS)


class AccountAnswer(BaseModel):
    route: Literal["guidance", "complex", "clarify", "authorization", "out_of_scope"]
    reply: str
    jev_attempted: bool
    escalated: bool


def assistant_scope(authorization: str | None = Header(None)) -> tuple[str, str]:
    mode = configured_mode()
    if mode is None:
        raise HTTPException(status_code=404, detail="Not found.")
    # Use password-authenticated sessions. The existing Clerk sync path does
    # not verify a signed provider session and is unsuitable for this route.
    if not authorization or not re.fullmatch(r"Bearer tok_[0-9a-f]{32}", authorization):
        raise HTTPException(status_code=401, detail="Sign in with your OmniVoice account.")
    user = get_current_user_from_token(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="Sign in with your OmniVoice account.")
    tenant_id = user.get("tenant_id")
    if not tenant_id:
        raise HTTPException(status_code=403, detail="No workspace is assigned to this account.")
    return tenant_id, mode


@router.post("/api/auth/account-assistant", response_model=AccountAnswer)
async def account_assistant(payload: AccountQuestion, scope: tuple[str, str] = Depends(assistant_scope)):
    tenant_id, mode = scope
    return await answer_account_question(payload.question, tenant_id, mode)
