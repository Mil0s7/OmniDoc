"""Pydantic models for the API."""

from pydantic import BaseModel, Field
from typing import Optional
from datetime import datetime


class UploadResponse(BaseModel):
    document_id: str
    filename: str
    pages: int
    chunks: int
    status: str = "processing"


class DocumentInfo(BaseModel):
    document_id: str
    filename: str
    pages: int
    chunks: int
    uploaded_at: str
    status: str


class QueryRequest(BaseModel):
    question: str
    top_k: int = 10
    include_graph_context: bool = True


class SourceReference(BaseModel):
    document_id: str
    filename: str
    page: Optional[int] = None
    snippet: str = ""
    score: float = 0.0


class InsightCard(BaseModel):
    type: str  # "risk", "amount", "keyPoint", "date", "entity"
    title: str
    content: str
    confidence: float = 0.0


class QueryResponse(BaseModel):
    answer: str
    insights: list[InsightCard] = []
    sources: list[SourceReference] = []
    graph_context: Optional[dict] = None
    processing_time_ms: int = 0


class GraphDataResponse(BaseModel):
    nodes: list[dict]
    relationships: list[dict]


class ProgressResponse(BaseModel):
    document_id: str
    status: str  # "uploading", "parsing", "embedding", "extracting", "building_graph", "done", "error"
    progress: int  # 0-100
    stage: str  # human readable stage description
    chunks: int = 0
    entities: int = 0
    relations: int = 0
    error: Optional[str] = None


class HealthResponse(BaseModel):
    status: str
    qdrant: str
    neo4j: str
    qwen: str
    version: str = "1.0.0"
