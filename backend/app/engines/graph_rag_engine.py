"""GraphRAG Engine — hybrid retrieval from Qdrant + Neo4j, synthesis via Qwen."""

import time
import re
import json
from typing import Optional
import logging

from app.core.qdrant_db import get_qdrant
from app.core.neo4j_db import get_neo4j
from app.core.qwen_client import get_qwen
from app.core.embeddings import get_embedding

logger = logging.getLogger(__name__)

RAG_PROMPT = """You are an Enterprise Document Intelligence AI (OmniDoc). Answer the user's question based ONLY on the provided context.

## CONTEXT FROM VECTOR SEARCH (Qdrant)
{vector_context}

## CONTEXT FROM KNOWLEDGE GRAPH (Neo4j)
{graph_context}

## USER QUESTION
{question}

## INSTRUCTIONS
1. Answer the question using ONLY the context above
2. Be specific and cite sources (document names, page numbers)
3. If the context doesn't contain enough information, say so clearly
4. Extract any risks, amounts, key points, and obligations from the context
5. Format your answer clearly with sections

Return your response as JSON:
{{
  "answer": "detailed answer",
  "insights": [
    {{"type": "risk|amount|keyPoint|date|entity", "title": "...", "content": "...", "confidence": 0.95}}
  ],
  "sources": [
    {{"document_id": "...", "filename": "...", "page": 1, "snippet": "...", "score": 0.92}}
  ],
  "graph_context": {{
    "connected_entities": [...],
    "related_documents": [...]
  }}
}}

Return ONLY valid JSON, no markdown, no explanation."""


def build_vector_context(search_results: list[dict], max_chars: int = 3000) -> str:
    """Format vector search results into context text."""
    context_parts = []
    for result in search_results:
        payload = result.get("payload", {})
        filename = payload.get("filename", "Unknown")
        page = payload.get("page", "?")
        text = payload.get("text", "")[:max_chars]
        score = result.get("score", 0)
        context_parts.append(
            f"[Score: {score:.3f}] {filename}, Page {page}:\n{text}"
        )
    return "\n\n---\n\n".join(context_parts) if context_parts else "[No vector context found]"


def build_graph_context(neo4j_results: list[dict]) -> str:
    """Format Neo4j graph results into context text."""
    if not neo4j_results:
        return "[No graph context found]"

    context_parts = []
    for record in neo4j_results:
        str_repr = str(record)
        context_parts.append(str_repr)

    return "\n".join(context_parts)


def query_qdrant_for_context(
    question: str,
    top_k: int = 10,
    score_threshold: Optional[float] = None,
) -> tuple[list[dict], list[float]]:
    """Embed question and search Qdrant."""
    from app.core.config import get_settings

    if score_threshold is None:
        score_threshold = get_settings().vector_score_threshold
    qdrant = get_qdrant()

    try:
        query_embedding = get_embedding(question)
        results = qdrant.search(
            query_vector=query_embedding,
            limit=top_k,
            score_threshold=score_threshold,
        )
        return results, query_embedding
    except Exception as e:
        logger.error(f"Qdrant search error: {e}")
        return [], []


def query_neo4j_for_context(
    entities: list[str],
    max_results: int = 20,
) -> list[dict]:
    """Query Neo4j for related entities and documents."""
    neo4j = get_neo4j()

    if not entities:
        return []

    # Find entities connected to the ones mentioned in the question
    query = f"""
    UNWIND $entities AS entity_name
    MATCH (e:Entity {{name: entity_name}})
    OPTIONAL MATCH (e)-[r]-(connected)
    RETURN e.name AS source,
           collect(DISTINCT {{
               name: connected.name,
               type: connected.type,
               relation: type(r)
           }}) AS connections
    LIMIT {int(max_results)}
    """

    try:
        results = neo4j.execute(query, {"entities": entities})
        return results
    except Exception as e:
        logger.error(f"Neo4j query error: {e}")
        return []


