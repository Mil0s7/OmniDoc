from pydantic_settings import BaseSettings
from functools import lru_cache
from pathlib import Path

# Single .env lives at the project root (next to docker-compose.yml);
# resolved from this file's location so it works from any working directory
_ENV_FILE = Path(__file__).resolve().parents[3] / ".env"


class Settings(BaseSettings):
    # Qdrant
    qdrant_url: str = "http://localhost:6333"
    qdrant_collection: str = "omnidoc_documents"
    qdrant_vector_size: int = 1024

    # Neo4j
    neo4j_uri: str = "bolt://localhost:7687"
    neo4j_user: str = "neo4j"
    neo4j_password: str = "omnidoc_secure_password_2025"

    # Qwen LLM
    qwen_api_base: str = "http://localhost:8081/v1"
    qwen_model: str = "qwen2.5-72b-instruct"
    qwen_api_key: str = "omnidoc-local-key"
    # Local reasoning models can take minutes per response — generous by default
    qwen_timeout: int = 900
    # OmniDoc does JSON extraction/synthesis — thinking only burns tokens.
    # Sent per-request (chat_template_kwargs.enable_thinking), so it works
    # regardless of llama-server startup flags.
    qwen_disable_thinking: bool = True

    # Embeddings
    # "hash" = offline trigram hashing (no model needed)
    # "server" = OpenAI-compatible endpoint (set embedding_api_base if it
    #            differs from qwen_api_base); re-ingest documents after switching
    embedding_backend: str = "hash"
    embedding_api_base: str = ""
    embedding_model: str = "text-embedding-qwen3-embedding-0.6B"
    # Hash embeddings score much lower than semantic ones (top hits ~0.3),
    # so the cutoff must be permissive; raise to ~0.4 with a real model
    vector_score_threshold: float = 0.1

    # Chunking
    chunk_size: int = 512
    chunk_overlap: int = 64

    # Uploads
    upload_dir: str = "./uploads"

    class Config:
        env_file = str(_ENV_FILE)
        case_sensitive = True


@lru_cache()
def get_settings() -> Settings:
    return Settings()
