"""Database sync module — writes embeddings to Qdrant and entities to Neo4j."""

import uuid
import json
import logging
from typing import Optional

from app.core.qdrant_db import get_qdrant
from app.core.embeddings import get_embedding
from app.core.neo4j_db import get_neo4j
from app.core.qwen_client import get_qwen
from app.parsers.parser import DocumentContent
from app.parsers.entity_extractor import extract_entities_and_relations

logger = logging.getLogger(__name__)


def sync_to_qdrant(doc: DocumentContent, chunk_size: int = 512, overlap: int = 64) -> int:
    """Chunk document text, generate embeddings, and store in Qdrant."""
    qdrant = get_qdrant()

    chunks = doc.get_chunked_text(chunk_size=chunk_size, overlap=overlap)
    vectors = []
    payloads = []
    ids = []

    for page_num, chunk_text in chunks:
        try:
            embedding = get_embedding(chunk_text)
        except Exception as e:
            logger.warning(f"Embedding failed for {doc.filename} page {page_num}: {e}")
            continue

        vectors.append(embedding)
        payloads.append({
            "document_id": doc.document_id,
            "filename": doc.filename,
            "page": page_num,
            "text": chunk_text[:1000],
            "full_text_length": len(chunk_text),
            "type": "chunk",
        })
        ids.append(str(uuid.uuid4()))

    if vectors:
        qdrant.upsert_documents(vectors, payloads, ids)
        logger.info(f"Qdrant: {len(vectors)} chunks from '{doc.filename}'")

    return len(vectors)


def _parse_llm_json(response: str) -> dict:
    """Parse JSON from LLM response, stripping thinking/reasoning tags."""
    import re
    cleaned = response
    cleaned = re.sub(r'<think>.*?</think>\s*', '', cleaned, flags=re.DOTALL)
    cleaned = re.sub(r'<!--.*?-->\s*', '', cleaned, flags=re.DOTALL)
    start = cleaned.find('{')
    end = cleaned.rfind('}')
    if start != -1 and end != -1:
        cleaned = cleaned[start:end+1]
    else:
        return {}
    try:
        return json.loads(cleaned)
    except json.JSONDecodeError:
        return {}


def sync_to_neo4j(doc: DocumentContent, qwen_client) -> tuple[int, int]:
    """Extract entities and relations from the full document text (single LLM call)."""
    neo4j = get_neo4j()
    total_entities = 0
    total_relations = 0

    # Create Document node
    try:
        neo4j.execute_write(
            """
            MERGE (d:Document {id: $doc_id})
            SET d.filename = $filename, d.pages = $pages, d.processed_at = timestamp()
            """,
            {"doc_id": doc.document_id, "filename": doc.filename, "pages": len(doc.pages)},
        )
    except Exception as e:
        logger.error(f"Failed to create Document node: {e}")
        return 0, 0

    # Use full text for extraction (truncated to avoid token limits)
    full_text = doc.full_text[:8000]

    prompt = f"""You are an enterprise document analysis AI. Extract all relevant entities and relationships from the following document text.

Document: {doc.filename}
Pages: {len(doc.pages)}

Text:
{full_text}

Return ONLY valid JSON. No other text. No reasoning. No markdown.

Format:
{{"entities":[{{"name":"EntityName","type":"COMPANY"}}],"relationships":[{{"source":"Entity1","target":"Entity2","type":"ACQUIRED"}}],"key_points":[],"risks":[],"amounts":[{{"value":"100 USD","description":"desc"}}]}}

Entity types: COMPANY, PERSON, DATE, AMOUNT, CONTRACT, CLAUSE, LOCATION, OTHER
Relationship types: WORKS_FOR, OWNS, ACQUIRED, PARTNERED_WITH, DATED, LOCATED_IN, RELATED_TO, OBLIGATED_TO, LEADS

Rules:
- Extract ALL entities you find
- Return ONLY valid JSON, starting with {{ and ending with }}
- Do NOT include any text before or after the JSON"""

    result = None
    for attempt in range(2):
        try:
            response = qwen_client.generate(
                messages=[
                    {"role": "system", "content": "Return ONLY valid JSON starting with { and ending with }. No reasoning, no explanation, no markdown. Just JSON."},
                    {"role": "user", "content": prompt},
                ],
                temperature=0.0,
                max_tokens=4096,
            )
            result = _parse_llm_json(response)
            if result and (result.get("entities") or result.get("relationships")):
                break
            logger.warning(f"Empty extraction result on attempt {attempt+1} for {doc.filename}")
        except Exception as e:
            logger.warning(f"Entity extraction attempt {attempt+1} failed for {doc.filename}: {e}")

    if not result:
        result = {"entities": [], "relationships": []}

    entities = result.get("entities", [])
    relationships = result.get("relationships", [])

    # Store entities
    for entity in entities:
        try:
            name = entity.get("name", "")
            entity_type = entity.get("type", "OTHER")
            if not name:
                continue
            neo4j.execute_write(
                """
                MERGE (e:Entity {name: $name})
                SET e.type = $type
                """,
                {"name": name, "type": entity_type},
            )
            total_entities += 1

            # Link entity to document
            neo4j.execute_write(
                """
                MATCH (e:Entity {name: $name})
                MATCH (d:Document {id: $doc_id})
                MERGE (e)-[:PART_OF]->(d)
                """,
                {"name": name, "doc_id": doc.document_id},
            )
        except Exception as e:
            logger.warning(f"Failed to store entity '{entity}': {e}")

    # Store relationships
    # Cypher cannot parameterize relationship types, so the type is interpolated
    # into the query — only after validation against the allowed set.
    allowed_rel_types = {
        "WORKS_FOR", "OWNS", "ACQUIRED", "PARTNERED_WITH", "DATED",
        "LOCATED_IN", "RELATED_TO", "OBLIGATED_TO", "LEADS",
    }
    for rel in relationships:
        try:
            source = rel.get("source", "")
            target = rel.get("target", "")
            rel_type = rel.get("type", "RELATED_TO")
            if not source or not target:
                continue
            if rel_type not in allowed_rel_types:
                rel_type = "RELATED_TO"

            # Ensure both entities exist
            neo4j.execute_write(
                """
                MERGE (a:Entity {name: $source})
                MERGE (b:Entity {name: $target})
                """,
                {"source": source, "target": target},
            )

            # Create relationship
            neo4j.execute_write(
                f"""
                MATCH (a:Entity {{name: $source}})
                MATCH (b:Entity {{name: $target}})
                MERGE (a)-[r:{rel_type}]->(b)
                """,
                {"source": source, "target": target},
            )
            total_relations += 1
        except Exception as e:
            logger.warning(f"Failed to store relationship '{rel}': {e}")

    logger.info(
        f"Neo4j total for '{doc.filename}': {total_entities} entities, {total_relations} relations"
    )
    return total_entities, total_relations


def process_document(
    doc: DocumentContent,
    chunk_size: int = 512,
    overlap: int = 64,
    qwen_client=None,
) -> dict:
    """Full pipeline: chunk -> embed -> Qdrant + extract entities -> Neo4j."""
    if qwen_client is None:
        qwen_client = get_qwen()

    qdrant_chunks = sync_to_qdrant(doc, chunk_size=chunk_size, overlap=overlap)
    neo4j_entities, neo4j_relations = sync_to_neo4j(doc, qwen_client)

    return {
        "document_id": doc.document_id,
        "filename": doc.filename,
        "pages": len(doc.pages),
        "qdrant_chunks": qdrant_chunks,
        "neo4j_entities": neo4j_entities,
        "neo4j_relations": neo4j_relations,
    }
