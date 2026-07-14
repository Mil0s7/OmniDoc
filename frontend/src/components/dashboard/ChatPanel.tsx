"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import {
  Send,
  Bot,
  User,
  FileText,
  AlertTriangle,
  DollarSign,
  Copy,
  Check,
  Loader2,
  Search,
  Brain,
  Network,
  ChevronDown,
  ChevronRight,
  Sparkles,
  Database,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { queryDocuments, getDocuments, InsightCard, SourceReference, QueryResponse } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { LanguageToggle } from "@/components/ui/language-toggle";

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: string;
  sources?: SourceReference[];
  insights?: InsightCard[];
  queryType?: string;
  processingTime?: number;
}

interface DocumentSummary {
  name: string;
  pages: number;
  chunks: number;
}

export default function ChatPanel() {
  const { lang, t } = useLang();
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamedContent, setStreammedContent] = useState("");
  const [showStreaming, setShowStreaming] = useState(false);
  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [showDocList, setShowDocList] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const scrollToBottom = useCallback(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [messages, streamedContent, showStreaming, scrollToBottom]);

  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
      textareaRef.current.style.height = Math.min(textareaRef.current.scrollHeight, 160) + "px";
    }
  }, [input]);

  const loadDocuments = useCallback(async () => {
    try {
      const data = await getDocuments();
      setDocuments(data.documents.map((d) => ({
        name: d.filename,
        pages: parseInt(String(d.pages)) || 0,
        chunks: d.chunks || 0,
      })));
    } catch {
      // backend not up yet — the doc list is only informational
    }
  }, []);

  useEffect(() => {
    loadDocuments();
  }, [loadDocuments]);

  // A deleted document invalidates previous answers — reset the conversation;
  // an upload only extends the corpus, so just refresh the doc list
  useEffect(() => {
    const onDeleted = () => {
      setMessages([]);
      loadDocuments();
    };
    const onUploaded = () => loadDocuments();
    window.addEventListener("omnidoc-document-deleted", onDeleted);
    window.addEventListener("omnidoc-document-uploaded", onUploaded);
    return () => {
      window.removeEventListener("omnidoc-document-deleted", onDeleted);
      window.removeEventListener("omnidoc-document-uploaded", onUploaded);
    };
  }, [loadDocuments]);

  const handleSend = async () => {
    if (!input.trim() || isStreaming) return;

    const userMessage: Message = {
      id: Date.now().toString(),
      role: "user",
      content: input.trim(),
      timestamp: new Date().toLocaleTimeString(lang === "pl" ? "pl-PL" : "en-US", { hour: "2-digit", minute: "2-digit" }),
    };

    setMessages(prev => [...prev, userMessage]);
    setInput("");
    setIsStreaming(true);
    setShowStreaming(true);
    setStreammedContent("");

    const streamingId = (Date.now() + 1).toString();

    try {
      const response = await queryDocuments(input.trim(), 10);
      const assistantMessage: Message = {
        id: streamingId,
        role: "assistant",
        content: response.answer,
        timestamp: new Date().toLocaleTimeString(lang === "pl" ? "pl-PL" : "en-US", { hour: "2-digit", minute: "2-digit" }),
        insights: response.insights,
        sources: response.sources,
        processingTime: response.processing_time_ms,
      };
      setMessages(prev => [...prev, assistantMessage]);
      setShowStreaming(false);
      setStreammedContent("");
    } catch (err) {
      const assistantMessage: Message = {
        id: streamingId,
        role: "assistant",
        content: `⚠️ ${t("chat.errorPrefix")}: ${err instanceof Error ? err.message : t("chat.unknownError")}`,
        timestamp: new Date().toLocaleTimeString(lang === "pl" ? "pl-PL" : "en-US", { hour: "2-digit", minute: "2-digit" }),
      };
      setMessages(prev => [...prev, assistantMessage]);
      setShowStreaming(false);
      setStreammedContent("");
    }

    setIsStreaming(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const quickActions = [
    { icon: <Brain className="w-4 h-4" />, label: t("chat.qa.summarize"), query: t("chat.qa.summarizeQuery") },
    { icon: <AlertTriangle className="w-4 h-4" />, label: t("chat.qa.risks"), query: t("chat.qa.risksQuery") },
    { icon: <DollarSign className="w-4 h-4" />, label: t("chat.qa.amounts"), query: t("chat.qa.amountsQuery") },
    { icon: <Network className="w-4 h-4" />, label: t("chat.qa.entities"), query: t("chat.qa.entitiesQuery") },
  ];

  const renderInsightCard = (insight: InsightCard) => {
    const typeConfig: Record<string, { icon: React.ReactNode; color: string; bg: string }> = {
      risk: { icon: <AlertTriangle className="w-3.5 h-3.5" />, color: "#c45a5a", bg: "#c45a5a15" },
      amount: { icon: <DollarSign className="w-3.5 h-3.5" />, color: "#c4a35a", bg: "#c4a35a15" },
      keyPoint: { icon: <Sparkles className="w-3.5 h-3.5" />, color: "#00e0b0", bg: "#00e0b015" },
      date: { icon: <Database className="w-3.5 h-3.5" />, color: "#5a9a6a", bg: "#5a9a6a15" },
      entity: { icon: <Network className="w-3.5 h-3.5" />, color: "#6a8aaa", bg: "#6a8aaa15" },
    };
    const config = typeConfig[insight.type] || typeConfig.keyPoint;

    return (
      <motion.div
        key={`${insight.type}-${insight.title}`}
        initial={{ opacity: 0, x: -10 }}
        animate={{ opacity: 1, x: 0 }}
        className="p-3 rounded-lg"
        style={{ background: config.bg, border: `1px solid ${config.color}20` }}
      >
        <div className="flex items-center gap-2 mb-1">
          <span style={{ color: config.color }}>{config.icon}</span>
          <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: config.color }}>
            {insight.title}
          </span>
          {insight.confidence > 0 && (
            <span className="text-[9px] font-mono ml-auto" style={{ color: "#5a5a56" }}>
              {(insight.confidence * 100).toFixed(0)}%
            </span>
          )}
        </div>
        <p className="text-sm leading-relaxed" style={{ color: "#c8c6c1" }}>
          {insight.content}
        </p>
      </motion.div>
    );
  };

  const renderSourceRef = (source: SourceReference, index: number, msgId: string) => (
    <motion.div
      key={index}
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.05 }}
      className="source-ref group flex items-center gap-2.5 px-3 py-2 rounded-md hover:bg-white/5 transition-colors"
    >
      <FileText className="w-3.5 h-3.5 shrink-0" style={{ color: "#5a9a6a" }} />
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium truncate" style={{ color: "#c8c6c1" }}>
          {source.filename}
        </p>
        <div className="flex items-center gap-2 mt-0.5">
          {source.page && (
            <span className="text-[10px] font-mono" style={{ color: "#5a5a56" }}>
              {t("chat.page")} {source.page}
            </span>
          )}
          <span className="text-[10px] font-mono" style={{ color: "#3e3e3a" }}>•</span>
          <span className="text-[10px] font-mono" style={{ color: "#5a5a56" }}>
            similarity: {source.score.toFixed(2)}
          </span>
        </div>
      </div>
      <button
        className="opacity-0 group-hover:opacity-100 transition-opacity shrink-0"
        onClick={(e) => {
          e.stopPropagation();
          copyToClipboard(source.snippet, `${msgId}-${index}`);
        }}
      >
        {copiedId === `${msgId}-${index}` ? (
          <Check className="w-3 h-3" style={{ color: "#5a9a6a" }} />
        ) : (
          <Copy className="w-3 h-3" style={{ color: "#5a5a56" }} />
        )}
      </button>
    </motion.div>
  );

  const renderMessageContent = (content: string) => {
    return content.split("\n").map((line, i) => {
      if (line.trim() === "") return <div key={i} className="h-2" />;

      if (line.startsWith("**") && line.endsWith("**")) {
        return (
          <p key={i} className="text-sm font-bold mt-2 mb-1" style={{ color: "#edece8" }}>
            {line.replace(/\*\*/g, "")}
          </p>
        );
      }

      if (line.startsWith("**") && line.includes("**")) {
        const parts = line.split(/\*\*(.*?)\*\*/g);
        return (
          <p key={i} className="text-sm leading-relaxed">
            {parts.map((part, j) =>
              j % 2 === 1 ? (
                <strong key={`${i}-${j}`} style={{ color: "#00e0b0" }}>
                  {part}
                </strong>
              ) : (
                <span key={`${i}-${j}`}>{part}</span>
              )
            )}
          </p>
        );
      }

      if (line.startsWith("•") || line.startsWith("-")) {
        return (
          <div key={i} className="flex items-start gap-2 py-0.5">
            <span className="mt-1.5 shrink-0" style={{ color: "#00e0b0" }}>•</span>
            <span className="text-sm leading-relaxed">{line.slice(1).trim()}</span>
          </div>
        );
      }

      if (line.match(/^\d+\./)) {
        return (
          <div key={i} className="flex items-start gap-2 py-0.5">
            <span className="shrink-0 font-mono text-xs" style={{ color: "#5a5a56" }}>
              {line.split(".")[0]}.
            </span>
            <span className="text-sm leading-relaxed">{line.replace(/^\d+\.\s*/, "")}</span>
          </div>
        );
      }

      return (
        <p key={i} className="text-sm leading-relaxed">
          {line}
        </p>
      );
    });
  };

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="panel-header">
        <div className="flex items-center gap-3 w-full">
          <div className="w-8 h-8 flex items-center justify-center shrink-0 rounded-md" style={{ background: "#00e0b018" }}>
            <Bot className="w-4 h-4" style={{ color: "#00e0b0" }} />
          </div>
          <div className="flex-1 min-w-0">
            <h2 className="panel-header-title">{t("chat.title")}</h2>
            <div className="flex items-center gap-2">
              <div className="w-1.5 h-1.5 rounded-full" style={{ background: "#5a9a6a" }} />
              <span className="panel-header-subtitle">Local LLM • Vector + Graph</span>
            </div>
          </div>
          <LanguageToggle />
        </div>
      </div>

      {/* Messages */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto">
        <div className="space-y-4 p-4">
          {/* Welcome */}
          {messages.length === 0 && (
            <div className="space-y-4">
              <div className="text-center py-6">
                <div className="w-12 h-12 mx-auto mb-3 flex items-center justify-center rounded-xl" style={{ background: "#00e0b010" }}>
                  <Brain className="w-6 h-6" style={{ color: "#00e0b0" }} />
                </div>
                <h3 className="text-base font-bold mb-1" style={{ color: "#edece8" }}>
                  OmniDoc Intelligence
                </h3>
                <p className="text-xs" style={{ color: "#7a7870" }}>
                  {t("chat.welcomeSubtitle")}
                </p>
              </div>

              {/* Document list */}
              {documents.length > 0 && (
                <div className="mx-auto max-w-md">
                  <button
                    onClick={() => setShowDocList(!showDocList)}
                    className="w-full flex items-center gap-2 px-3 py-2.5 rounded-lg"
                    style={{ background: "rgba(255,255,255,0.03)", border: "1px solid var(--border)" }}
                  >
                    <FileText className="w-4 h-4 shrink-0" style={{ color: "#5a9a6a" }} />
                    <span className="text-sm flex-1 text-left" style={{ color: "#c8c6c1" }}>
                      {t("chat.docsLoaded", { n: documents.length })}
                    </span>
                    {showDocList ? <ChevronDown className="w-4 h-4" style={{ color: "#5a5a56" }} /> : <ChevronRight className="w-4 h-4" style={{ color: "#5a5a56" }} />}
                  </button>
                  <AnimatePresence>
                    {showDocList && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: "auto" }}
                        exit={{ opacity: 0, height: 0 }}
                        className="overflow-hidden"
                      >
                        <div className="mt-1 space-y-1">
                          {documents.map((doc, i) => (
                            <motion.div
                              key={i}
                              initial={{ opacity: 0, x: -10 }}
                              animate={{ opacity: 1, x: 0 }}
                              transition={{ delay: i * 0.05 }}
                              className="flex items-center gap-2 px-3 py-2 rounded"
                              style={{ background: "rgba(255,255,255,0.02)" }}
                            >
                              <FileText className="w-3.5 h-3.5 shrink-0" style={{ color: "#5a5a56" }} />
                              <div className="min-w-0 flex-1">
                                <p className="text-xs font-medium truncate" style={{ color: "#c8c6c1" }}>{doc.name}</p>
                                <p className="text-[10px] font-mono" style={{ color: "#5a5a56" }}>{t("chat.pagesChunks", { pages: doc.pages, chunks: doc.chunks })}</p>
                              </div>
                            </motion.div>
                          ))}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              )}

              {/* Quick actions */}
              <div className="mx-auto max-w-md grid grid-cols-2 gap-2">
                {quickActions.map((action, i) => (
                  <button
                    key={i}
                    onClick={() => {
                      setInput(action.query);
                      textareaRef.current?.focus();
                    }}
                    disabled={isStreaming}
                    className="flex items-center gap-2 px-3 py-2.5 rounded-lg text-left transition-all hover:scale-[1.02]"
                    style={{
                      background: "rgba(255,255,255,0.03)",
                      border: "1px solid var(--border)",
                      color: "#c8c6c1",
                    }}
                  >
                    <span style={{ color: "#00e0b0" }}>{action.icon}</span>
                    <span className="text-xs font-medium">{action.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Messages */}
          {messages.map((msg) => (
            <motion.div
              key={msg.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2 }}
              className={`flex gap-3 ${msg.role === "user" ? "justify-end" : "justify-start"}`}
            >
              {msg.role === "assistant" && (
                <div className="w-7 h-7 flex items-center justify-center shrink-0 mt-1 rounded-md" style={{ background: "#00e0b015" }}>
                  <Bot className="w-3.5 h-3.5" style={{ color: "#00e0b0" }} />
                </div>
              )}
              <div className={`max-w-[80%] ${msg.role === "user" ? "items-end" : "items-start"}`}>
                <div
                  className="rounded-xl px-4 py-3"
                  style={{
                    background: msg.role === "user" ? "var(--primary)" : "rgba(255,255,255,0.04)",
                    border: msg.role === "user" ? "none" : "1px solid var(--border)",
                  }}
                >
                  {msg.role === "assistant" ? (
                    <div className="space-y-3">
                      {/* Answer */}
                      <div className="text-sm leading-relaxed" style={{ color: "#edece8" }}>
                        {renderMessageContent(msg.content)}
                      </div>

                      {/* Insights */}
                      {msg.insights && msg.insights.length > 0 && (
                        <div className="space-y-2 pt-2" style={{ borderTop: "1px solid var(--border)" }}>
                          {msg.insights.map(renderInsightCard)}
                        </div>
                      )}

                      {/* Sources */}
                      {msg.sources && msg.sources.length > 0 && (
                        <div className="pt-2" style={{ borderTop: "1px solid var(--border)" }}>
                          <div className="flex items-center gap-1.5 mb-2">
                            <Search className="w-3 h-3" style={{ color: "#5a5a56" }} />
                            <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: "#5a5a56" }}>
                              {t("chat.sources")} ({msg.sources.length})
                            </span>
                          </div>
                          <div className="space-y-1">
                            {msg.sources.map((source, j) => renderSourceRef(source, j, msg.id))}
                          </div>
                        </div>
                      )}

                      {/* Meta */}
                      <div className="flex items-center gap-3 pt-1.5">
                        <span className="text-[10px] font-mono" style={{ color: "#5a5a56" }}>
                          {msg.timestamp}
                        </span>
                        {msg.processingTime && (
                          <>
                            <span className="text-[10px]" style={{ color: "#3e3e3a" }}>•</span>
                            <span className="text-[10px] font-mono" style={{ color: "#5a9a6a" }}>
                              {msg.processingTime}ms
                            </span>
                          </>
                        )}
                        <button
                          className="ml-auto opacity-0 hover:opacity-100 transition-opacity"
                          onClick={() => copyToClipboard(msg.content, msg.id)}
                        >
                          {copiedId === msg.id ? (
                            <Check className="w-3.5 h-3.5" style={{ color: "#5a9a6a" }} />
                          ) : (
                            <Copy className="w-3.5 h-3.5" style={{ color: "#5a5a56" }} />
                          )}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <p className="text-sm leading-relaxed">{msg.content}</p>
                      <div className="flex items-center justify-end mt-1.5">
                        <span className="text-[10px] font-mono" style={{ color: "rgba(255,255,255,0.4)" }}>
                          {msg.timestamp}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              </div>
              {msg.role === "user" && (
                <div className="w-7 h-7 flex items-center justify-center shrink-0 mt-1 rounded-md" style={{ background: "rgba(255,255,255,0.08)" }}>
                  <User className="w-3.5 h-3.5" style={{ color: "#7a7870" }} />
                </div>
              )}
            </motion.div>
          ))}

          {/* Streaming */}
          <AnimatePresence>
            {showStreaming && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                className="flex gap-3"
              >
                <div className="w-7 h-7 flex items-center justify-center shrink-0 mt-1 rounded-md" style={{ background: "#00e0b015" }}>
                  <Bot className="w-3.5 h-3.5" style={{ color: "#00e0b0" }} />
                </div>
                <div className="max-w-[80%] rounded-xl px-4 py-3" style={{ background: "rgba(255,255,255,0.04)", border: "1px solid var(--border)" }}>
                  {streamedContent ? (
                    <div className="text-sm leading-relaxed" style={{ color: "#edece8" }}>
                      {renderMessageContent(streamedContent)}
                    </div>
                  ) : (
                    <div className="flex items-center gap-2.5 py-1">
                      <Loader2 className="w-4 h-4" style={{ color: "#00e0b0", animation: "spin 1s linear infinite" }} />
                      <span className="text-xs" style={{ color: "#7a7870" }}>
                        {t("chat.analyzing")}
                      </span>
                    </div>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Input */}
      <div style={{ padding: "12px 16px 16px" }}>
        <div className="relative" style={{ border: "1px solid var(--border)", borderRadius: "var(--radius-md)", background: "rgba(255,255,255,0.02)" }}>
          <textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={t("chat.placeholder")}
            className="w-full bg-transparent border-0 resize-none text-sm placeholder:text-muted-foreground pr-20"
            style={{
              minHeight: "44px",
              maxHeight: "160px",
              padding: "12px 14px",
              outline: "none",
              color: "#edece8",
              fontFamily: "inherit",
              lineHeight: 1.5,
            }}
            rows={1}
          />
          <div className="absolute right-2 bottom-2">
            <button
              onClick={handleSend}
              disabled={!input.trim() || isStreaming}
              className="btn-primary !w-9 !h-9 !p-0 flex items-center justify-center rounded-md"
              style={{
                background: input.trim() && !isStreaming ? "var(--primary)" : "var(--muted)",
                color: input.trim() && !isStreaming ? "var(--primary-foreground)" : "var(--muted-foreground)",
                opacity: input.trim() && !isStreaming ? 1 : 0.5,
              }}
            >
              {isStreaming ? (
                <Loader2 className="w-4 h-4" style={{ animation: "spin 1s linear infinite" }} />
              ) : (
                <Send className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>
        <p className="text-[10px] text-center mt-2 font-mono" style={{ color: "#3e3e3a" }}>
          GraphRAG • Local LLM • Vector + Neo4j Graph
        </p>
      </div>
    </div>
  );
}
