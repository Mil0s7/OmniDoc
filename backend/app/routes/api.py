"""Routes for document upload, query, and graph data."""

from fastapi import APIRouter, UploadFile, File, HTTPException, BackgroundTasks
from typing import Optional
from datetime import datetime
import uuid
import time
import os
import shutil
import logging

from app.core.models import (
    UploadResponse,
    DocumentInfo,
    QueryRequest,
    QueryResponse,
    InsightCard,
    SourceReference,
    GraphDataResponse,
    ProgressResponse,
    HealthResponse,
)
from app.core.config import get_settings
from app.parsers.parser import parse_pdf
from app.parsers.database_sync import process_document
from app.engines.graph_rag_engine import execute_graph_rag
from app.core.qdrant_db import get_qdrant
from app.core.neo4j_db import get_neo4j
from app.core.qwen_client import get_qwen
from app.core.progress import set_progress, get_progress

logger = logging.getLogger(__name__)
router = APIRouter()
settings = get_settings()


# ─── Document Upload ───────────────────────────────────────────────

@router.post("/upload", response_model=UploadResponse)
async def upload_document(
    file: UploadFile = File(...),
    background_tasks: BackgroundTasks = None,
):
    """Upload a PDF document for processing (async)."""
    if not file.filename.lower().endswith('.pdf'):
        raise HTTPException(status_code=400, detail="Only PDF files are accepted")

    # Save uploaded file
    os.makedirs(settings.upload_dir, exist_ok=True)
    unique_id = str(uuid.uuid4())[:8]
    safe_filename = file.filename.replace('"', '').strip()
    file_path = os.path.join(settings.upload_dir, f"{unique_id}_{safe_filename}")

    try:
        content = await file.read()
        with open(file_path, "wb") as f:
            f.write(content)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to save file: {e}")

    # Parse PDF immediately to get page count
    try:
        doc = parse_pdf(file_path, safe_filename)
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Failed to parse PDF: {e}")

    # Start background processing
    background_tasks.add_task(process_document_background, doc, unique_id)

    return UploadResponse(
        document_id=doc.document_id,
        filename=safe_filename,
        pages=len(doc.pages),
        chunks=0,
        status="processing",
    )


def process_document_background(doc, unique_id: str):
    """Background task: full document processing with progress updates.

    Deliberately a sync function: FastAPI runs sync background tasks in a
    threadpool, so the long blocking LLM call doesn't freeze the event loop
    (an async task here would make /progress unresponsive during extraction).
    """
    qwen = get_qwen()

    try:
        # Stage 1: Parsing (done already, but report it)
        set_progress(doc.document_id, "processing", 10, f"Parsing '{doc.filename}' — {len(doc.pages)} pages")

        # Stage 2: Embedding / Qdrant
        from app.parsers.database_sync import sync_to_qdrant
        chunks = sync_to_qdrant(doc)
        set_progress(
            doc.document_id,
            "processing",
            40,
            f"Vectorizing — {chunks} chunks stored in Qdrant",
            chunks=chunks,
        )

        # Stage 3: Entity extraction (the long one — a single LLM call)
        set_progress(
            doc.document_id,
            "processing",
            55,
            "Extracting entities & relations with LLM — this can take a minute...",
            chunks=chunks,
        )
        from app.parsers.database_sync import sync_to_neo4j
        entities, relations = sync_to_neo4j(doc, qwen)
        set_progress(
            doc.document_id,
            "processing",
            80,
            f"Building knowledge graph — {entities} entities, {relations} relations",
            entities=entities,
            relations=relations,
        )

        # Stage 4: Done
        set_progress(
            doc.document_id,
            "done",
            100,
            f"Processing complete — '{doc.filename}'",
            chunks=chunks,
            entities=entities,
            relations=relations,
        )
        logger.info(f"Background processing done for '{doc.filename}': {chunks} chunks, {entities} entities, {relations} relations")

    except Exception as e:
        logger.error(f"Background processing failed for '{doc.filename}': {e}")
        set_progress(
            doc.document_id,
            "error",
            0,
            f"Error: {str(e)[:100]}",
            error=str(e),
        )


# ─── Progress ──────────────────────────────────────────────────────

@router.get("/progress/{document_id}", response_model=ProgressResponse)
async def get_upload_progress(document_id: str):
    """Get processing progress for a document."""
    data = get_progress(document_id)
    if not data:
        raise HTTPException(status_code=404, detail="Progress not found")
    return ProgressResponse(**data)


# ─── Document List ─────────────────────────────────────────────────

