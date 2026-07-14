"use client";

import React, { useRef, useEffect, useState, useCallback } from "react";
import {
  Network,
  ZoomIn,
  ZoomOut,
  Maximize,
  Loader2,
  AlertCircle,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { getGraphData } from "@/lib/api";
import { useLang, type Lang } from "@/lib/i18n";

interface GraphNode {
  id: string;
  label: string;
  type: "document" | "company" | "person" | "date" | "amount" | "contract" | "entity";
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  color: string;
}

interface GraphEdge {
  source: string;
  target: string;
  label: string;
  color: string;
}

const nodeColors: Record<string, string> = {
  document: "#6a8aaa",
  company: "#00e0b0",
  person: "#b89a4a",
  date: "#5a9a6a",
  amount: "#c45a5a",
  contract: "#6a8aaa",
  entity: "#8a7aaa",
};

// DB keeps relationship types as a fixed English enum (stable for the LLM
// extraction prompt); the UI language is applied only at display time
const relationLabelsPL: Record<string, string> = {
  PART_OF: "występuje w",
  WORKS_FOR: "pracuje dla",
  OWNS: "posiada",
  ACQUIRED: "przejął",
  PARTNERED_WITH: "współpracuje z",
  DATED: "datowany na",
  LOCATED_IN: "znajduje się w",
  RELATED_TO: "powiązany z",
  OBLIGATED_TO: "zobowiązany do",
  LEADS: "kieruje",
};

function mapRelationLabel(type: string | undefined, lang: Lang): string {
  if (!type) return lang === "pl" ? "relacja" : "relation";
  if (lang === "pl" && relationLabelsPL[type]) return relationLabelsPL[type];
  return type.replace(/_/g, " ").toLowerCase();
}

function mapNodeType(type?: string): GraphNode["type"] {
  if (!type) return "entity";
  const lower = type.toLowerCase();
  if (lower.includes("document") || lower.includes("umowa")) return "document";
  if (lower.includes("company") || lower.includes("firma")) return "company";
  if (lower.includes("person") || lower.includes("osoba")) return "person";
  if (lower.includes("date") || lower.includes("data")) return "date";
  if (lower.includes("amount") || lower.includes("kwota")) return "amount";
  if (lower.includes("contract") || lower.includes("umowa")) return "contract";
  return "entity";
}

function getNodeColor(type: string): string {
  return nodeColors[mapNodeType(type)] || nodeColors.entity;
}

export default function GraphPanel() {
  const { lang, t } = useLang();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const animationRef = useRef<number>(0);
  const [nodes, setNodes] = useState<GraphNode[]>([]);
  const [edges, setEdges] = useState<GraphEdge[]>([]);
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null);
  const [panelPos, setPanelPos] = useState<{ x: number; y: number } | null>(null);
  const [hoveredNode, setHoveredNode] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const isDraggingCanvas = useRef(false);
  const draggedNode = useRef<GraphNode | null>(null);
  // distinguishes click (open details) from drag (move node)
  const dragMoved = useRef(false);
  const downScreenPos = useRef({ x: 0, y: 0 });
  const lastMousePos = useRef({ x: 0, y: 0 });
  const nodesRef = useRef<GraphNode[]>([]);
  const edgesRef = useRef<GraphEdge[]>([]);
  const zoomRef = useRef(1);
  const offsetRef = useRef({ x: 0, y: 0 });
  // Simulation "temperature": forces are scaled by it and it decays each tick,
  // so the layout settles instead of jittering forever; reheated on drag/reload
  const alphaRef = useRef(1);

  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);

  useEffect(() => {
    offsetRef.current = offset;
  }, [offset]);

  useEffect(() => {
    nodesRef.current = nodes;
  }, [nodes]);

  useEffect(() => {
    edgesRef.current = edges;
  }, [edges]);

  useEffect(() => {
    getGraphData()
      .then((data) => {
        const nodeMap = new Map<string, GraphNode>();

        data.nodes.forEach((n) => {
          // n.label is the Neo4j node label ("Entity"/"Document") — the real
          // name lives in properties; fall back to the label only when needed
          const label = n.properties?.name || n.properties?.filename || n.label || "—";
          const rawType = (n.properties?.type as string | undefined) || n.label;
          const type = mapNodeType(rawType);
          const color = getNodeColor(rawType || "");

          if (!nodeMap.has(String(n.uuid || n.id))) {
            nodeMap.set(String(n.uuid || n.id), {
              id: String(n.uuid || n.id),
              label: String(label),
              type,
              x: 300 + Math.random() * 200 - 100,
              y: 200 + Math.random() * 100 - 50,
              vx: 0,
              vy: 0,
              radius: type === "document" || type === "company" ? 28 : 20,
              color,
            });
          }
        });

        const mappedNodes = Array.from(nodeMap.values());
        const mappedEdges: GraphEdge[] = data.relationships.map((r) => ({
          source: String(r.source),
          target: String(r.target),
          label: r.type || "",
          color: nodeColors[mapNodeType(r.type)] || "#6a8aaa",
        }));

        setNodes(mappedNodes);
        setEdges(mappedEdges);
        alphaRef.current = 1;
        setLoading(false);
      })
      .catch((err) => {
        console.error("Failed to load graph data:", err);
        setError(err.message || t("graph.loadFailed"));
        setLoading(false);
      });
  }, []);

  const simulate = useCallback(() => {
    const alpha = alphaRef.current;
    if (alpha < 0.02) return;
    alphaRef.current = alpha * 0.99;

    const nodes = nodesRef.current;
    const edges = edgesRef.current;
    const damping = 0.85;
    const repulsion = 10000 * alpha;
    const attraction = 0.004 * alpha;
    const centerGravity = 0.002 * alpha;
    const centerX = 400;
    const centerY = 220;

    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const dx = nodes[j].x - nodes[i].x;
        const dy = nodes[j].y - nodes[i].y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;
        const force = repulsion / (dist * dist);
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;
        nodes[i].vx -= fx;
        nodes[i].vy -= fy;
        nodes[j].vx += fx;
        nodes[j].vy += fy;
      }
    }

    for (const edge of edges) {
      const source = nodes.find((n) => n.id === edge.source);
      const target = nodes.find((n) => n.id === edge.target);
      if (!source || !target) continue;
      const dx = target.x - source.x;
      const dy = target.y - source.y;
      const dist = Math.sqrt(dx * dx + dy * dy) || 1;
      const force = dist * attraction;
      const fx = (dx / dist) * force;
      const fy = (dy / dist) * force;
      source.vx += fx;
      source.vy += fy;
      target.vx -= fx;
      target.vy -= fy;
    }

    for (const node of nodes) {
      if (node === draggedNode.current) continue;
      node.vx += (centerX - node.x) * centerGravity;
      node.vy += (centerY - node.y) * centerGravity;
      node.vx *= damping;
      node.vy *= damping;
      node.x += node.vx;
      node.y += node.vy;

      node.x = Math.max(node.radius, Math.min(800 - node.radius, node.x));
      node.y = Math.max(node.radius, Math.min(440 - node.radius, node.y));
    }
  }, []);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);

    const w = rect.width;
    const h = rect.height;

    ctx.clearRect(0, 0, w, h);

    ctx.strokeStyle = "rgba(255,255,255,0.025)";
    ctx.lineWidth = 1;
    for (let x = 0; x < w; x += 24) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 0; y < h; y += 24) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    ctx.save();
    ctx.translate(w / 2 + offset.x, h / 2 + offset.y);
    ctx.scale(zoom, zoom);
    ctx.translate(-w / 2, -h / 2);

    const currentNodes = nodesRef.current;
    const currentEdges = edgesRef.current;

    for (const edge of currentEdges) {
      const source = currentNodes.find((n) => n.id === edge.source);
      const target = currentNodes.find((n) => n.id === edge.target);
      if (!source || !target) continue;

      const isHighlighted =
        hoveredNode === edge.source || hoveredNode === edge.target ||
        selectedNode?.id === edge.source || selectedNode?.id === edge.target;

      ctx.beginPath();
      ctx.moveTo(source.x, source.y);
      ctx.lineTo(target.x, target.y);

      if (isHighlighted) {
        ctx.strokeStyle = edge.color + "90";
        ctx.lineWidth = 2;
      } else {
        ctx.strokeStyle = "rgba(255,255,255,0.06)";
        ctx.lineWidth = 0.75;
      }
      ctx.stroke();

      if (isHighlighted) {
        const mx = (source.x + target.x) / 2;
        const my = (source.y + target.y) / 2;
        ctx.font = "600 10px sans-serif";
        ctx.fillStyle = "rgba(255,255,255,0.45)";
        ctx.textAlign = "center";
        ctx.fillText(mapRelationLabel(edge.label, lang), mx, my - 7);
      }
    }

    for (const node of currentNodes) {
      const isHovered = hoveredNode === node.id;
      const isSelected = selectedNode?.id === node.id;
      const isConnected = currentEdges.some(
        (e) =>
          (e.source === hoveredNode && e.target === node.id) ||
          (e.target === hoveredNode && e.source === node.id)
      );

      const alpha = hoveredNode ? (isHovered || isConnected ? 1 : 0.2) : 1;
      ctx.globalAlpha = alpha;

      if (isSelected) {
        ctx.beginPath();
        ctx.arc(node.x, node.y, node.radius + 5, 0, Math.PI * 2);
        ctx.strokeStyle = node.color + "50";
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      ctx.beginPath();
      ctx.arc(node.x, node.y, node.radius, 0, Math.PI * 2);
      ctx.fillStyle = node.color + "bb";
      ctx.fill();

      ctx.strokeStyle = node.color + "50";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.font = `${isHovered ? "600" : "500"} ${isHovered ? 11 : 10}px sans-serif`;
      ctx.fillStyle = "rgba(255,255,255,0.85)";
      ctx.textAlign = "center";
      ctx.textBaseline = "top";

      const words = node.label.split(" ");
      const maxChars = 14;
      const lines: string[] = [];
      let currentLine = "";
      for (const word of words) {
        if ((currentLine + " " + word).trim().length > maxChars) {
          if (currentLine) lines.push(currentLine.trim());
          currentLine = word;
        } else {
          currentLine = (currentLine + " " + word).trim();
        }
      }
      if (currentLine) lines.push(currentLine);

      const labelY = node.y + node.radius + 7;
      lines.forEach((line, li) => {
        ctx.fillText(line, node.x, labelY + li * 13);
      });

      ctx.globalAlpha = 1;
    }

    ctx.restore();
  }, [zoom, offset, hoveredNode, selectedNode, lang]);

  useEffect(() => {
    if (nodes.length === 0) return;
    const interval = setInterval(simulate, 16);
    return () => clearInterval(interval);
  }, [simulate, nodes.length]);

  useEffect(() => {
    animationRef.current = requestAnimationFrame(function loop() {
      draw();
      animationRef.current = requestAnimationFrame(loop);
    });
    return () => cancelAnimationFrame(animationRef.current);
  }, [draw]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    // Mouse position -> graph coordinates (inverse of the draw transform,
    // which zooms/pans around the canvas center)
    const toWorld = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const w = rect.width;
      const h = rect.height;
      return {
        x: (mx - w / 2 - offsetRef.current.x) / zoomRef.current + w / 2,
        y: (my - h / 2 - offsetRef.current.y) / zoomRef.current + h / 2,
      };
    };

    const findNodeAt = (wx: number, wy: number): GraphNode | null => {
      for (const node of nodesRef.current) {
        const dx = wx - node.x;
        const dy = wy - node.y;
        if (Math.sqrt(dx * dx + dy * dy) < node.radius + 5) return node;
      }
      return null;
    };

    // Graph coordinates -> canvas pixel position (same transform as draw)
    const toScreen = (x: number, y: number) => {
      const rect = canvas.getBoundingClientRect();
      const w = rect.width;
      const h = rect.height;
      return {
        x: (x - w / 2) * zoomRef.current + w / 2 + offsetRef.current.x,
        y: (y - h / 2) * zoomRef.current + h / 2 + offsetRef.current.y,
      };
    };

    const handleMouseDown = (e: MouseEvent) => {
      const { x: wx, y: wy } = toWorld(e);
      const node = findNodeAt(wx, wy);
      if (node) {
        draggedNode.current = node;
        dragMoved.current = false;
        downScreenPos.current = { x: e.clientX, y: e.clientY };
        canvas.style.cursor = "grabbing";
        return;
      }

      // click on empty space closes the details card
      setSelectedNode(null);
      setPanelPos(null);
      isDraggingCanvas.current = true;
      lastMousePos.current = { x: e.clientX, y: e.clientY };
    };

    const handleMouseMove = (e: MouseEvent) => {
      const { x: wx, y: wy } = toWorld(e);

      if (draggedNode.current) {
        const movedX = e.clientX - downScreenPos.current.x;
        const movedY = e.clientY - downScreenPos.current.y;
        if (!dragMoved.current && Math.sqrt(movedX * movedX + movedY * movedY) < 4) {
          return; // still a click, not a drag
        }
        dragMoved.current = true;
        setSelectedNode(null);
        setPanelPos(null);
        draggedNode.current.x = wx;
        draggedNode.current.y = wy;
        draggedNode.current.vx = 0;
        draggedNode.current.vy = 0;
        // reheat so neighbours re-arrange around the dragged node
        alphaRef.current = Math.max(alphaRef.current, 0.3);
        return;
      }

      const found = findNodeAt(wx, wy);
      setHoveredNode(found ? found.id : null);
      canvas.style.cursor = found ? "pointer" : isDraggingCanvas.current ? "grabbing" : "grab";

      if (isDraggingCanvas.current) {
        const dx = e.clientX - lastMousePos.current.x;
        const dy = e.clientY - lastMousePos.current.y;
        setOffset((prev) => ({ x: prev.x + dx, y: prev.y + dy }));
        lastMousePos.current = { x: e.clientX, y: e.clientY };
      }
    };

    const handleMouseUp = () => {
      // released without moving = click -> open details next to the node
      if (draggedNode.current && !dragMoved.current) {
        const node = draggedNode.current;
        const rect = canvas.getBoundingClientRect();
        const pos = toScreen(node.x, node.y);
        setSelectedNode(node);
        setPanelPos({
          x: Math.max(8, Math.min(pos.x + node.radius + 12, rect.width - 268)),
          y: Math.max(8, Math.min(pos.y - 40, rect.height - 320)),
        });
      }
      isDraggingCanvas.current = false;
      draggedNode.current = null;
    };

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      // zooming would detach the details card from its node — close it
      setSelectedNode(null);
      setPanelPos(null);
      setZoom((prev) => {
        const next = prev + (e.deltaY > 0 ? -0.08 : 0.08);
        return Math.max(0.3, Math.min(3, next));
      });
    };

    canvas.addEventListener("mousedown", handleMouseDown);
    canvas.addEventListener("mousemove", handleMouseMove);
    canvas.addEventListener("mouseup", handleMouseUp);
    canvas.addEventListener("mouseleave", handleMouseUp);
    canvas.addEventListener("wheel", handleWheel, { passive: false });

    return () => {
      canvas.removeEventListener("mousedown", handleMouseDown);
      canvas.removeEventListener("mousemove", handleMouseMove);
      canvas.removeEventListener("mouseup", handleMouseUp);
      canvas.removeEventListener("mouseleave", handleMouseUp);
      canvas.removeEventListener("wheel", handleWheel);
    };
    // The canvas mounts only after loading finishes (it's behind loading/error/
    // empty-state conditions), so this effect must re-run when those change —
    // with [] the listeners would bind to a canvas that doesn't exist yet.
  }, [loading, error, nodes.length]);

  const nodeTypeInfo: Record<string, { label: string; color: string }> = {
    document: { label: t("graph.type.document"), color: "#6a8aaa" },
    company: { label: t("graph.type.company"), color: "#00e0b0" },
    person: { label: t("graph.type.person"), color: "#b89a4a" },
    date: { label: t("graph.type.date"), color: "#5a9a6a" },
    amount: { label: t("graph.type.amount"), color: "#c45a5a" },
    contract: { label: t("graph.type.contract"), color: "#6a8aaa" },
    entity: { label: t("graph.type.entity"), color: "#8a7aaa" },
  };

  const connectedEdges = selectedNode
    ? edgesRef.current.filter(
        (e) => e.source === selectedNode.id || e.target === selectedNode.id
      )
    : [];

  const resetView = () => { setZoom(1); setOffset({ x: 0, y: 0 }); };

  const refreshGraph = useCallback(() => {
    setLoading(true);
    setError(null);
    setSelectedNode(null);
    setPanelPos(null);
    getGraphData()
      .then((data) => {
        const nodeMap = new Map<string, GraphNode>();
        data.nodes.forEach((n) => {
          // n.label is the Neo4j node label ("Entity"/"Document") — the real
          // name lives in properties; fall back to the label only when needed
          const label = n.properties?.name || n.properties?.filename || n.label || "—";
          const rawType = (n.properties?.type as string | undefined) || n.label;
          const type = mapNodeType(rawType);
          const color = getNodeColor(rawType || "");
          if (!nodeMap.has(String(n.uuid || n.id))) {
            nodeMap.set(String(n.uuid || n.id), {
              id: String(n.uuid || n.id),
              label: String(label),
              type,
              x: 300 + Math.random() * 200 - 100,
              y: 200 + Math.random() * 100 - 50,
              vx: 0, vy: 0,
              radius: type === "document" || type === "company" ? 28 : 20,
              color,
            });
          }
        });
        setNodes(Array.from(nodeMap.values()));
        setEdges(data.relationships.map((r) => ({
          source: String(r.source),
          target: String(r.target),
          label: r.type || "",
          color: nodeColors[mapNodeType(r.type)] || "#6a8aaa",
        })));
        alphaRef.current = 1;
      })
      .catch((err) => {
        setError(err.message || t("graph.loadFailed"));
      })
      .finally(() => setLoading(false));
  }, [t]);

  // Re-fetch when documents change (upload finished / document unpinned)
  useEffect(() => {
    const onDocsChanged = () => refreshGraph();
    window.addEventListener("omnidoc-document-deleted", onDocsChanged);
    window.addEventListener("omnidoc-document-uploaded", onDocsChanged);
    return () => {
      window.removeEventListener("omnidoc-document-deleted", onDocsChanged);
      window.removeEventListener("omnidoc-document-uploaded", onDocsChanged);
    };
  }, [refreshGraph]);

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="panel-header justify-between">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 flex items-center justify-center shrink-0" style={{ background: "#00e0b018" }}>
            <Network className="w-4 h-4" style={{ color: "#00e0b0" }} />
          </div>
          <div>
            <h2 className="panel-header-title">{t("graph.title")}</h2>
            <p className="panel-header-subtitle">
              {loading ? t("graph.loading") : t("graph.stats", { nodes: nodes.length, edges: edges.length })}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            className="btn-icon !w-8 !h-8"
            onClick={refreshGraph}
            title={t("graph.refresh")}
          >
            <Loader2 className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          </button>
          <button
            className="btn-icon !w-8 !h-8"
            onClick={resetView}
            title={t("graph.resetView")}
          >
            <Maximize className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Canvas + Info */}
      <div className="flex flex-1 min-h-0">
        {/* Graph Canvas */}
        <div ref={containerRef} className="flex-1 relative overflow-hidden grid-bg" style={{ background: "#0a0a09" }}>
          {loading && nodes.length === 0 ? (
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="flex flex-col items-center gap-3">
                <Loader2 className="w-8 h-8 animate-spin" style={{ color: "#00e0b0" }} />
                <span className="text-sm" style={{ color: "#7a7870" }}>{t("graph.loadingFull")}</span>
              </div>
            </div>
          ) : error ? (
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="flex flex-col items-center gap-3 p-6 text-center">
                <AlertCircle className="w-8 h-8" style={{ color: "#c45a5a" }} />
                <span className="text-sm" style={{ color: "#c45a5a" }}>{error}</span>
                <button
                  className="btn-primary"
                  onClick={refreshGraph}
                >
                  {t("graph.retry")}
                </button>
              </div>
            </div>
          ) : nodes.length === 0 ? (
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="flex flex-col items-center gap-3">
                <Network className="w-8 h-8" style={{ color: "#5a5a56" }} />
                <span className="text-sm" style={{ color: "#5a5a56" }}>{t("graph.empty")}</span>
              </div>
            </div>
          ) : (
            <canvas
              ref={canvasRef}
              className="w-full h-full"
              style={{ cursor: "grab" }}
            />
          )}

          {/* Zoom Controls */}
          <div className="absolute bottom-4 left-4 flex flex-col gap-1.5">
            <button
              className="btn-icon !w-8 !h-8"
              style={{ background: "#161614cc", border: "1px solid var(--border)" }}
              onClick={() => setZoom((z) => Math.min(3, z + 0.2))}
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              className="btn-icon !w-8 !h-8"
              style={{ background: "#161614cc", border: "1px solid var(--border)" }}
              onClick={() => setZoom((z) => Math.max(0.3, z - 0.2))}
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Legend */}
          <div className="absolute top-4 left-4 flex flex-wrap gap-1.5" style={{ maxWidth: "65%" }}>
            {(Object.entries(nodeTypeInfo) as [string, { label: string; color: string }][]).filter(
              ([key]) => nodes.some((n) => n.type === key)
            ).map(([key, info]) => (
              <div
                key={key}
                className="flex items-center gap-2 px-2.5 py-1.5"
                style={{ background: "#161614cc", border: "1px solid var(--border)" }}
              >
                <div className="w-2 h-2" style={{ background: info.color }} />
                <span className="text-xs" style={{ color: "#7a7870" }}>{info.label}</span>
              </div>
            ))}
          </div>
        {/* Floating node details card, anchored next to the clicked node */}
        <AnimatePresence>
          {selectedNode && panelPos && (
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.12 }}
              style={{
                position: "absolute",
                left: panelPos.x,
                top: panelPos.y,
                width: 260,
                zIndex: 20,
                border: "1px solid var(--border)",
                background: "var(--card)",
                boxShadow: "0 8px 24px rgba(0,0,0,0.5)",
              }}
            >
              <div style={{ padding: "14px" }}>
                <div className="flex items-center justify-between mb-4">
                  <span className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: "#7a7870" }}>
                    {t("graph.details")}
                  </span>
                  <button
                    onClick={() => setSelectedNode(null)}
                    className="btn-icon !w-6 !h-6"
                  >
                    <span className="text-sm" style={{ color: "#7a7870" }}>✕</span>
                  </button>
                </div>

                {/* Node Info */}
                <div className="flex items-center gap-3 mb-4 p-3" style={{ background: "#1e1e1c" }}>
                  <div className="w-8 h-8 flex items-center justify-center shrink-0">
                    <div className="w-3.5 h-3.5" style={{ background: selectedNode.color }} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium truncate" style={{ color: "#edece8" }}>
                      {selectedNode.label}
                    </p>
                    <p className="text-xs" style={{ color: "#7a7870" }}>
                      {nodeTypeInfo[selectedNode.type]?.label || selectedNode.type}
                    </p>
                  </div>
                </div>

                {/* Relations */}
                <p className="text-[10px] font-semibold uppercase tracking-wider mb-2.5" style={{ color: "#7a7870" }}>
                  {t("graph.relations", { n: connectedEdges.length })}
                </p>
                <div className="overflow-y-auto" style={{ maxHeight: "190px" }}>
                  <div className="space-y-1.5">
                    {connectedEdges.map((edge, i) => {
                      const otherId = edge.source === selectedNode.id ? edge.target : edge.source;
                      const otherNode = nodesRef.current.find((n) => n.id === otherId);
                      if (!otherNode) return null;

                      return (
                        <motion.div
                          key={i}
                          initial={{ opacity: 0, x: 8 }}
                          animate={{ opacity: 1, x: 0 }}
                          transition={{ delay: i * 0.04 }}
                          className="flex items-center gap-2.5 p-2.5 rounded"
                          style={{ background: "transparent", cursor: "pointer" }}
                          onClick={() => setSelectedNode(otherNode)}
                          onMouseEnter={(e) => (e.currentTarget.style.background = "#1e1e1c")}
                          onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                        >
                          <div className="w-2 h-2 shrink-0" style={{ background: otherNode.color }} />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs truncate" style={{ color: "#c8c6c1" }}>
                              {otherNode.label}
                            </p>
                            <p className="text-xs font-mono" style={{ color: "#5a5a56" }}>
                              {mapRelationLabel(edge.label, lang)}
                            </p>
                          </div>
                        </motion.div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
