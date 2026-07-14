"""In-memory progress tracker for async document processing."""

from typing import Optional
import threading

_lock = threading.Lock()
_progress_store: dict[str, dict] = {}


def set_progress(doc_id: str, status: str, progress: int, stage: str, **kwargs):
    import time
    with _lock:
        _progress_store[doc_id] = {
            "document_id": doc_id,
            "status": status,
            "progress": progress,
            "stage": stage,
            "timestamp": time.time(),
            **kwargs,
        }


def get_progress(doc_id: str) -> Optional[dict]:
    with _lock:
        return _progress_store.get(doc_id)


def cleanup_old(progress_max_age_seconds: int = 3600):
    """Remove entries older than progress_max_age_seconds."""
    import time
    with _lock:
        now = time.time()
        to_remove = []
        for doc_id, data in _progress_store.items():
            if "timestamp" in data and (now - data["timestamp"]) > progress_max_age_seconds:
                to_remove.append(doc_id)
        for doc_id in to_remove:
            del _progress_store[doc_id]
