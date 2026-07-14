"use client";

import React, { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from "react";

export type Lang = "pl" | "en";

type Vars = Record<string, string | number>;
type Entry = string | ((vars: Vars) => string);

const dict: Record<Lang, Record<string, Entry>> = {
  pl: {
    // Chat
    "chat.title": "Analiza GraphRAG",
    "chat.welcomeSubtitle": "Analiza dokumentów przez GraphRAG — wektorowa + grafowa",
    "chat.docsLoaded": (v) => `${v.n} dokument${v.n === 1 ? "" : "y"} załadowanych`,
    "chat.pagesChunks": (v) => `${v.pages} str. • ${v.chunks} chunków`,
    "chat.sources": "Źródła",
    "chat.page": "str.",
    "chat.analyzing": "Analiza GraphRAG...",
    "chat.errorPrefix": "Błąd podczas analizy",
    "chat.unknownError": "Nieznany błąd",
    "chat.placeholder": "Zadaj pytanie o załadowane dokumenty...",
    "chat.qa.summarize": "Podsumuj dokument",
    "chat.qa.summarizeQuery": "Podsumuj najważniejsze informacje z tego dokumentu",
    "chat.qa.risks": "Zidentyfikuj ryzyka",
    "chat.qa.risksQuery": "Zidentyfikuj potencjalne ryzyka i klauzule ryzyka w dokumencie",
    "chat.qa.amounts": "Wyszukaj kwoty",
    "chat.qa.amountsQuery": "Wypisz wszystkie kwoty i wartości finansowe z dokumentu",
    "chat.qa.entities": "Pokaż encje",
    "chat.qa.entitiesQuery": "Wypisz wszystkie kluczowe encje (firmy, osoby, daty) z dokumentu",

    // Sidebar / documents
    "docs.title": "Dokumenty",
    "docs.loadedCount": (v) => `${v.n} załadowanych`,
    "docs.add": "Dodaj",
    "docs.onlyPdf": "Tylko pliki PDF są obsługiwane",
    "docs.duplicate": (v) => `Plik "${v.name}" został już załadowany`,
    "docs.search": "Szukaj dokumentu...",
    "docs.dropHere": "Upuść plik tutaj",
    "docs.dragPdf": "Przeciągnij PDF",
    "docs.orClick": "lub kliknij aby wybrać",
    "docs.pagesShort": "str.",
    "docs.processing": "Przetwarzanie...",
    "docs.entities": "encji",
    "docs.relationsShort": "rel.",
    "docs.empty": "Brak dokumentów",
    "docs.emptyHint": "Przeciągnij plik PDF aby rozpocząć",
    "docs.deleteFailed": "Usuwanie nie powiodło się",
    "docs.processFailed": "Przetwarzanie nie powiodło się",
    "docs.unpin": "Odepnij dokument",
    "docs.unpinBody": "Dokument zostanie usunięty wraz z jego wektorami i fragmentem grafu wiedzy. Czat i graf zostaną zresetowane.",
    "docs.cancel": "Anuluj",
    "docs.unpinConfirm": "Odepnij",
    "docs.uploadTitle": "Upload dokumentu",
    "docs.uploadError": "Błąd uploadu",
    "docs.done": "Gotowe!",
    "docs.failed": "Niepowodzenie",
    "docs.chunks": "chunków",
    "docs.entitiesFull": "encji",
    "docs.relations": "relacji",
    "docs.processingFile": (v) => `Przetwarzanie '${v.name}'...`,

    // Graph
    "graph.title": "Graf Wiedzy",
    "graph.loading": "Ładowanie...",
    "graph.stats": (v) => `${v.nodes} węzłów • ${v.edges} relacji`,
    "graph.refresh": "Odśwież",
    "graph.resetView": "Resetuj widok",
    "graph.loadingFull": "Ładowanie grafu wiedzy...",
    "graph.retry": "Ponów próbę",
    "graph.empty": "Brak danych — załaduj dokumenty PDF",
    "graph.loadFailed": "Nie udało się załadować grafu",
    "graph.details": "Szczegóły",
    "graph.relations": (v) => `Relacje (${v.n})`,
    "graph.unknown": "Nieznany",
    "graph.type.document": "Dokument",
    "graph.type.company": "Firma",
    "graph.type.person": "Osoba",
    "graph.type.date": "Data",
    "graph.type.amount": "Kwota",
    "graph.type.contract": "Umowa",
    "graph.type.entity": "Encja",
    "graph.rel.PART_OF": "występuje w",
    "graph.rel.WORKS_FOR": "pracuje dla",
    "graph.rel.OWNS": "posiada",
    "graph.rel.ACQUIRED": "przejął",
    "graph.rel.PARTNERED_WITH": "współpracuje z",
    "graph.rel.DATED": "datowany na",
    "graph.rel.LOCATED_IN": "znajduje się w",
    "graph.rel.RELATED_TO": "powiązany z",
    "graph.rel.OBLIGATED_TO": "zobowiązany do",
    "graph.rel.LEADS": "kieruje",
    "graph.rel.fallback": "relacja",
  },
  en: {
    // Chat
    "chat.title": "GraphRAG Analysis",
    "chat.welcomeSubtitle": "Document analysis with GraphRAG — vector + graph",
    "chat.docsLoaded": (v) => `${v.n} document${v.n === 1 ? "" : "s"} loaded`,
    "chat.pagesChunks": (v) => `${v.pages} p. • ${v.chunks} chunks`,
    "chat.sources": "Sources",
    "chat.page": "p.",
    "chat.analyzing": "GraphRAG analysis...",
    "chat.errorPrefix": "Analysis error",
    "chat.unknownError": "Unknown error",
    "chat.placeholder": "Ask a question about the loaded documents...",
    "chat.qa.summarize": "Summarize document",
    "chat.qa.summarizeQuery": "Summarize the key information from this document",
    "chat.qa.risks": "Identify risks",
    "chat.qa.risksQuery": "Identify potential risks and risk clauses in the document",
    "chat.qa.amounts": "Find amounts",
    "chat.qa.amountsQuery": "List all amounts and financial values from the document",
    "chat.qa.entities": "Show entities",
    "chat.qa.entitiesQuery": "List all key entities (companies, people, dates) from the document",

    // Sidebar / documents
    "docs.title": "Documents",
    "docs.loadedCount": (v) => `${v.n} loaded`,
    "docs.add": "Add",
    "docs.onlyPdf": "Only PDF files are supported",
    "docs.duplicate": (v) => `File "${v.name}" is already loaded`,
    "docs.search": "Search documents...",
    "docs.dropHere": "Drop the file here",
    "docs.dragPdf": "Drag a PDF here",
    "docs.orClick": "or click to browse",
    "docs.pagesShort": "p.",
    "docs.processing": "Processing...",
    "docs.entities": "entities",
    "docs.relationsShort": "rel.",
    "docs.empty": "No documents",
    "docs.emptyHint": "Drop a PDF file to get started",
    "docs.deleteFailed": "Deletion failed",
    "docs.processFailed": "Processing failed",
    "docs.unpin": "Unpin document",
    "docs.unpinBody": "The document will be removed along with its vectors and its part of the knowledge graph. The chat and graph will be reset.",
    "docs.cancel": "Cancel",
    "docs.unpinConfirm": "Unpin",
    "docs.uploadTitle": "Uploading document",
    "docs.uploadError": "Upload error",
    "docs.done": "Done!",
    "docs.failed": "Failed",
    "docs.chunks": "chunks",
    "docs.entitiesFull": "entities",
    "docs.relations": "relations",
    "docs.processingFile": (v) => `Processing '${v.name}'...`,

    // Graph
    "graph.title": "Knowledge Graph",
    "graph.loading": "Loading...",
    "graph.stats": (v) => `${v.nodes} nodes • ${v.edges} relations`,
    "graph.refresh": "Refresh",
    "graph.resetView": "Reset view",
    "graph.loadingFull": "Loading knowledge graph...",
    "graph.retry": "Retry",
    "graph.empty": "No data — upload PDF documents",
    "graph.loadFailed": "Failed to load the graph",
    "graph.details": "Details",
    "graph.relations": (v) => `Relations (${v.n})`,
    "graph.unknown": "Unknown",
    "graph.type.document": "Document",
    "graph.type.company": "Company",
    "graph.type.person": "Person",
    "graph.type.date": "Date",
    "graph.type.amount": "Amount",
    "graph.type.contract": "Contract",
    "graph.type.entity": "Entity",
    "graph.rel.PART_OF": "part of",
    "graph.rel.WORKS_FOR": "works for",
    "graph.rel.OWNS": "owns",
    "graph.rel.ACQUIRED": "acquired",
    "graph.rel.PARTNERED_WITH": "partnered with",
    "graph.rel.DATED": "dated",
    "graph.rel.LOCATED_IN": "located in",
    "graph.rel.RELATED_TO": "related to",
    "graph.rel.OBLIGATED_TO": "obligated to",
    "graph.rel.LEADS": "leads",
    "graph.rel.fallback": "relation",
  },
};

interface LangContextValue {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (key: string, vars?: Vars) => string;
}

const LangContext = createContext<LangContextValue | null>(null);

const STORAGE_KEY = "omnidoc-lang";

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>("pl");

  useEffect(() => {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === "pl" || stored === "en") setLangState(stored);
  }, []);

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    window.localStorage.setItem(STORAGE_KEY, l);
  }, []);

  const t = useCallback(
    (key: string, vars?: Vars) => {
      const entry = dict[lang][key];
      if (entry === undefined) return key;
      return typeof entry === "function" ? entry(vars || {}) : entry;
    },
    [lang]
  );

  return <LangContext.Provider value={{ lang, setLang, t }}>{children}</LangContext.Provider>;
}

export function useLang(): LangContextValue {
  const ctx = useContext(LangContext);
  if (!ctx) throw new Error("useLang must be used inside <LanguageProvider>");
  return ctx;
}
