from qdrant_client import QdrantClient
from qdrant_client.models import (
    Distance,
    VectorParams,
    PointStruct,
)
from typing import Optional
import json
import logging

logger = logging.getLogger(__name__)


class QdrantManager:
    def __init__(self, url: str, collection: str, vector_size: int):
        self.client = QdrantClient(url=url)
        self.collection = collection
        self.vector_size = vector_size

    def ensure_collection(self) -> None:
        existing = [c.name for c in self.client.get_collections().collections]
        if self.collection not in existing:
            self.client.create_collection(
                collection_name=self.collection,
                vectors_config=VectorParams(
                    size=self.vector_size,
                    distance=Distance.COSINE,
                ),
            )
            logger.info(f"Created collection '{self.collection}'")
        else:
            logger.info(f"Collection '{self.collection}' already exists")

    def upsert_documents(
        self,
        vectors: list[list[float]],
        payloads: list[dict],
        ids: Optional[list[int]] = None,
    ) -> None:
        if ids is None:
            ids = list(range(len(vectors)))

        points = [
            PointStruct(id=doc_id, vector=vec, payload=payload)
            for doc_id, vec, payload in zip(ids, vectors, payloads)
        ]

        self.client.upsert(
            collection_name=self.collection,
            points=points,
        )
        logger.info(f"Upserted {len(points)} points into '{self.collection}'")

    def search(
        self,
        query_vector: list[float],
        limit: int = 10,
        score_threshold: float = 0.5,
    ) -> list[dict]:
        results = self.client.search(
            collection_name=self.collection,
            query_vector=query_vector,
            limit=limit,
            score_threshold=score_threshold,
        )
        return [
            {
                "id": r.id,
                "score": r.score,
                "payload": r.payload,
            }
            for r in results
        ]

    def delete_by_filename(self, filename: str) -> None:
        """Delete all points belonging to a document (matched by payload filename)."""
        from qdrant_client.models import Filter, FieldCondition, MatchValue, FilterSelector
        self.client.delete(
            collection_name=self.collection,
            points_selector=FilterSelector(
                filter=Filter(
                    must=[FieldCondition(key="filename", match=MatchValue(value=filename))]
                )
            ),
        )
        logger.info(f"Deleted points for '{filename}' from '{self.collection}'")

    def get_document(self, document_id: str) -> Optional[dict]:
        result = self.client.retrieve(
            collection_name=self.collection,
            ids=[document_id],
            with_payload=True,
        )
        if result:
            return result[0].payload
        return None

    def list_collections(self) -> list[str]:
        return [c.name for c in self.client.get_collections().collections]

    def delete_collection(self, collection_name: str) -> None:
        try:
            self.client.delete_collection(collection_name=collection_name)
            logger.info(f"Deleted collection '{collection_name}'")
        except Exception as e:
            logger.error(f"Error deleting collection: {e}")


qdrant_manager: Optional[QdrantManager] = None


def get_qdrant() -> QdrantManager:
    global qdrant_manager
    if qdrant_manager is None:
        from app.core.config import get_settings
        settings = get_settings()
        qdrant_manager = QdrantManager(
            url=settings.qdrant_url,
            collection=settings.qdrant_collection,
            vector_size=settings.qdrant_vector_size,
        )
        qdrant_manager.ensure_collection()
    return qdrant_manager
