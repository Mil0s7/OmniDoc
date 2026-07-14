"use client";

import { useState } from "react";
import SidebarPanel from "./SidebarPanel";
import ChatPanel from "./ChatPanel";
import GraphPanel from "./GraphPanel";
import { ChevronLeft, ChevronRight } from "lucide-react";

export default function CommandCenter() {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [graphOpen, setGraphOpen] = useState(true);

  return (
    <div className="flex h-screen bg-background overflow-hidden">
      {/* Sidebar */}
      {sidebarOpen && (
        <aside className="w-[400px] shrink-0 panel">
          <SidebarPanel />
        </aside>
      )}

      {/* Sidebar Toggle */}
      <button
        className="absolute left-0 top-1/2 -translate-y-1/2 z-10 flex items-center justify-center w-6 h-12 bg-card border border-border rounded-r-md hover:bg-muted transition-colors"
        style={{ left: sidebarOpen ? "25rem" : 0 }}
        onClick={() => setSidebarOpen(!sidebarOpen)}
      >
        {sidebarOpen ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
      </button>

      {/* Chat */}
      <main className="flex-1 min-w-0 panel" style={{ borderRight: graphOpen ? "1px solid var(--border)" : "none" }}>
        <ChatPanel />
      </main>

      {/* Graph Toggle */}
      <button
        className="absolute right-0 top-1/2 -translate-y-1/2 z-10 flex items-center justify-center w-6 h-12 bg-card border border-border rounded-l-md hover:bg-muted transition-colors"
        style={{ right: graphOpen ? "24rem" : 0 }}
        onClick={() => setGraphOpen(!graphOpen)}
      >
        {graphOpen ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
      </button>

      {/* Graph */}
      {graphOpen && (
        <aside className="w-[440px] shrink-0 panel">
          <GraphPanel />
        </aside>
      )}
    </div>
  );
}
