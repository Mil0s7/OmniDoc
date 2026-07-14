const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000/api";

// ─── Types ───────────────────────────────────────────────────────────

export interface DocumentInfo {
  document_id: string;
  filename: string;
  pages: number | string;
  chunks: number;
  uploaded_at: string;
  status: string;
}

export interface SourceReference {
  document_id: string;
  filename: string;
  page?: number | null;
  snippet: string;
  score: number;
}

export interface InsightCard {
  type: string;
  title: string;
  content: string;
  confidence: number;
}

export interface QueryResponse {
  answer: string;
  insights: InsightCard[];
  sources: SourceReference[];
  graph_context?: Record<string, unknown> | null;
  processing_time_ms: number;
}

export interface GraphDataResponse {
  nodes: Array<{
    id: string | number;
    uuid: string;
    label: string;
    properties: Record<string, unknown>;
  }>;
  relationships: Array<{
    source: string;
    target: string;
    type: string;
    properties: Record<string, unknown>;
  }>;
}

export interface HealthStatus {
  status: string;
  qdrant: string;
  neo4j: string;
  qwen: string;
  version: string;
}

// ─── Fetch wrapper ───────────────────────────────────────────────────

async function fetchApi<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  if (!res.ok) {
    const error = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(error.detail || `API error ${res.status}`);
  }
  return res.json();
}

// ─── Public API ──────────────────────────────────────────────────────

export async function uploadFile(file: File): Promise<{ document_id: string; filename: string; pages: number; chunks: number; status: string }> {
  const formData = new FormData();
  formData.append("file", file);

  const res = await fetch(`${API_BASE}/upload`, {
    method: "POST",
    body: formData,
  });
  if (!res.ok) {
    const error = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(error.detail || `Upload failed ${res.status}`);
  }
  return res.json();
}

export async function getDocuments(): Promise<{ documents: DocumentInfo[] }> {
  return fetchApi<{ documents: DocumentInfo[] }>("/documents");
}

export async function deleteDocument(documentId: string): Promise<{ status: string; document_id: string; filename: string }> {
  return fetchApi(`/documents/${documentId}`, { method: "DELETE" });
}

export async function queryDocuments(question: string, top_k = 10): Promise<QueryResponse> {
  return fetchApi<QueryResponse>("/query", {
    method: "POST",
    body: JSON.stringify({ question, top_k, include_graph_context: true }),
  });
}

export async function queryDocumentsStream(
  question: string,
  top_k = 10,
  onChunk: (text: string) => void,
  onDone: (response: QueryResponse) => void,
  onError: (error: string) => void,
): Promise<void> {
  try {
    const res = await fetch(`${API_BASE}/query`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question, top_k, include_graph_context: true }),
    });

    if (!res.ok) {
      const error = await res.json().catch(() => ({ detail: res.statusText }));
      onError(error.detail || `Query failed ${res.status}`);
      return;
    }

    const reader = res.body?.getReader();
    if (!reader) {
      // Fallback: parse full response
      const data = await res.json();
      onDone(data);
      return;
    }

    const decoder = new TextDecoder();
    let fullText = "";
    let buffer = "";

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });

      // Try to parse JSON chunks (newline-delimited)
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;

        // Handle SSE-style data: "data: {...}"
        const dataMatch = trimmed.match(/^data:\s*(.+)$/);
        const jsonStr = dataMatch ? dataMatch[1] : trimmed;

        try {
          const parsed = JSON.parse(jsonStr);
          if (parsed.type === "stream_token") {
            fullText += parsed.token;
            onChunk(fullText);
          } else if (parsed.type === "final") {
            onDone(parsed.data);
            return;
          }
        } catch {
          // Not a JSON chunk, treat as raw text
          fullText += jsonStr;
          onChunk(fullText);
        }
      }
    }

    // If we never got a final message, send what we have
    if (fullText) {
      onDone({
        answer: fullText,
        insights: [],
        sources: [],
        processing_time_ms: 0,
      });
    }
  } catch (err) {
    onError(err instanceof Error ? err.message : "Network error");
  }
}

export async function getGraphData(): Promise<GraphDataResponse> {
  return fetchApi<GraphDataResponse>("/graph-data");
}

export async function getHealth(): Promise<HealthStatus> {
  return fetchApi<HealthStatus>("/health");
}

export interface ProgressStatus {
  document_id: string;
  status: string;
  progress: number;
  stage: string;
  chunks: number;
  entities: number;
  relations: number;
  error?: string;
}

export async function getProgress(documentId: string): Promise<ProgressStatus> {
  const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000/api";
  const res = await fetch(`${API_BASE}/progress/${documentId}`);
  if (!res.ok) {
    const error = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(error.detail || `Progress error ${res.status}`);
  }
  return res.json();
}
