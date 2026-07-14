"use client";

import React, { useState, useCallback, useRef, useEffect } from "react";
import { Upload, FileText, Search, X, CheckCircle2, AlertCircle, Loader2, FileUp, AlertTriangle, Trash2 } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { uploadFile, getDocuments, deleteDocument, DocumentInfo, getProgress, ProgressStatus } from "@/lib/api";
import { useLang } from "@/lib/i18n";

interface DocumentFile {
  id: string;
  name: string;
  size: string;
  pages: number;
  status: "audited" | "processing" | "error";
  entities: number;
  relations: number;
  uploadedAt: string;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function mapDocumentInfo(doc: DocumentInfo): DocumentFile {
  const statusMap: Record<string, "audited" | "processing" | "error"> = {
    processed: "audited",
    processing: "processing",
    error: "error",
  };
  return {
    id: doc.document_id,
    name: doc.filename,
    size: formatFileSize(parseInt(String(doc.pages)) * 100000 || 1000000),
    pages: typeof doc.pages === "number" ? doc.pages : parseInt(String(doc.pages)) || 0,
    status: statusMap[doc.status] || "audited",
    entities: 0,
    relations: 0,
    uploadedAt: doc.uploaded_at || "unknown",
  };
}

export default function SidebarPanel() {
  const { t } = useLang();
  const [documents, setDocuments] = useState<DocumentFile[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadingFile, setUploadingFile] = useState<string>("");
  const [uploadDocId, setUploadDocId] = useState<string>("");
  const [progress, setProgress] = useState<ProgressStatus | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDoc, setConfirmDoc] = useState<DocumentFile | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const progressInterval = useRef<ReturnType<typeof setInterval> | null>(null);

  const loadDocuments = useCallback(async () => {
    try {
      const data = await getDocuments();
      setDocuments(data.documents.map(mapDocumentInfo));
    } catch {
      // Silently ignore — no docs yet is fine
    }
  }, []);

  React.useEffect(() => {
    loadDocuments();
  }, [loadDocuments]);

  // Cleanup polling on unmount
  useEffect(() => {
    return () => {
      if (progressInterval.current) {
        clearInterval(progressInterval.current);
      }
    };
  }, []);

  const pollProgress = useCallback(async (docId: string) => {
    try {
      const data = await getProgress(docId);
      setProgress(data);

      if (data.status === "done" || data.status === "error") {
        if (progressInterval.current) {
          clearInterval(progressInterval.current);
          progressInterval.current = null;
        }
        if (data.status === "done") {
          await loadDocuments();
          window.dispatchEvent(new CustomEvent("omnidoc-document-uploaded"));
          setTimeout(() => {
            setProgress(null);
            setUploadingFile("");
            setUploadDocId("");
          }, 2000);
        } else {
          setError(data.error || t("docs.processFailed"));
          setTimeout(() => {
            setProgress(null);
            setUploadingFile("");
            setUploadDocId("");
          }, 3000);
        }
      }
    } catch {
      // Silently ignore polling errors
    }
  }, [loadDocuments, t]);

