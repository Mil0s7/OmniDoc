"""OmniDoc Intelligence — FastAPI Application Entry Point."""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
import logging

from app.routes.api import router as api_router
from app.core.config import get_settings
from app.core.qdrant_db import get_qdrant
from app.core.neo4j_db import get_neo4j

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)

settings = get_settings()

app = FastAPI(
    title="OmniDoc Intelligence",
    description="Enterprise GraphRAG for Corporate Document Analysis",
    version="1.0.0",
)

# CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Routes
app.include_router(api_router, prefix="/api")


@app.on_event("startup")
async def startup():
    logging.info("=" * 60)
    logging.info("  OmniDoc Intelligence — Starting Up")
    logging.info("=" * 60)
    logging.info(f"  Qdrant:    {settings.qdrant_url}")
    logging.info(f"  Neo4j:     {settings.neo4j_uri}")
    logging.info(f"  Qwen:      {settings.qwen_api_base}")
    logging.info(f"  Collection: {settings.qdrant_collection}")
    logging.info("=" * 60)

    # Initialize connections (creates collection & indexes)
    try:
        qdrant = get_qdrant()
        logging.info("Qdrant connected and collection ready")
    except Exception as e:
        logging.error(f"Qdrant connection failed: {e}")

    try:
        neo4j = get_neo4j()
        logging.info("Neo4j connected and indexes ready")
    except Exception as e:
        logging.error(f"Neo4j connection failed: {e}")


@app.get("/health")
async def health():
    return {"status": "ok", "service": "omnidoc-backend"}
