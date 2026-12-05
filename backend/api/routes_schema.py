"""Save and read the team's column mapping."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from . import schema_map

router = APIRouter()


class SchemaMapRequest(BaseModel):
    mapping: dict[str, str]


@router.post("/schema/map")
def set_mapping(req: SchemaMapRequest) -> dict[str, Any]:
    errors = schema_map.validate_mapping(req.mapping)
    if errors:
        raise HTTPException(400, {"errors": errors, "known_fields": schema_map.known_fields()})
    schema_map.save_mapping(req.mapping)
    return dict(mapping=req.mapping, path=str(schema_map.map_path()))


@router.get("/schema/map")
def get_mapping() -> dict[str, Any]:
    return dict(mapping=schema_map.load_mapping(), known_fields=schema_map.known_fields())