  const processFile = useCallback(async (file: File) => {
    if (!file.name.toLowerCase().endsWith(".pdf")) {
      setError(t("docs.onlyPdf"));
      setTimeout(() => setError(null), 3000);
      return;
    }

    // Check for duplicate
    const existing = documents.find((d) => d.name === file.name);
    if (existing) {
      setDuplicateWarning(t("docs.duplicate", { name: file.name }));
      setTimeout(() => setDuplicateWarning(null), 4000);
      return;
    }

    setUploadingFile(file.name);

    try {
      const result = await uploadFile(file);
      setUploadDocId(result.document_id);
      setProgress({
        document_id: result.document_id,
        status: "processing",
        progress: 5,
        stage: t("docs.processingFile", { name: file.name }),
        chunks: 0,
        entities: 0,
        relations: 0,
      });

      // Start polling for progress
      if (progressInterval.current) {
        clearInterval(progressInterval.current);
      }
      progressInterval.current = setInterval(() => {
        pollProgress(result.document_id);
      }, 800);

      // Add placeholder to list
      const placeholder: DocumentFile = {
        id: result.document_id,
        name: result.filename,
        size: formatFileSize(file.size),
        pages: 0,
        status: "processing",
        entities: 0,
        relations: 0,
        uploadedAt: new Date().toISOString().split("T")[0],
      };
      setDocuments((prev) => [placeholder, ...prev]);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("docs.uploadError"));
      setUploadingFile("");
      setProgress(null);
    }
  }, [documents, pollProgress, t]);

  const handleDelete = useCallback(async (doc: DocumentFile) => {
    setConfirmDoc(null);
    setDeletingId(doc.id);
    try {
      await deleteDocument(doc.id);
      await loadDocuments();
      // let the graph and chat know their data just became stale
      window.dispatchEvent(new CustomEvent("omnidoc-document-deleted", { detail: { name: doc.name } }));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("docs.deleteFailed"));
      setTimeout(() => setError(null), 3000);
    } finally {
      setDeletingId(null);
    }
  }, [loadDocuments, t]);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) processFile(file);
  }, [processFile]);

  const handleFileSelect = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) processFile(file);
    e.target.value = "";
  }, [processFile]);

  const filteredDocs = documents.filter((doc) =>
    doc.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const auditedCount = documents.filter((d) => d.status === "audited").length;

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="panel-header justify-between">
        <div>
          <h2 className="panel-header-title">{t("docs.title")}</h2>
          <p className="panel-header-subtitle">{t("docs.loadedCount", { n: auditedCount })}</p>
        </div>
        <button
          className="btn-primary"
          onClick={() => fileInputRef.current?.click()}
        >
          <Upload className="w-4 h-4" />
          {t("docs.add")}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf"
          className="hidden"
          onChange={handleFileSelect}
        />
      </div>

      {/* Error toast */}
      <AnimatePresence>
        {error && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="mx-5 mt-2 px-3 py-2 text-xs font-medium rounded"
            style={{ background: "#c45a5a18", color: "#c45a5a", border: "1px solid #c45a5a30" }}
          >
            {error}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Duplicate warning */}
      <AnimatePresence>
        {duplicateWarning && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="mx-5 mt-2 px-3 py-2 text-xs font-medium rounded flex items-center gap-2"
            style={{ background: "#e0a03018", color: "#e0a030", border: "1px solid #e0a03030" }}
          >
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{duplicateWarning}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Search */}
      <div style={{ padding: "12px 20px", borderBottom: "1px solid var(--border)" }}>
        <div className="relative">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <input
            className="input-field pl-10 pr-9"
            placeholder={t("docs.search")}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery("")}
              className="absolute right-3.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Drop Zone */}
      <div style={{ padding: "12px 20px" }}>
        <div
          className={`drop-zone p-5 text-center ${isDragging ? "active" : ""}`}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
        >
          <AnimatePresence mode="wait">
            {isDragging ? (
              <motion.div
                key="drop"
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
                className="flex flex-col items-center gap-2.5"
              >
                <div className="w-12 h-12 flex items-center justify-center" style={{ background: "#00e0b018" }}>
                  <Upload className="w-5 h-5" style={{ color: "#00e0b0" }} />
                </div>
                <p className="text-sm font-medium" style={{ color: "#00e0b0" }}>{t("docs.dropHere")}</p>
              </motion.div>
            ) : (
              <motion.div
                key="upload"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="flex flex-col items-center gap-2.5"
              >
                <div className="w-12 h-12 flex items-center justify-center" style={{ background: "#1e1e1c" }}>
                  <Upload className="w-5 h-5" style={{ color: "#7a7870" }} />
                </div>
                <div>
                  <p className="text-sm font-medium" style={{ color: "#edece8cc" }}>
                    {t("docs.dragPdf")}
                  </p>
                  <p className="text-xs" style={{ color: "#7a7870" }}>
                    {t("docs.orClick")}
                  </p>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Document List */}
      <div className="flex-1 overflow-y-auto" style={{ padding: "10px 20px" }}>
        <div className="space-y-2">
          {filteredDocs.map((doc, i) => (
            <motion.div
              key={doc.id}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.03 }}
              className="doc-item"
            >
              <div style={{ padding: "12px 14px" }}>
                <div className="flex items-start gap-3.5">
                  <div className="w-9 h-9 flex items-center justify-center shrink-0" style={{ background: "#00e0b012" }}>
                    {doc.status === "processing" ? (
                      <Loader2 className="w-4.5 h-4.5" style={{ color: "#00e0b0", animation: "spin 1s linear infinite" }} />
                    ) : (
                      <FileText className="w-4.5 h-4.5" style={{ color: "#00e0b0" }} />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium truncate" style={{ color: "#edece8" }}>
                      {doc.name}
                    </p>
                    <div className="flex items-center gap-2 mt-1.5">
                      <span className="text-xs" style={{ color: "#7a7870" }}>{doc.size}</span>
                      <span className="text-xs" style={{ color: "#3e3e3a" }}>•</span>
                      <span className="text-xs" style={{ color: "#7a7870" }}>
                        {doc.pages > 0 ? `${doc.pages} ${t("docs.pagesShort")}` : doc.status === "processing" ? t("docs.processing") : "—"}
                      </span>
                    </div>
                  </div>
                  <div className="shrink-0 flex items-center gap-1.5">
                    <span className={`status-badge status-${doc.status}`}>
                      {doc.status === "audited" && <CheckCircle2 className="w-3.5 h-3.5" />}
                      {doc.status === "processing" && <Loader2 className="w-3.5 h-3.5" style={{ animation: "spin 1s linear infinite" }} />}
                      {doc.status === "error" && <AlertCircle className="w-3.5 h-3.5" />}
                      {doc.status === "audited" ? "OK" : doc.status === "processing" ? "..." : "ERR"}
                    </span>
                    {doc.status !== "processing" && (
                      <button
                        className="btn-icon !w-7 !h-7"
                        title={t("docs.unpin")}
                        onClick={() => setConfirmDoc(doc)}
                        disabled={deletingId === doc.id}
                      >
                        {deletingId === doc.id ? (
                          <Loader2 className="w-3.5 h-3.5" style={{ color: "#c45a5a", animation: "spin 1s linear infinite" }} />
                        ) : (
                          <Trash2 className="w-3.5 h-3.5" style={{ color: "#c45a5a" }} />
                        )}
                      </button>
                    )}
                  </div>
                </div>

                {doc.status === "audited" && (
                  <div className="flex items-center gap-4 mt-3 pt-3" style={{ borderTop: "1px solid var(--border)" }}>
                    <div className="flex items-center gap-2">
                      <div className="w-1.5 h-1.5" style={{ background: "#6a8aaa" }} />
                      <span className="text-xs" style={{ color: "#7a7870" }}>
                        {doc.entities} {t("docs.entities")}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="w-1.5 h-1.5" style={{ background: "#00e0b0" }} />
                      <span className="text-xs" style={{ color: "#7a7870" }}>
                        {doc.relations} {t("docs.relationsShort")}
                      </span>
                    </div>
                    <div className="flex-1" />
                    <span className="text-xs font-mono" style={{ color: "#5a5a56" }}>
                      {doc.uploadedAt}
                    </span>
                  </div>
                )}
              </div>
            </motion.div>
          ))}
        </div>

        {filteredDocs.length === 0 && (
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <FileText className="w-8 h-8 mb-2" style={{ color: "#3e3e3a" }} />
            <p className="text-sm" style={{ color: "#7a7870" }}>{t("docs.empty")}</p>
            <p className="text-xs mt-1" style={{ color: "#5a5a56" }}>
              {t("docs.emptyHint")}
            </p>
          </div>
        )}
      </div>

      {/* Delete Confirm Modal */}
      <AnimatePresence>
        {confirmDoc && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[100] flex items-center justify-center"
            style={{ background: "rgba(0,0,0,0.6)" }}
            onClick={() => setConfirmDoc(null)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="w-[420px] rounded-xl p-6"
              style={{ background: "var(--card)", border: "1px solid var(--border)" }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex justify-center mb-5">
                <div className="w-16 h-16 flex items-center justify-center rounded-full" style={{ background: "#c45a5a18" }}>
                  <Trash2 className="w-8 h-8" style={{ color: "#c45a5a" }} />
                </div>
              </div>

              <h3 className="text-center text-lg font-semibold mb-1" style={{ color: "#edece8" }}>
                {t("docs.unpin")}
              </h3>
              <p className="text-center text-xs truncate mb-4" style={{ color: "#7a7870" }}>
                {confirmDoc.name}
              </p>

              <div className="rounded-lg p-3 mb-5" style={{ background: "#1e1e1c" }}>
                <p className="text-xs" style={{ color: "#c8c6c1" }}>
                  {t("docs.unpinBody")}
                </p>
              </div>

              <div className="flex gap-2.5">
                <button
                  className="flex-1 py-2.5 text-sm font-medium rounded-md"
                  style={{ background: "#1e1e1c", color: "#c8c6c1", border: "1px solid var(--border)" }}
                  onClick={() => setConfirmDoc(null)}
                >
                  {t("docs.cancel")}
                </button>
                <button
                  className="flex-1 py-2.5 text-sm font-medium rounded-md"
                  style={{ background: "#c45a5a", color: "#fff" }}
                  onClick={() => handleDelete(confirmDoc)}
                >
                  {t("docs.unpinConfirm")}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Upload Progress Modal */}
      <AnimatePresence>
        {progress && (
          <motion.div
            key={uploadDocId}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[100] flex items-center justify-center"
            style={{ background: "rgba(0,0,0,0.6)" }}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="w-[420px] rounded-xl p-6"
              style={{ background: "var(--card)", border: "1px solid var(--border)" }}
            >
              {/* Icon */}
              <div className="flex justify-center mb-5">
                <div className="w-16 h-16 flex items-center justify-center rounded-full" style={{ background: progress.status === "error" ? "#c45a5a18" : "#00e0b018" }}>
                  {progress.status === "error" ? (
                    <AlertCircle className="w-8 h-8" style={{ color: "#c45a5a" }} />
                  ) : (
                    <FileUp className="w-8 h-8" style={{ color: "#00e0b0" }} />
                  )}
                </div>
              </div>

              {/* Title */}
              <h3 className="text-center text-lg font-semibold mb-1" style={{ color: "#edece8" }}>
                {progress.status === "error" ? t("docs.uploadError") : t("docs.uploadTitle")}
              </h3>
              <p className="text-center text-xs truncate mb-5" style={{ color: "#7a7870" }}>
                {uploadingFile}
              </p>

              {/* Progress Bar */}
              <div className="mb-4">
                <div className="flex justify-between items-center mb-2">
                  <span className="text-xs font-mono font-bold" style={{ color: "#00e0b0" }}>
                    {progress.progress}%
                  </span>
                  {progress.status === "done" && (
                    <span className="text-xs" style={{ color: "#00e0b0" }}>{t("docs.done")}</span>
                  )}
                  {progress.status === "error" && (
                    <span className="text-xs" style={{ color: "#c45a5a" }}>{t("docs.failed")}</span>
                  )}
                </div>
                <div className="h-2 rounded-full overflow-hidden" style={{ background: "#1e1e1c" }}>
                  <motion.div
                    className="h-full rounded-full"
                    style={{
                      background: progress.status === "error"
                        ? "linear-gradient(90deg, #c45a5a, #e06060)"
                        : "linear-gradient(90deg, #00a87a, #00e0b0)",
                    }}
                    initial={{ width: 0 }}
                    animate={{ width: `${progress.progress}%` }}
                    transition={{ duration: 0.3, ease: "easeOut" }}
                  />
                </div>
              </div>

              {/* Stage info */}
              <div className="rounded-lg p-3 mb-4" style={{ background: "#1e1e1c" }}>
                <p className="text-xs font-medium" style={{ color: "#edece8" }}>
                  {progress.stage}
                </p>
              </div>

              {/* Stats */}
              {progress.status === "done" && (
                <div className="flex justify-center gap-6">
                  <div className="text-center">
                    <p className="text-lg font-bold" style={{ color: "#6a8aaa" }}>{progress.chunks}</p>
                    <p className="text-xs" style={{ color: "#7a7870" }}>{t("docs.chunks")}</p>
                  </div>
                  <div className="text-center">
                    <p className="text-lg font-bold" style={{ color: "#6a8aaa" }}>{progress.entities}</p>
                    <p className="text-xs" style={{ color: "#7a7870" }}>{t("docs.entitiesFull")}</p>
                  </div>
                  <div className="text-center">
                    <p className="text-lg font-bold" style={{ color: "#00e0b0" }}>{progress.relations}</p>
                    <p className="text-xs" style={{ color: "#7a7870" }}>{t("docs.relations")}</p>
                  </div>
                </div>
              )}

              {/* Error detail */}
              {progress.status === "error" && progress.error && (
                <p className="text-xs mt-3" style={{ color: "#c45a5a" }}>{progress.error}</p>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