def extract_entity_names_from_question(
    question: str,
    qwen_client,
) -> list[str]:
    """Ask Qwen to extract entity names from the user's question."""
    prompt = f"""Extract all entity names from this question. Return ONLY a JSON array of strings.

Question: {question}

Extract: company names, person names, contract names, dates, amounts, document names.

Example output: ["ACME Corp", "Jan Kowalski", "Umowa nr 123/2024"]"""

    try:
        response = qwen_client.generate(
            messages=[
                {"role": "system", "content": "Extract entity names. Return ONLY valid JSON array."},
                {"role": "user", "content": prompt},
            ],
            temperature=0.1,
            # Reasoning models spend tokens thinking before the JSON appears,
            # so the budget must cover both
            max_tokens=1536,
            response_format={"type": "json_object"},
        )

        response = re.sub(r'^```json\s*', '', response.strip())
        response = re.sub(r'\s*```$', '', response.strip())
        result = json.loads(response)

        if isinstance(result, list):
            return result
        elif isinstance(result, dict) and "entities" in result:
            return result["entities"]
        return []
    except Exception:
        return []


def generate_graph_rag_response(
    question: str,
    vector_context: str,
    graph_context: str,
    qwen_client,
) -> dict:
    """Generate final answer using Qwen with hybrid context."""
    prompt = RAG_PROMPT.format(
        vector_context=vector_context,
        graph_context=graph_context,
        question=question,
    )

    try:
        response = qwen_client.generate(
            messages=[
                {"role": "system", "content": "You are OmniDoc Intelligence, an Enterprise Document Analysis AI."},
                {"role": "user", "content": prompt},
            ],
            temperature=0.1,
            max_tokens=4096,
            response_format={"type": "json_object"},
        )

        response = re.sub(r'^```json\s*', '', response.strip())
        response = re.sub(r'\s*```$', '', response.strip())

        result = json.loads(response)
        return result
    except Exception as e:
        logger.error(f"GraphRAG generation error: {e}")
        return {
            "answer": f"I was unable to generate a complete answer. Error: {str(e)}",
            "insights": [],
            "sources": [],
            "graph_context": None,
        }


def execute_graph_rag(
    question: str,
    top_k: int = 10,
    include_graph: bool = True,
) -> dict:
    """Execute the full GraphRAG pipeline."""
    start_time = time.time()
    qwen = get_qwen()

    # Step 1: Extract entities from the question
    question_entities = extract_entity_names_from_question(question, qwen)
    logger.info(f"Question entities: {question_entities}")

    # Step 2: Vector search in Qdrant
    vector_results, _ = query_qdrant_for_context(question, top_k=top_k)
    vector_context = build_vector_context(vector_results)

    # Step 3: Graph search in Neo4j (optional)
    graph_context = "[No graph context found]"
    graph_query_results = []
    if include_graph and question_entities:
        graph_query_results = query_neo4j_for_context(question_entities)
        graph_context = build_graph_context(graph_query_results)

    # Step 4: Generate answer
    rag_result = generate_graph_rag_response(
        question=question,
        vector_context=vector_context,
        graph_context=graph_context,
        qwen_client=qwen,
    )

    # Add sources from vector results
    rag_result["sources"] = [
        {
            "document_id": r.get("payload", {}).get("document_id", ""),
            "filename": r.get("payload", {}).get("filename", ""),
            "page": r.get("payload", {}).get("page"),
            "snippet": r.get("payload", {}).get("text", "")[:200],
            "score": r.get("score", 0),
        }
        for r in vector_results
    ]

    # Add graph context
    if include_graph and graph_query_results:
        rag_result["graph_context"] = {
            "connected_entities": graph_query_results,
        }

    elapsed = int((time.time() - start_time) * 1000)
    rag_result["processing_time_ms"] = elapsed

    logger.info(f"GraphRAG query completed in {elapsed}ms")
    return rag_result