@router.get("/documents")
async def list_documents():
    """List all uploaded documents."""
    docs = []
    upload_dir = settings.upload_dir

    if os.path.exists(upload_dir):
        for fname in sorted(os.listdir(upload_dir)):
            if fname.endswith('.pdf'):
                parts = fname.split('_', 1)
                doc_id = parts[0] if len(parts) > 1 else "unknown"
                doc_name = parts[1] if len(parts) > 1 else fname

                # Try to get metadata from Neo4j
                try:
                    neo4j = get_neo4j()
                    original_name = parts[1] if len(parts) > 1 else fname
                    meta = neo4j.execute(
                        "MATCH (d:Document {filename: $fname}) RETURN d.pages as pages, d.processed_at as processed_at",
                        {"fname": original_name},
                    )
                    pages = int(meta[0]["pages"]) if meta and meta[0].get("pages") is not None else 0
                    ts = meta[0].get("processed_at")
                    processed_at = datetime.fromtimestamp(ts / 1000).strftime("%Y-%m-%d %H:%M") if ts else None
                except Exception:
                    pages = 0
                    processed_at = None

                if pages == 0:
                    try:
                        full_path = os.path.join(upload_dir, fname)
                        temp_doc = parse_pdf(full_path, original_name)
                        pages = len(temp_doc.pages)
                    except Exception:
                        pass

                # Get chunk count from Qdrant
                chunks = 0
                try:
                    qdrant = get_qdrant()
                    ci = qdrant.client.collections.get_collection("omnidoc_documents")
                    chunks = ci.points_count if ci else 0
                except Exception:
                    pass

                # Get entity/relation count from progress store
                progress_data = get_progress(doc_id)
                entities = progress_data.get("entities", 0) if progress_data else 0
                relations = progress_data.get("relations", 0) if progress_data else 0

                docs.append(DocumentInfo(
                    document_id=doc_id,
                    filename=doc_name,
                    pages=pages,
                    chunks=chunks,
                    uploaded_at=processed_at or "unknown",
                    status="processed",
                ))

    return {"documents": docs}


# ─── Document Delete ───────────────────────────────────────────────

@router.delete("/documents/{document_id}")
async def delete_document(document_id: str):
    """Remove a document: its file, vectors in Qdrant, and subgraph in Neo4j."""
    upload_dir = settings.upload_dir
    target = None
    if os.path.exists(upload_dir):
        for fname in os.listdir(upload_dir):
            if fname.startswith(f"{document_id}_") and fname.lower().endswith(".pdf"):
                target = fname
                break
    if not target:
        raise HTTPException(status_code=404, detail="Document not found")

    original_name = target.split("_", 1)[1]

    try:
        get_qdrant().delete_by_filename(original_name)
    except Exception as e:
        logger.warning(f"Qdrant cleanup failed for '{original_name}': {e}")

    try:
        get_neo4j().delete_document(original_name)
    except Exception as e:
        logger.warning(f"Neo4j cleanup failed for '{original_name}': {e}")

    try:
        os.remove(os.path.join(upload_dir, target))
    except OSError as e:
        raise HTTPException(status_code=500, detail=f"Failed to delete file: {e}")

    logger.info(f"Deleted document '{original_name}' ({document_id})")
    return {"status": "deleted", "document_id": document_id, "filename": original_name}


# ─── Query ─────────────────────────────────────────────────────────

@router.post("/query", response_model=QueryResponse)
async def query_documents(req: QueryRequest):
    """Execute a GraphRAG query."""
    if not req.question.strip():
        raise HTTPException(status_code=400, detail="Question cannot be empty")

    start_time = time.time()

    try:
        result = execute_graph_rag(
            question=req.question,
            top_k=req.top_k,
            include_graph=req.include_graph_context,
        )

        # Format response
        insights = [
            InsightCard(
                type=i.get("type", "keyPoint"),
                title=i.get("title", ""),
                content=i.get("content", ""),
                confidence=i.get("confidence", 0.0),
            )
            for i in result.get("insights", [])
        ]

        sources = [
            SourceReference(
                document_id=s.get("document_id", ""),
                filename=s.get("filename", ""),
                page=s.get("page"),
                snippet=s.get("snippet", ""),
                score=s.get("score", 0.0),
            )
            for s in result.get("sources", [])
        ]

        return QueryResponse(
            answer=result.get("answer", "No answer generated."),
            insights=insights,
            sources=sources,
            graph_context=result.get("graph_context"),
            processing_time_ms=result.get("processing_time_ms", int((time.time() - start_time) * 1000)),
        )

    except Exception as e:
        logger.error(f"Query error: {e}")
        raise HTTPException(status_code=500, detail=f"Query failed: {str(e)}")


# ─── Graph Data ────────────────────────────────────────────────────

@router.get("/graph-data", response_model=GraphDataResponse)
async def get_graph_data():
    """Get knowledge graph data for visualization."""
    try:
        neo4j = get_neo4j()
        data = neo4j.get_graph_data()
        return GraphDataResponse(
            nodes=data.get("nodes", []),
            relationships=data.get("relationships", []),
        )
    except Exception as e:
        logger.error(f"Graph data error: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to get graph data: {e}")


# ─── Health Check ──────────────────────────────────────────────────

@router.get("/health", response_model=HealthResponse)
async def health_check():
    """Check health of all services."""
    qdrant_status = "unknown"
    neo4j_status = "unknown"
    qwen_status = "unknown"

    try:
        qdrant = get_qdrant()
        collections = qdrant.list_collections()
        qdrant_status = f"ok ({len(collections)} collections)"
    except Exception as e:
        qdrant_status = f"error: {str(e)[:80]}"

    try:
        neo4j = get_neo4j()
        neo4j.execute("RETURN 1")
        neo4j_status = "ok"
    except Exception as e:
        neo4j_status = f"error: {str(e)[:80]}"

    try:
        qwen = get_qwen()
        qwen.generate([{"role": "user", "content": "Hi"}], max_tokens=5)
        qwen_status = "ok"
    except Exception as e:
        qwen_status = f"error: {str(e)[:80]}"

    all_ok = "ok" in qdrant_status and "ok" in neo4j_status and "ok" in qwen_status

    return HealthResponse(
        status="healthy" if all_ok else "degraded",
        qdrant=qdrant_status,
        neo4j=neo4j_status,
        qwen=qwen_status,
    )
