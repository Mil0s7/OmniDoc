"""Entity extractor — uses Qwen LLM to extract entities and relations from document text."""

import json
import re
from typing import Optional
import logging

logger = logging.getLogger(__name__)

EXTRACTION_PROMPT = """You are an enterprise document analysis AI. Extract all relevant entities and relationships from the following document text.

Document: {filename}
Page: {page_number}

Text:
{text}

Return ONLY valid JSON. No other text. No reasoning. No markdown.

Format:
{{"entities":[{{"name":"EntityName","type":"COMPANY"}}],"relationships":[{{"source":"Entity1","target":"Entity2","type":"ACQUIRED"}}],"key_points":[],"risks":[],"amounts":[{{"value":"100 USD","description":"desc"}}]}}

Entity types: COMPANY, PERSON, DATE, AMOUNT, CONTRACT, CLAUSE, LOCATION, OTHER
Relationship types: WORKS_FOR, OWNS, ACQUIRED, PARTNERED_WITH, DATED, LOCATED_IN, RELATED_TO, OBLIGATED_TO, LEADS

Rules:
- Extract ALL entities you find
- Return ONLY valid JSON, starting with {{ and ending with }}"""


def extract_entities_and_relations(
    text: str,
    filename: str,
    page_number: int,
    qwen_client,
) -> dict:
    """Use Qwen to extract entities, relations, key points, risks, and amounts."""
    prompt = EXTRACTION_PROMPT.format(
        filename=filename,
        page_number=page_number,
        text=text[:3000],
    )

    for attempt in range(2):
        try:
            response = qwen_client.generate(
                messages=[
                    {"role": "system", "content": "Return ONLY valid JSON starting with { and ending with }. No reasoning, no explanation, no markdown. Just JSON."},
                    {"role": "user", "content": prompt},
                ],
                temperature=0.0,
                max_tokens=2048,
            )

            if not response or not response.strip():
                logger.warning(f"Empty response from Qwen for {filename} page {page_number} (attempt {attempt+1})")
                continue

            # Remove reasoning tags if present
            cleaned = response
            cleaned = re.sub(r'<think>.*?</think>\s*', '', cleaned, flags=re.DOTALL)
            cleaned = re.sub(r'<!--.*?-->\s*', '', cleaned, flags=re.DOTALL)

            # Extract everything between first { and last }
            start = cleaned.find('{')
            end = cleaned.rfind('}')
            if start != -1 and end != -1:
                cleaned = cleaned[start:end+1]
            else:
                logger.warning(f"No JSON braces found in response for {filename} page {page_number}")
                continue

            result = json.loads(cleaned)
            logger.info(
                f"Extracted {len(result.get('entities', []))} entities, "
                f"{len(result.get('relationships', []))} relations from {filename} page {page_number}"
            )
            return result

        except Exception as e:
            logger.warning(f"Entity extraction attempt {attempt+1} failed for {filename} page {page_number}: {e}")
            if attempt == 1:
                return {
                    "entities": [],
                    "relationships": [],
                    "key_points": [f"Extraction failed: {str(e)}"],
                    "risks": [],
                    "amounts": [],
                }


def extract_insights_from_text(
    text: str,
    filename: str,
    qwen_client,
) -> dict:
    """Extract high-level insights from full document text."""
    prompt = f"""You are an enterprise audit AI. Extract key insights.

Document: {filename}

Text (summary):
{text[:3000]}

Return ONLY valid JSON starting with {{ and ending with }}. No reasoning, no markdown.

{{
  "risks": ["risk descriptions"],
  "amounts": [{{"value": "amount", "description": "desc"}}],
  "key_points": ["key findings"],
  "obligations": ["key obligations"]
}}"""

    for attempt in range(2):
        try:
            response = qwen_client.generate(
                messages=[
                    {"role": "system", "content": "Return ONLY valid JSON. No reasoning, no explanation, no markdown."},
                    {"role": "user", "content": prompt},
                ],
                temperature=0.2,
                max_tokens=2048,
            )

            if not response or not response.strip():
                continue

            cleaned = re.sub(r'<think>.*?</think>\s*', '', response, flags=re.DOTALL)
            start = cleaned.find('{')
            end = cleaned.rfind('}')
            if start != -1 and end != -1:
                cleaned = cleaned[start:end+1]
            else:
                continue

            return json.loads(cleaned)
        except Exception as e:
            logger.warning(f"Insight extraction attempt {attempt+1} failed for {filename}: {e}")
            if attempt == 1:
                return {"risks": [], "amounts": [], "key_points": [], "obligations": []}
