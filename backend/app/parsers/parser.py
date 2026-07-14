"""Parser module — extract text and metadata from PDF files."""

import pdfplumber
import uuid
from typing import Optional
from dataclasses import dataclass, field
from datetime import datetime
import logging

logger = logging.getLogger(__name__)


@dataclass
class PageContent:
    page_number: int
    text: str
    tables: list[dict] = field(default_factory=list)


@dataclass
class DocumentContent:
    document_id: str
    filename: str
    pages: list[PageContent] = field(default_factory=list)
    full_text: str = ""
    metadata: dict = field(default_factory=dict)

    def get_chunked_text(self, chunk_size: int = 512, overlap: int = 64) -> list[tuple[int, str]]:
        """Split full text into overlapping chunks with page references."""
        chunks = []
        start = 0
        while start < len(self.full_text):
            end = start + chunk_size
            chunk = self.full_text[start:end]

            # Find the page number for this chunk
            page_num = 1
            for page in self.pages:
                page_start = self.full_text.find(page.text, 0, start + chunk_size)
                if page_start >= 0:
                    page_num = page.page_number
                if start < page_start + len(page.text) or page_start < 0:
                    break

            chunks.append((page_num, chunk))
            start = end - overlap

        return chunks


def parse_pdf(file_path: str, filename: str) -> DocumentContent:
    """Parse a PDF file and extract text from all pages."""
    document_id = str(uuid.uuid4())[:8]
    pages = []

    try:
        with pdfplumber.open(file_path) as pdf:
            full_text_parts = []

            for page_num, page in enumerate(pdf.pages, 1):
                text = page.extract_text() or ""

                tables = []
                extracted_tables = page.extract_tables()
                for table_data in extracted_tables:
                    table_rows = []
                    for row in table_data:
                        table_rows.append([cell or "" for cell in row])
                    tables.append(table_rows)

                page_content = PageContent(
                    page_number=page_num,
                    text=text,
                    tables=tables,
                )
                pages.append(page_content)
                full_text_parts.append(text)

            doc = DocumentContent(
                document_id=document_id,
                filename=filename,
                pages=pages,
                full_text="\n\n".join(full_text_parts),
                metadata={
                    "page_count": len(pages),
                    "file_size": len(full_text_parts),
                    "parsed_at": datetime.now().isoformat(),
                },
            )

            logger.info(f"Parsed '{filename}': {len(pages)} pages, {len(doc.full_text)} chars")
            return doc

    except Exception as e:
        logger.error(f"Error parsing PDF '{filename}': {e}")
        raise
