<a id="english"></a>
**🇬🇧 English** • [🇵🇱 Polski](#wersja-polska)

# OmniDoc Intelligence

**GraphRAG document analysis running 100% locally — no data ever leaves your machine.**

Upload a PDF, ask questions in natural language, and explore an automatically built knowledge graph of entities and relationships. Answers cite their sources (document, page, snippet) and come with extracted insights: risks, amounts, key points. Documents can be unpinned at any time — removal cleans up the file, its vectors, and its subgraph in one operation.

> Proof-of-concept built to explore hybrid retrieval (vector + graph) with local LLMs. Not production software — see [Limitations](#limitations).

## Why local-first

Corporate documents (contracts, financials, HR) are exactly the data you cannot send to a cloud API. OmniDoc runs the full pipeline — parsing, embeddings, entity extraction, answer synthesis — against a local model served by [llama.cpp](https://github.com/ggml-org/llama.cpp). Because llama.cpp exposes an OpenAI-compatible API, switching to OpenAI/Anthropic is a two-line `.env` change, with zero code changes.

## Architecture

```
                    ┌─────────────────────────────────────────────┐
                    │              Next.js frontend               │
                    │   chat · upload · knowledge graph canvas    │
                    └──────────────────┬──────────────────────────┘
                                       │ REST
                    ┌──────────────────▼──────────────────────────┐
                    │               FastAPI backend               │
                    └───┬──────────────┬──────────────┬───────────┘
             ingestion  │              │              │  query
        ┌───────────────▼───┐   ┌──────▼──────┐   ┌───▼────────────────┐
        │ pdfplumber parse  │   │   Qdrant    │   │ 1. extract entities │
        │ chunk (512/64)    │──▶│  (vectors)  │◀──│    from question    │
        │ embed             │   └─────────────┘   │ 2. vector search    │
        │                   │   ┌─────────────┐   │ 3. graph traversal  │
        │ LLM entity +      │──▶│    Neo4j    │◀──│ 4. synthesize with  │
        │ relation extract  │   │   (graph)   │   │    hybrid context   │
        └───────────────────┘   └─────────────┘   └────────────────────┘
                                       ▲                   │
                                       └───── llama.cpp ◀──┘
                                          (local Qwen, OpenAI-
                                           compatible API)
```

**Ingestion:** PDF → text per page → overlapping chunks → embeddings → Qdrant. In parallel, the LLM extracts typed entities (COMPANY, PERSON, DATE, AMOUNT, …) and typed relationships (WORKS_FOR, OWNS, LOCATED_IN, …) into Neo4j, linked to their source document. Processing is async with live progress reporting.

**Query (GraphRAG):** the question is mined for entity names → those entities and their graph neighbourhood are fetched from Neo4j → combined with top-k vector hits from Qdrant → the LLM synthesizes a JSON answer with sources, confidence-scored insights, and the graph context used.

## Stack

| Layer | Tech |
|---|---|
| Frontend | Next.js, TypeScript, Tailwind, custom canvas force-graph |
| Backend | FastAPI, Pydantic |
| Vector store | Qdrant |
| Knowledge graph | Neo4j 5 |
| PDF parsing | pdfplumber |
| LLM | Qwen3.6-35B-A3B via llama.cpp (any OpenAI-compatible endpoint works) |
| Orchestration | docker-compose |

## Quickstart

Prerequisites: Docker, Node 20+, Python 3.11+, and an OpenAI-compatible LLM endpoint (e.g. `llama-server` from llama.cpp).

```bash
# 1. LLM — any OpenAI-compatible server; e.g. llama.cpp:
llama-server -m your-model.gguf --host 0.0.0.0 --port 8033

# 2. Config + databases (single .env at the project root)
cp .env.example .env        # adjust qwen_api_base / model name
docker compose up -d qdrant neo4j

# 3. Backend
cd backend
python -m venv venv && venv/Scripts/pip install -r requirements.txt
venv/Scripts/python -m uvicorn app.main:app --reload --port 8000

# 4. Frontend
cd ../frontend
npm install && npm run dev  # http://localhost:3000
```

Or run everything containerized: `docker compose up` (frontend on :8080).

## Connecting an LLM

OmniDoc talks to any **OpenAI-compatible** chat-completions endpoint — the backend uses the OpenAI SDK with a configurable `base_url`, so llama.cpp, vLLM, LM Studio, or the OpenAI API itself all work.

**Reference setup (what this project was built and tested with):**

- Model: **Qwen3.6-35B-A3B** (MoE, quantized GGUF `Q4_K_M`, ~22 GB) — a reasoning-capable model
- Server: llama.cpp `llama-server`:

```bash
llama-server -m Qwen3.6-35B-A3B-UD-Q4_K_M.gguf --host 0.0.0.0 --port 8033 -fa on
```

- `.env`:

```ini
qwen_api_base=http://localhost:8033/v1
qwen_model=Qwen3.6-35B-A3B-UD-Q4_K_M.gguf   # informational for llama.cpp (single-model server)
qwen_api_key=local-key                       # any value; llama.cpp ignores it
```

**Note on reasoning models:** OmniDoc's workload is JSON extraction and grounded synthesis — chain-of-thought only burns tokens and minutes here. The backend therefore disables thinking **per request** (`chat_template_kwargs: {enable_thinking: false}`, toggle with `qwen_disable_thinking`), so you can keep one llama.cpp instance with reasoning enabled for your other tools and OmniDoc will still get fast, direct answers.

**Switching to a cloud API** (e.g. OpenAI) is config-only:

```ini
qwen_api_base=https://api.openai.com/v1
qwen_model=gpt-4o-mini
qwen_api_key=sk-...
```

**Semantic embeddings (optional):** the default `hash` backend needs no model. For real semantic search, serve an embedding model (e.g. **Qwen3-Embedding-0.6B**, 1024-dim to match the default collection) with `llama-server --embeddings` on a second port and set `embedding_backend=server` + `embedding_api_base`. Re-ingest documents after switching — the vector spaces are incompatible.

## Design decisions

- **Thinking disabled per-request.** Qwen3.6 is a reasoning model; for JSON extraction the chain-of-thought only burns tokens and minutes. The backend sends `chat_template_kwargs: {enable_thinking: false}` with every request, so it works regardless of how the server was started.
- **Defensive JSON parsing.** Local models wrap output in `<think>` blocks, markdown fences, or prose. Extraction strips reasoning tags and slices the first `{` … last `}` before parsing, with one retry.
- **Typed relationship whitelist.** Cypher cannot parameterize relationship types, so extracted types are validated against a fixed enum before being interpolated into queries — no injection, no schema drift.
- **Pluggable embeddings.** Default is a dependency-free trigram-hash embedding (lexical matching, works fully offline). Switching `embedding_backend=server` uses real semantic embeddings from any OpenAI-compatible endpoint; the vector dimension is validated against the Qdrant collection at runtime.
- **Async ingestion with progress.** Uploads return immediately; chunking, embedding and graph extraction run as a background task that reports stage-by-stage progress to the UI. The task is deliberately synchronous so FastAPI runs it in a threadpool — a blocking LLM call inside an async task would freeze the event loop and make the API unresponsive during processing.
- **Consistent document lifecycle.** Deleting a document removes its file, its Qdrant points, and its Document node in Neo4j — including entities left orphaned by the removal — so the three stores never drift apart. The UI resets the chat and reloads the graph on deletion.
- **Bilingual UI.** The interface switches between Polish and English at runtime (lightweight React context + dictionary, no i18n library); relationship labels are translated at render time while the graph data stays language-neutral.

## Limitations

Honest list — this is a PoC:

- Single-user: no auth, permissive CORS, in-memory progress store.
- Graph entity matching is exact-name; "ACME Corp" ≠ "ACME Corporation".
- Hash embeddings are lexical, not semantic — cross-language retrieval needs the `server` backend with a multilingual embedding model.
- Entity extraction is non-deterministic across runs (LLM output varies).
- No tests beyond manual scripts; no dedup on re-upload of the same document.

## Roadmap

- [ ] Fuzzy / case-insensitive entity matching in graph queries
- [ ] Document-scoped queries (filter retrieval by document)
- [ ] Deduplicated re-ingestion
- [ ] pytest suite for the ingestion pipeline

---

<a id="wersja-polska"></a>
[🇬🇧 English](#english) • **🇵🇱 Polski**

# OmniDoc Intelligence (PL)

**Analiza dokumentów GraphRAG działająca w 100% lokalnie — żadne dane nie opuszczają Twojej maszyny.**

Wgraj PDF, zadawaj pytania w języku naturalnym i eksploruj automatycznie budowany graf wiedzy z encjami i relacjami. Odpowiedzi cytują źródła (dokument, strona, fragment) i zawierają wyekstrahowane insighty: ryzyka, kwoty, kluczowe punkty. Dokumenty można w każdej chwili odpiąć — usunięcie czyści plik, jego wektory i jego podgraf w jednej operacji.

> Proof-of-concept zbudowany do eksploracji hybrydowego retrievalu (wektory + graf) z lokalnymi LLM. To nie jest oprogramowanie produkcyjne — zobacz [Ograniczenia](#ograniczenia).

## Dlaczego lokalnie

Dokumenty korporacyjne (umowy, finanse, HR) to dokładnie te dane, których nie można wysłać do API w chmurze. OmniDoc wykonuje cały pipeline — parsowanie, embeddingi, ekstrakcję encji, syntezę odpowiedzi — na lokalnym modelu serwowanym przez [llama.cpp](https://github.com/ggml-org/llama.cpp). Ponieważ llama.cpp wystawia API zgodne z OpenAI, przełączenie na OpenAI/Anthropic to zmiana dwóch linijek w `.env`, bez zmian w kodzie.

## Architektura

Diagram — zobacz [sekcję angielską](#architecture); przepływ:

**Ingestia:** PDF → tekst per strona → nakładające się chunki → embeddingi → Qdrant. Równolegle LLM ekstrahuje typowane encje (COMPANY, PERSON, DATE, AMOUNT, …) i typowane relacje (WORKS_FOR, OWNS, LOCATED_IN, …) do Neo4j, powiązane z dokumentem źródłowym. Przetwarzanie jest asynchroniczne z raportowaniem postępu na żywo.

**Zapytanie (GraphRAG):** z pytania wydobywane są nazwy encji → te encje i ich sąsiedztwo w grafie pobierane są z Neo4j → łączone z top-k wynikami wektorowymi z Qdrant → LLM syntetyzuje odpowiedź JSON ze źródłami, insightami z poziomem pewności i użytym kontekstem grafowym.

## Stack (PL)

| Warstwa | Technologia |
|---|---|
| Frontend | Next.js, TypeScript, Tailwind, własny canvas force-graph |
| Backend | FastAPI, Pydantic |
| Baza wektorowa | Qdrant |
| Graf wiedzy | Neo4j 5 |
| Parsowanie PDF | pdfplumber |
| LLM | Qwen3.6-35B-A3B przez llama.cpp (działa każdy endpoint zgodny z OpenAI) |
| Orkiestracja | docker-compose |

## Szybki start

Wymagania: Docker, Node 20+, Python 3.11+ i endpoint LLM zgodny z OpenAI (np. `llama-server` z llama.cpp). Komendy — identyczne jak w [sekcji angielskiej](#quickstart): odpal serwer LLM, skopiuj `.env.example` do `.env` w korzeniu projektu, `docker compose up -d qdrant neo4j`, uruchom backend (uvicorn, port 8000) i frontend (`npm run dev`, port 3000). Albo wszystko w kontenerach: `docker compose up` (frontend na :8080).

## Podłączanie LLM

OmniDoc komunikuje się z dowolnym endpointem chat-completions **zgodnym z OpenAI** — backend używa SDK OpenAI z konfigurowalnym `base_url`, więc działa llama.cpp, vLLM, LM Studio albo samo API OpenAI.

**Konfiguracja referencyjna:** model **Qwen3.6-35B-A3B** (MoE, GGUF `Q4_K_M`, ~22 GB) serwowany przez `llama-server` — dokładne komendy i wpisy `.env` znajdziesz w [sekcji angielskiej](#connecting-an-llm).

**Uwaga o modelach rozumujących:** zadania OmniDoc to ekstrakcja JSON i synteza na gotowym kontekście — łańcuch myślowy tylko pali tokeny i minuty. Backend wyłącza więc myślenie **per request** (`chat_template_kwargs: {enable_thinking: false}`, przełącznik `qwen_disable_thinking`), dzięki czemu możesz trzymać jedną instancję llama.cpp z włączonym rozumowaniem dla innych narzędzi, a OmniDoc i tak dostanie szybkie, bezpośrednie odpowiedzi.

**Embeddingi semantyczne (opcjonalnie):** domyślny backend `hash` nie wymaga modelu. Dla prawdziwego wyszukiwania semantycznego postaw model embeddingów (np. **Qwen3-Embedding-0.6B**, 1024 wymiary) przez `llama-server --embeddings` na drugim porcie i ustaw `embedding_backend=server` + `embedding_api_base`. Po przełączeniu wgraj dokumenty ponownie — przestrzenie wektorowe są niekompatybilne.

## Decyzje projektowe

- **Myślenie wyłączane per request** — przy ekstrakcji JSON łańcuch myślowy to strata czasu; działa niezależnie od flag startowych serwera.
- **Defensywne parsowanie JSON** — zdejmowanie tagów `<think>`, wycinanie od pierwszego `{` do ostatniego `}`, jeden retry.
- **Biała lista typów relacji** — Cypher nie parametryzuje typów relacji, więc typy są walidowane względem stałego enuma przed interpolacją — bez injection.
- **Wymienne embeddingi** — domyślnie leksykalny hash trigramów (offline, bez zależności); `embedding_backend=server` daje prawdziwe embeddingi semantyczne z walidacją wymiaru wektora.
- **Asynchroniczna ingestia z postępem** — zadanie w tle jest celowo synchroniczne (pula wątków FastAPI), bo blokujące wywołanie LLM w zadaniu async zamroziłoby pętlę zdarzeń.
- **Spójny cykl życia dokumentu** — usunięcie kasuje plik, punkty w Qdrant i podgraf w Neo4j (wraz z osieroconymi encjami); UI resetuje czat i przeładowuje graf.
- **Dwujęzyczny interfejs** — przełączanie PL/EN w runtime (lekki React context + słownik, bez biblioteki i18n); etykiety relacji tłumaczone przy renderowaniu, dane grafu pozostają neutralne językowo.

## Ograniczenia

Uczciwa lista — to PoC:

- Jednoosobowy: brak auth, permisywny CORS, postęp trzymany w pamięci.
- Dopasowanie encji w grafie po dokładnej nazwie; "ACME Corp" ≠ "ACME Corporation".
- Embeddingi hashowe są leksykalne, nie semantyczne — retrieval międzyjęzykowy wymaga backendu `server` z wielojęzycznym modelem embeddingów.
- Ekstrakcja encji jest niedeterministyczna między przebiegami (wynik LLM się różni).
- Brak testów poza ręcznymi skryptami; brak deduplikacji przy ponownym wgraniu tego samego dokumentu.

## Plany

- [ ] Rozmyte / niewrażliwe na wielkość liter dopasowanie encji w zapytaniach grafowych
- [ ] Zapytania ograniczone do dokumentu (filtrowanie retrievalu po dokumencie)
- [ ] Deduplikacja przy ponownej ingestii
- [ ] Zestaw testów pytest dla pipeline'u ingestii
