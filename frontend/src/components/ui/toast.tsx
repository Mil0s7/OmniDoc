"use client";

import React, { useState, useEffect } from "react";
import { cn } from "@/lib/utils";

interface ToastItem {
  id: string;
  message: string;
  type: "success" | "error" | "warning" | "info";
}

const toasts: ToastItem[] = [];

export const toast = {
  success: (message: string) => {
    const id = Date.now().toString() + Math.random();
    toasts.push({ id, message, type: "success" });
    window.dispatchEvent(new CustomEvent("toast-add", { detail: { id, message, type: "success" as const } }));
    setTimeout(() => window.dispatchEvent(new CustomEvent("toast-remove", { detail: { id } })), 3000);
  },
  error: (message: string) => {
    const id = Date.now().toString() + Math.random();
    toasts.push({ id, message, type: "error" });
    window.dispatchEvent(new CustomEvent("toast-add", { detail: { id, message, type: "error" as const } }));
    setTimeout(() => window.dispatchEvent(new CustomEvent("toast-remove", { detail: { id } })), 3000);
  },
  info: (message: string) => {
    const id = Date.now().toString() + Math.random();
    toasts.push({ id, message, type: "info" });
    window.dispatchEvent(new CustomEvent("toast-add", { detail: { id, message, type: "info" as const } }));
    setTimeout(() => window.dispatchEvent(new CustomEvent("toast-remove", { detail: { id } })), 3000);
  },
};

export function Toaster({ position = "top-right" }: { position?: string }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  useEffect(() => {
    const handleAdd = (e: Event) => {
      const { id, message, type } = (e as CustomEvent).detail;
      setItems((prev) => [...prev, { id, message, type }]);
    };
    const handleRemove = (e: Event) => {
      const { id } = (e as CustomEvent).detail;
      setItems((prev) => prev.filter((t) => t.id !== id));
    };
    window.addEventListener("toast-add", handleAdd);
    window.addEventListener("toast-remove", handleRemove);
    return () => {
      window.removeEventListener("toast-add", handleAdd);
      window.removeEventListener("toast-remove", handleRemove);
    };
  }, []);

  const colors: Record<string, string> = {
    success: "border-green-500/50 bg-green-500/10 text-green-400",
    error: "border-red-500/50 bg-red-500/10 text-red-400",
    warning: "border-amber-500/50 bg-amber-500/10 text-amber-400",
    info: "border-cyan-500/50 bg-cyan-500/10 text-cyan-400",
  };

  const posClasses: Record<string, string> = {
    "top-right": "top-4 right-4",
    "top-left": "top-4 left-4",
    "bottom-right": "bottom-4 right-4",
    "bottom-left": "bottom-4 left-4",
    "top-center": "top-4 left-1/2 -translate-x-1/2",
    "bottom-center": "bottom-4 left-1/2 -translate-x-1/2",
  };

  return (
    <div className={cn("fixed z-[9999] flex flex-col gap-2 p-4", posClasses[position] || posClasses["top-right"])}>
      {items.map((t) => (
        <div
          key={t.id}
          className={cn(
            "animate-in slide-in-from-right rounded-lg border px-4 py-3 text-sm shadow-lg backdrop-blur-md",
            colors[t.type] || colors["info"]
          )}
        >
          {t.message}
        </div>
      ))}
    </div>
  );
}
