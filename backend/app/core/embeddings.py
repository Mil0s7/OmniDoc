"""Embedding backends.

Two implementations behind one entry point (`get_embedding`), selected by
`settings.embedding_backend`:
- "hash"   — character/word trigram hashing; lexical matching, zero deps,
             works fully offline with no extra model.
- "server" — real semantic embeddings from an OpenAI-compatible endpoint
             (e.g. llama.cpp running Qwen3-Embedding with --embeddings).

Both must produce vectors of the same size as the Qdrant collection
(settings.qdrant_vector_size). Documents indexed with one backend are NOT
searchable with the other — re-ingest after switching.
"""

import hashlib
import math
import logging
from typing import List

logger = logging.getLogger(__name__)


def embed_text(text: str, vector_size: int = 1024) -> List[float]:
    """Create a fixed-size embedding vector from text using char trigram hashing."""
    vector = [0.0] * vector_size

    # Character trigrams
    for i in range(len(text) - 2):
        trigram = text[i:i+3].lower()
        h = int(hashlib.md5(trigram.encode('utf-8', errors='replace')).hexdigest(), 16)
        idx = h % vector_size
        vector[idx] += 1.0

    # Word trigrams
    words = text.lower().split()
    for i in range(len(words) - 2):
        wtrigram = ' '.join(words[i:i+3])
        h = int(hashlib.md5(wtrigram.encode('utf-8', errors='replace')).hexdigest(), 16)
        idx = h % vector_size
        vector[idx] += 1.0

    # L2 normalize
    norm = math.sqrt(sum(v * v for v in vector))
    if norm > 0:
        vector = [v / norm for v in vector]

    return vector


def embed_via_server(text: str) -> List[float]:
    """Get a semantic embedding from the OpenAI-compatible embeddings endpoint."""
    from openai import OpenAI
    from app.core.config import get_settings

    settings = get_settings()
    base_url = settings.embedding_api_base or settings.qwen_api_base
    client = OpenAI(base_url=base_url, api_key=settings.qwen_api_key)
    response = client.embeddings.create(
        model=settings.embedding_model,
        input=text,
    )
    embedding = response.data[0].embedding
    if len(embedding) != settings.qdrant_vector_size:
        raise ValueError(
            f"Embedding size {len(embedding)} does not match Qdrant collection "
            f"size {settings.qdrant_vector_size} — check embedding model/config"
        )
    return embedding


def get_embedding(text: str) -> List[float]:
    """Embed text using the backend selected in settings.

    Used by BOTH ingestion (Qdrant upsert) and querying (vector search),
    so documents and questions always live in the same vector space.
    """
    from app.core.config import get_settings

    settings = get_settings()
    if settings.embedding_backend == "server":
        return embed_via_server(text)
    return embed_text(text, vector_size=settings.qdrant_vector_size)
