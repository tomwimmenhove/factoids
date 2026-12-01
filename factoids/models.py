"""Pydantic request/response models for the HTTP API."""
from __future__ import annotations

from typing import Optional
from uuid import UUID

from pydantic import BaseModel, Field, field_validator

from .config import MAX_QUERY_CHARS, MAX_SUMMARIZE_IDS, MAX_TEXT_CHARS


class FactoidCreate(BaseModel):
    text: str = Field(min_length=1, max_length=MAX_TEXT_CHARS, description="The factoid text to store")

    @field_validator("text")
    @classmethod
    def _not_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("text must not be blank")
        return value


class FactoidOut(BaseModel):
    id: str
    text: str
    score: Optional[float] = None
    created_at: Optional[str] = None


class SearchOut(BaseModel):
    query: str
    limit: int
    offset: int = 0
    results: list[FactoidOut]


class FactoidAnswerIn(BaseModel):
    ids: list[UUID] = Field(
        min_length=1,
        max_length=MAX_SUMMARIZE_IDS,
        description="Factoid UUIDs to use as context",
    )
    query: str = Field(
        min_length=1,
        max_length=MAX_QUERY_CHARS,
        description="Question or prompt to answer using the selected factoids",
    )

    @field_validator("query")
    @classmethod
    def _not_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("query must not be blank")
        return value


class FactoidAnswerOut(BaseModel):
    answer: str
