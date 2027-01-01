// Le rendu fil de fer : un écran de maquette dessiné en gris sur une feuille
// blanche, à sa taille réelle (1280 px pour un ordinateur, 390 pour un
// mobile), puis mis à l'échelle de la place disponible.
//
// Deux modes : « prototype » (un clic suit le lien de l'élément) et
// « inspecter » (un clic sélectionne l'élément : sa ligne, ses notes, les
// retours qu'on y attache).
import { createContext, useContext, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, MouseEvent, ReactNode } from "react";
import { WfIcon as Icon } from "./icons";
import { cn } from "@/lib/utils";
import { isKnownKind, type Screen, type WfNode } from "./dsl";

export type Mode = "prototype" | "inspect";

type RenderContext = {
  mode: Mode;
  onLink: (target: string) => void;
  selectedKey: string | null;
  onSelect: (node: WfNode) => void;
  showHotspots: boolean;
  /** Nombre de retours par ligne du source. */
  feedback: Map<number, number>;
};

const Ctx = createContext<RenderContext>({
  mode: "prototype",
  onLink: () => {},
  selectedKey: null,
  onSelect: () => {},
  showHotspots: false,
  feedback: new Map(),
});

// ── Utilitaires ───────────────────────────────────────────────────────────

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Suite pseudo-aléatoire stable, pour que les barres grises ne bougent pas. */
function seeded(seed: string) {
  let state = hash(seed) || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return ((state >>> 0) % 1000) / 1000;
  };
}

function length(value: string | undefined): string | number | undefined {
  if (value === undefined || value === "") return undefined;
  if (/^\d+(\.\d+)?$/.test(value)) return Number(value);
  if (/^\d+(\.\d+)?(%|px|rem|vh|vw)$/.test(value)) return value;
  return undefined;
}

function int(value: string | undefined, fallback: number, min = 0, max = 100): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.min(max, Math.max(min, Math.round(parsed))) : fallback;
}

const has = (node: WfNode, flag: string) => node.flags.includes(flag);
const active = (label: string) => label.startsWith("*");
const clean = (label: string) => label.replace(/^\*/, "");

/** Éléments en bloc : ils s'étirent dans une ligne et prennent la largeur dans une colonne. */
const BLOCK = new Set([
  "row", "col", "grid", "card", "panel", "section", "form", "toolbar", "scroll", "list", "table", "sidebar", "main", "header", "footer",
  "image", "placeholder", "map", "chart", "calendar", "gantt", "empty", "skeleton", "dropzone", "tabs", "nav", "steps", "input", "textarea",
  "select", "search", "date", "progress", "divider", "item", "tr", "menu", "stat", "title", "subtitle", "text", "modal", "drawer",
]);

const ALIGN: Record<string, string> = {
  start: "items-start",
  center: "items-center",
  end: "items-end",
  stretch: "items-stretch",
  between: "justify-between items-center",
  around: "justify-around items-center",
};

function Bar({ width, className }: { width: string | number; className?: string }) {
  return <span className={cn("block h-2 rounded-full bg-zinc-200", className)} style={{ width }} />;
}

// ── Nœud ──────────────────────────────────────────────────────────────────

export function NodeList({ nodes, direction }: { nodes: WfNode[]; direction: "row" | "col" | "grid" }) {
  return (
    <>
      {nodes.map((node) =>
        Array.from({ length: node.repeat }, (_, copy) => <NodeView key={`${node.key}#${copy}`} node={node} copy={copy} direction={direction} />),
      )}
    </>
  );
}

function NodeView({ node, copy, direction }: { node: WfNode; copy: number; direction: "row" | "col" | "grid" }) {
  const ctx = useContext(Ctx);
  const width = length(node.props.w) ?? (has(node, "full") ? "100%" : node.kind === "sidebar" ? 240 : undefined);
  const height = length(node.props.h);
  const grow = has(node, "grow") || (node.kind === "main" && !has(node, "nogrow"));
  const block = BLOCK.has(node.kind) || !isKnownKind(node.kind);
  const style: CSSProperties = {
    width,
    height,
    flex: grow ? "1 1 0%" : undefined,
    minWidth: grow ? 0 : undefined,
    minHeight: grow ? 0 : undefined,
    flexShrink: width !== undefined && !grow ? 0 : undefined,
  };
  const selected = ctx.selectedKey === node.key && copy === 0;
  const linked = node.link !== null;
  const feedback = copy === 0 ? (ctx.feedback.get(node.line) ?? 0) : 0;

  const onClick = (event: MouseEvent) => {
    if (ctx.mode === "inspect") {
      event.stopPropagation();
      ctx.onSelect(node);
    } else if (node.link) {
      event.stopPropagation();
      ctx.onLink(node.link);
    }
  };

  return (
    <div
      data-wf-key={node.key}
      style={style}
      onClick={onClick}
      className={cn(
        // Le nœud est une boîte flex : l'élément d'un bloc la remplit, un élément en ligne garde sa taille.
        "relative flex min-w-0 flex-col",
        block ? "[&>*]:min-h-0 [&>*]:flex-1" : "items-start",
        node.kind === "spacer" && !width && !height && "flex-1",
        direction === "col" && !block && !width && "self-start",
        direction === "row" && block && "self-stretch",
        has(node, "hl") && "rounded-md bg-amber-100/60 outline-2 outline-dashed outline-offset-2 outline-amber-500",
        ctx.mode === "prototype" && linked && "cursor-pointer rounded-md hover:outline-2 hover:outline-offset-2 hover:outline-blue-500/70",
        ctx.mode === "prototype" && linked && ctx.showHotspots && "rounded-md bg-blue-500/15 outline-2 outline-offset-2 outline-blue-500/70",
        ctx.mode === "inspect" && "cursor-crosshair hover:outline-1 hover:outline-offset-1 hover:outline-dashed hover:outline-blue-400",
        selected && "rounded-sm outline-2 outline-solid outline-offset-2 outline-blue-600",
      )}
    >
      <Element node={node} copy={copy} />
      {node.noteNumber !== null && copy === 0 ? (
        <span
          className="pointer-events-none absolute -right-2 -top-2 z-20 flex size-5 items-center justify-center rounded-full bg-amber-400 text-[10px] font-bold text-amber-950 shadow ring-2 ring-white"
          title={node.notes.join("\n")}
        >
          {node.noteNumber}
        </span>
      ) : null}
      {feedback > 0 ? (
        <span className="pointer-events-none absolute -left-2 -top-2 z-20 flex h-5 min-w-5 items-center justify-center rounded-full bg-blue-600 px-1 text-[10px] font-bold text-white shadow ring-2 ring-white">
          {feedback}
        </span>
      ) : null}
    </div>
  );
}

function Children({ node, direction, className, style }: { node: WfNode; direction: "row" | "col" | "grid"; className?: string; style?: CSSProperties }) {
  const gap = length(node.props.gap);
  const pad = length(node.props.pad);
  const align = node.props.align ? ALIGN[node.props.align] : undefined;
  return (
    <div
      className={cn(
        direction === "row" && "flex flex-row items-center gap-3",
        direction === "col" && "flex flex-col gap-3",
        direction === "grid" && "grid gap-3",
        has(node, "wrap") && "flex-wrap",
        align,
        className,
      )}
      style={{ gap, padding: pad, ...style }}
    >
      <NodeList nodes={node.children} direction={direction} />
    </div>
  );
}

// ── Éléments ──────────────────────────────────────────────────────────────

function Element({ node, copy }: { node: WfNode; copy: number }) {
  const label = node.labels[0];
  const muted = has(node, "muted");
  const disabled = has(node, "disabled");
  const random = seeded(`${node.key}#${copy}`);
  const sized = node.props.h !== undefined;

  switch (node.kind) {
    // Mise en page
    case "row":
      return <Children node={node} direction="row" className="h-full" />;
    case "col":
      return <Children node={node} direction="col" className="h-full" />;
    case "grid":
      return <Children node={node} direction="grid" className="h-full" style={{ gridTemplateColumns: `repeat(${int(node.props.cols, 3, 1, 12)}, minmax(0, 1fr))` }} />;
    case "header":
      return <Children node={node} direction="row" className="min-h-14 h-full border-b border-zinc-300 bg-zinc-50 px-4 py-2" />;
    case "footer":
      return <Children node={node} direction="row" className="h-full border-t border-zinc-300 bg-zinc-50 px-4 py-3" />;
    case "sidebar":
      return (
        <Children
          node={node}
          direction="col"
          className={cn("h-full gap-2 bg-zinc-50 p-3", has(node, "right") ? "border-l border-zinc-300" : "border-r border-zinc-300")}
        />
      );
    case "main":
      return <Children node={node} direction="col" className="h-full gap-4 p-5" />;
    case "card":
      return (
        <div className="flex h-full flex-col gap-2 rounded-lg border border-zinc-300 bg-white p-3">
          {label ? <div className="font-semibold text-zinc-800">{label}</div> : null}
          <Children node={node} direction="col" className="flex-1 gap-2" />
        </div>
      );
    case "panel":
      return (
        <div className="flex h-full flex-col overflow-hidden rounded-lg border border-zinc-300 bg-white">
          <div className="flex items-center gap-2 border-b border-zinc-300 bg-zinc-100 px-3 py-2 font-medium text-zinc-800">
            {label ?? <Bar width={120} />}
            {node.labels[1] ? <span className="ml-auto text-xs font-normal text-zinc-500">{node.labels[1]}</span> : null}
          </div>
          <Children node={node} direction="col" className="flex-1 gap-2 p-3" />
        </div>
      );
    case "section":
      return (
        <div className="flex h-full flex-col gap-2">
          {label ? <div className="text-xs font-semibold uppercase tracking-wide text-zinc-500">{label}</div> : null}
          <Children node={node} direction="col" className="flex-1 gap-2" />
        </div>
      );
    case "form":
      return <Children node={node} direction="col" className="h-full gap-3" />;
    case "toolbar":
      return <Children node={node} direction="row" className="h-full gap-2 rounded-md border border-zinc-300 bg-zinc-50 px-2 py-1.5" />;
    case "scroll":
      return (
        <div className="relative flex h-full flex-col overflow-hidden rounded-md border border-zinc-200" style={{ height: sized ? undefined : 240 }}>
          <Children node={node} direction="col" className="gap-2 p-2 pr-4" />
          <span className="absolute right-1 top-2 h-1/3 w-1.5 rounded-full bg-zinc-300" />
        </div>
      );
    case "popover":
      return (
        <div className="flex flex-col gap-2 rounded-lg border border-zinc-300 bg-white p-3 shadow-lg" style={{ width: length(node.props.w) ?? 260 }}>
          {label ? <div className="font-semibold text-zinc-800">{label}</div> : null}
          <Children node={node} direction="col" className="gap-2" />
        </div>
      );
    case "modal":
    case "drawer":
      return <OverlayBody node={node} />;
    case "toast":
      return (
        <div
          className={cn(
            "flex items-center gap-2 rounded-lg px-4 py-3 text-sm text-white shadow-xl",
            has(node, "success") ? "bg-emerald-700" : has(node, "danger") ? "bg-red-700" : "bg-zinc-800",
          )}
        >
          <Icon name={has(node, "danger") ? "CircleAlert" : "CircleCheck"} className="size-4" />
          {label ?? "Notification"}
          {node.labels[1] ? <span className="ml-3 font-semibold underline">{node.labels[1]}</span> : null}
        </div>
      );

    // Texte
    case "title":
      return label ? <h1 className="text-xl font-semibold text-zinc-900">{label}</h1> : <Bar width={200} className="h-5 bg-zinc-300" />;
    case "subtitle":
      return label ? <h2 className="text-base font-semibold text-zinc-800">{label}</h2> : <Bar width={160} className="h-4 bg-zinc-300" />;
    case "text":
      if (label)
        return (
          <p
            className={cn(
              "whitespace-pre-line leading-snug",
              muted ? "text-zinc-500" : "text-zinc-700",
              has(node, "bold") && "font-semibold text-zinc-800",
              has(node, "small") && "text-xs",
              has(node, "center") && "text-center",
            )}
          >
            {label}
          </p>
        );
      {
        const lines = int(node.props.lines, 2, 1, 20);
        return (
          <div className="flex flex-col gap-1.5 py-0.5">
            {Array.from({ length: lines }, (_, index) => (
              <Bar key={index} width={index === lines - 1 ? `${45 + random() * 30}%` : `${85 + random() * 15}%`} />
            ))}
          </div>
        );
      }
    case "label":
      return <span className="text-xs font-medium text-zinc-500">{label ?? "Libellé"}</span>;
    case "link":
      return <span className="text-blue-700 underline underline-offset-2">{label ?? "Lien"}</span>;
    case "kbd":
      return <kbd className="rounded border border-zinc-300 bg-zinc-50 px-1.5 py-0.5 font-mono text-[11px] text-zinc-600 shadow-[0_1px_0_#d4d4d8]">{label ?? "⌘K"}</kbd>;

    // Actions et champs
    case "button": {
      const icon = node.props.icon;
      return (
        <span
          className={cn(
            "inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-md border px-3 text-[13px] font-medium",
            has(node, "primary")
              ? "border-zinc-800 bg-zinc-800 text-white"
              : has(node, "danger")
                ? "border-red-300 bg-white text-red-700"
                : has(node, "ghost")
                  ? "border-transparent text-zinc-700"
                  : "border-zinc-300 bg-white text-zinc-800",
            has(node, "small") && "h-7 px-2 text-xs",
            !label && icon && "w-8 px-0",
            disabled && "opacity-40",
            node.props.w && "w-full",
          )}
        >
          {icon ? <Icon name={icon} className="size-4" /> : null}
          {label ?? (icon ? null : "Bouton")}
        </span>
      );
    }
    case "input":
    case "select":
    case "search":
    case "date":
    case "textarea":
      return <Field node={node} />;
    case "checkbox":
    case "radio":
      return (
        <span className={cn("inline-flex items-center gap-2", disabled && "opacity-40")}>
          <span
            className={cn(
              "flex size-4 shrink-0 items-center justify-center border border-zinc-400 bg-white",
              node.kind === "radio" ? "rounded-full" : "rounded",
              has(node, "checked") && (node.kind === "radio" ? "border-zinc-800" : "border-zinc-800 bg-zinc-800 text-white"),
            )}
          >
            {has(node, "checked") ? (
              node.kind === "radio" ? <span className="size-2 rounded-full bg-zinc-800" /> : <Icon name="Check" className="size-3" />
            ) : null}
          </span>
          {label ?? <Bar width={80} />}
        </span>
      );
    case "toggle":
      return (
        <span className={cn("inline-flex items-center gap-2", disabled && "opacity-40")}>
          <span className={cn("flex h-5 w-9 shrink-0 items-center rounded-full p-0.5", has(node, "on") ? "justify-end bg-zinc-800" : "bg-zinc-300")}>
            <span className="size-4 rounded-full bg-white shadow" />
          </span>
          {label ?? null}
        </span>
      );
    case "dropzone":
      return (
        <div className="flex h-full min-h-24 flex-col items-center justify-center gap-1.5 rounded-lg border-2 border-dashed border-zinc-300 bg-zinc-50 p-4 text-zinc-500">
          <Icon name="Upload" className="size-5" />
          <span>{label ?? "Déposer un fichier"}</span>
          {node.labels[1] ? <span className="text-xs">{node.labels[1]}</span> : null}
        </div>
      );

    // Navigation
    case "tabs":
      return (
        <div className="flex items-end gap-1 border-b border-zinc-300">
          {(node.labels.length ? node.labels : ["*Onglet", "Onglet", "Onglet"]).map((tab, index) => (
            <span
              key={index}
              className={cn("-mb-px border-b-2 px-3 py-2", active(tab) ? "border-zinc-800 font-semibold text-zinc-900" : "border-transparent text-zinc-500")}
            >
              {clean(tab)}
            </span>
          ))}
        </div>
      );
    case "nav":
      return (
        <div className="flex items-center gap-5">
          {node.labels.map((item, index) => (
            <span key={index} className={cn(active(item) ? "font-semibold text-zinc-900 underline decoration-2 underline-offset-[6px]" : "text-zinc-600")}>
              {clean(item)}
            </span>
          ))}
        </div>
      );
    case "menu":
      return (
        <div className="flex flex-col gap-0.5">
          {node.labels.map((item, index) => (
            <span key={index} className={cn("rounded-md px-2.5 py-1.5", active(item) ? "bg-zinc-200 font-medium text-zinc-900" : "text-zinc-600")}>
              {clean(item)}
            </span>
          ))}
        </div>
      );
    case "breadcrumb":
      return (
        <div className="flex items-center gap-1.5 text-xs text-zinc-500">
          {node.labels.map((item, index) => (
            <span key={index} className="flex items-center gap-1.5">
              {index > 0 ? <span>›</span> : null}
              <span className={cn(index === node.labels.length - 1 && "font-medium text-zinc-800")}>{clean(item)}</span>
            </span>
          ))}
        </div>
      );
    case "steps": {
      const current = Math.max(0, node.labels.findIndex(active));
      return (
        <div className="flex items-center gap-2">
          {node.labels.map((step, index) => (
            <span key={index} className="flex min-w-0 items-center gap-2">
              {index > 0 ? <span className={cn("h-px w-8 shrink-0", index <= current ? "bg-zinc-700" : "bg-zinc-300")} /> : null}
              <span
                className={cn(
                  "flex size-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold",
                  index < current && "border-zinc-700 bg-zinc-700 text-white",
                  index === current && "border-zinc-800 bg-white text-zinc-900 ring-2 ring-zinc-800/20",
                  index > current && "border-zinc-300 bg-white text-zinc-400",
                )}
              >
                {index < current ? <Icon name="Check" className="size-3.5" /> : index + 1}
              </span>
              <span className={cn("truncate", index === current ? "font-semibold text-zinc-900" : "text-zinc-500")}>{clean(step)}</span>
            </span>
          ))}
        </div>
      );
    }
    case "pagination":
      return (
        <div className="flex items-center gap-1 text-xs text-zinc-600">
          {["‹", "1", "2", "3", "…", node.labels[0] ?? "12", "›"].map((page, index) => (
            <span key={index} className={cn("flex h-7 min-w-7 items-center justify-center rounded border px-1.5", index === 1 ? "border-zinc-800 bg-zinc-800 text-white" : "border-zinc-300")}>
              {page}
            </span>
          ))}
        </div>
      );

    // Données
    case "list":
      return <ListBox node={node} />;
    case "item":
      return (
        <div className={cn("flex h-full items-center gap-3 px-3 py-2", (has(node, "selected") || (label && active(label))) && "bg-zinc-100")}>
          {label ? <span className={cn("min-w-0 flex-1 truncate", (has(node, "selected") || active(label)) && "font-medium text-zinc-900")}>{clean(label)}</span> : null}
          {node.labels[1] ? <span className="text-xs text-zinc-500">{node.labels[1]}</span> : null}
          {node.children.length > 0 ? <Children node={node} direction="row" className={cn("min-w-0 gap-2", !label && "flex-1")} /> : null}
        </div>
      );
    case "table":
      return <TableBox node={node} />;
    case "tr":
      return <TableRow cells={node.labels} selected={has(node, "selected")} />;
    case "stat":
      return (
        <div className="flex h-full flex-col gap-1 rounded-lg border border-zinc-300 bg-white p-3">
          <span className="text-xs text-zinc-500">{label ?? "Indicateur"}</span>
          <span className="text-2xl font-semibold text-zinc-900">{node.labels[1] ?? "—"}</span>
          {node.labels[2] ? <span className="text-xs text-zinc-500">{node.labels[2]}</span> : null}
        </div>
      );
    case "badge":
      return (
        <span
          className={cn(
            "inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-medium",
            has(node, "info") && "border-blue-200 bg-blue-50 text-blue-700",
            has(node, "success") && "border-emerald-200 bg-emerald-50 text-emerald-700",
            has(node, "warn") && "border-amber-200 bg-amber-50 text-amber-800",
            has(node, "danger") && "border-red-200 bg-red-50 text-red-700",
            !["info", "success", "warn", "danger"].some((tone) => has(node, tone)) && "border-zinc-300 bg-zinc-100 text-zinc-700",
          )}
        >
          {label ?? "Statut"}
        </span>
      );
    case "avatar":
      return (
        <span className="flex size-8 items-center justify-center rounded-full border border-zinc-300 bg-zinc-200 text-[11px] font-semibold text-zinc-600">
          {label ?? <Icon name="User" className="size-4" />}
        </span>
      );
    case "icon":
      return <Icon name={label ?? node.flags[0] ?? "Square"} className={cn("text-zinc-600", has(node, "large") ? "size-6" : "size-4")} />;
    case "progress": {
      const value = int(node.props.value, 40);
      return (
        <div className="flex items-center gap-2">
          {label ? <span className="shrink-0 text-xs text-zinc-500">{label}</span> : null}
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-zinc-200">
            <div className="h-full rounded-full bg-zinc-700" style={{ width: `${value}%` }} />
          </div>
          <span className="shrink-0 text-xs text-zinc-500">{value} %</span>
        </div>
      );
    }
    case "chart":
      return <ChartBox node={node} random={random} />;
    case "calendar":
      return <CalendarBox node={node} random={random} />;
    case "gantt":
      return <GanttBox node={node} random={random} />;
    case "map":
      return <MapBox node={node} random={random} />;
    case "image":
      return (
        <div className="relative flex h-full items-center justify-center overflow-hidden rounded-md border border-zinc-300 bg-zinc-100" style={{ minHeight: sized ? undefined : 120 }}>
          <svg className="absolute inset-0 size-full" preserveAspectRatio="none" viewBox="0 0 100 100">
            <line x1="0" y1="0" x2="100" y2="100" stroke="#d4d4d8" strokeWidth="0.6" vectorEffect="non-scaling-stroke" />
            <line x1="100" y1="0" x2="0" y2="100" stroke="#d4d4d8" strokeWidth="0.6" vectorEffect="non-scaling-stroke" />
          </svg>
          {label ? <span className="relative rounded bg-zinc-100 px-2 py-0.5 text-xs text-zinc-500">{label}</span> : null}
        </div>
      );

    // États
    case "empty":
      return (
        <div className="flex h-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-zinc-300 p-8 text-center">
          <span className="flex size-10 items-center justify-center rounded-full bg-zinc-100 text-zinc-400">
            <Icon name={node.props.icon ?? "Inbox"} className="size-5" />
          </span>
          <span className="font-medium text-zinc-700">{label ?? "Rien ici pour l'instant"}</span>
          {node.labels[1] ? <span className="text-xs text-zinc-500">{node.labels[1]}</span> : null}
        </div>
      );
    case "skeleton":
      return (
        <div className="flex flex-col gap-2">
          {Array.from({ length: int(node.props.lines, 3, 1, 30) }, (_, index) => (
            <span key={index} className="block h-3 animate-pulse rounded bg-zinc-200" style={{ width: `${60 + random() * 40}%` }} />
          ))}
        </div>
      );
    case "tooltip":
      return (
        <span className="relative inline-block rounded-md bg-zinc-800 px-2 py-1 text-xs text-white shadow">
          {label ?? "Infobulle"}
          <span className="absolute -bottom-1 left-3 size-2 rotate-45 bg-zinc-800" />
        </span>
      );
    case "placeholder":
      return (
        <div
          className="flex h-full items-center justify-center rounded-md border border-zinc-300 p-3 text-center text-xs font-medium text-zinc-500"
          style={{
            minHeight: sized ? undefined : 120,
            backgroundImage: "repeating-linear-gradient(135deg, #f4f4f5 0 8px, #fafafa 8px 16px)",
          }}
        >
          {label ?? "À définir"}
        </div>
      );

    // Divers
    case "divider":
      return label ? (
        <div className="flex items-center gap-3 text-xs text-zinc-400">
          <span className="h-px flex-1 bg-zinc-300" />
          {label}
          <span className="h-px flex-1 bg-zinc-300" />
        </div>
      ) : (
        <div className={cn("bg-zinc-300", has(node, "vertical") ? "h-full w-px self-stretch" : "h-px w-full")} />
      );
    case "spacer":
      return <span className="block" />;
  }

  // Inconnu (ou composant introuvable) : une zone grise qui dit ce qu'elle devait être.
  return (
    <div className="flex h-full min-h-10 items-center justify-center rounded-md border border-dashed border-rose-300 bg-rose-50/60 px-3 py-2 text-xs text-rose-700">
      {node.kind} {node.labels.join(" ")}
    </div>
  );
}

function Field({ node }: { node: WfNode }) {
  const label = node.kind === "search" ? undefined : node.labels[0];
  const placeholder = node.props.placeholder ?? (node.kind === "search" ? (node.labels[0] ?? "Rechercher…") : undefined);
  const value = node.props.value;
  const error = node.props.error;
  const disabled = has(node, "disabled");
  const icon = node.kind === "search" ? "Search" : node.kind === "date" ? "Calendar" : node.kind === "select" ? null : null;
  return (
    <label className={cn("flex h-full flex-col gap-1", disabled && "opacity-50")}>
      {label ? <span className="text-xs font-medium text-zinc-600">{label}</span> : null}
      <span
        className={cn(
          "flex items-center gap-2 rounded-md border bg-white px-2.5 text-[13px]",
          node.kind === "textarea" ? "items-start py-2" : "h-8",
          error ? "border-red-400" : "border-zinc-300",
        )}
        style={node.kind === "textarea" ? { minHeight: int(node.props.rows, 3, 1, 30) * 20 + 16 } : undefined}
      >
        {icon ? <Icon name={icon} className="size-3.5 shrink-0 text-zinc-400" /> : null}
        <span className={cn("min-w-0 flex-1 truncate", value ? "text-zinc-800" : "text-zinc-400")}>{value ?? placeholder ?? ""}</span>
        {node.kind === "select" ? <Icon name="ChevronDown" className="size-3.5 shrink-0 text-zinc-500" /> : null}
      </span>
      {error ? <span className="text-xs text-red-600">{error}</span> : node.props.hint ? <span className="text-xs text-zinc-500">{node.props.hint}</span> : null}
    </label>
  );
}

function ListBox({ node }: { node: WfNode }) {
  const random = seeded(node.key);
  const rows = node.props.rows !== undefined ? int(node.props.rows, 4, 1, 50) : node.labels.length === 0 && node.children.length === 0 ? 4 : 0;
  return (
    <div className="flex h-full flex-col divide-y divide-zinc-200 overflow-hidden rounded-lg border border-zinc-300 bg-white">
      {node.labels.map((item, index) => (
        <div key={index} className={cn("flex items-center gap-3 px-3 py-2", active(item) && "bg-zinc-100 font-medium text-zinc-900")}>
          {clean(item)}
        </div>
      ))}
      {Array.from({ length: rows }, (_, index) => (
        <div key={`r${index}`} className="flex items-center gap-3 px-3 py-2.5">
          <span className="size-6 shrink-0 rounded-full bg-zinc-200" />
          <div className="flex flex-1 flex-col gap-1.5">
            <Bar width={`${40 + random() * 40}%`} className="bg-zinc-300" />
            <Bar width={`${30 + random() * 30}%`} />
          </div>
        </div>
      ))}
      {node.children.length > 0 ? <Children node={node} direction="col" className="gap-0 divide-y divide-zinc-200" /> : null}
    </div>
  );
}

function TableRow({ cells, selected, header }: { cells: string[]; selected?: boolean; header?: boolean }) {
  return (
    <tr className={cn(header ? "bg-zinc-100 text-xs font-semibold text-zinc-600" : "border-t border-zinc-200", selected && "bg-blue-50")}>
      {cells.map((cell, index) => {
        const Tag = header ? "th" : "td";
        return (
          <Tag key={index} className="px-3 py-2 text-left font-[inherit]">
            {cell}
          </Tag>
        );
      })}
    </tr>
  );
}

function TableBox({ node }: { node: WfNode }) {
  const random = seeded(node.key);
  const columns = node.labels.length > 0 ? node.labels : ["Colonne", "Colonne", "Colonne"];
  const rowNodes = node.children.filter((child) => child.kind === "tr");
  const others = node.children.filter((child) => child.kind !== "tr");
  const skeleton = node.props.rows !== undefined ? int(node.props.rows, 4, 1, 50) : rowNodes.length === 0 ? 4 : 0;
  return (
    <div className="h-full overflow-hidden rounded-lg border border-zinc-300 bg-white">
      <table className="w-full border-collapse text-[13px]">
        <thead>
          <TableRow cells={columns} header />
        </thead>
        <tbody>
          {rowNodes.flatMap((row) =>
            Array.from({ length: row.repeat }, (_, copy) => <TableRowNode key={`${row.key}#${copy}`} node={row} columns={columns.length} />),
          )}
          {Array.from({ length: skeleton }, (_, index) => (
            <tr key={`s${index}`} className="border-t border-zinc-200">
              {columns.map((_, column) => (
                <td key={column} className="px-3 py-2.5">
                  <Bar width={`${35 + random() * 55}%`} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {others.length > 0 ? <NodeList nodes={others} direction="col" /> : null}
    </div>
  );
}

/** Une ligne `tr` garde les comportements d'un nœud : lien, sélection, note. */
function TableRowNode({ node, columns }: { node: WfNode; columns: number }) {
  const ctx = useContext(Ctx);
  const cells = [...node.labels];
  while (cells.length < columns) cells.push("");
  const selected = ctx.selectedKey === node.key;
  const feedback = ctx.feedback.get(node.line) ?? 0;
  return (
    <tr
      onClick={(event) => {
        if (ctx.mode === "inspect") {
          event.stopPropagation();
          ctx.onSelect(node);
        } else if (node.link) {
          event.stopPropagation();
          ctx.onLink(node.link);
        }
      }}
      className={cn(
        "border-t border-zinc-200",
        has(node, "selected") && "bg-blue-50",
        has(node, "hl") && "bg-amber-100/70",
        ctx.mode === "prototype" && node.link && "cursor-pointer hover:bg-blue-50",
        ctx.mode === "prototype" && node.link && ctx.showHotspots && "bg-blue-500/15",
        ctx.mode === "inspect" && "cursor-crosshair hover:bg-blue-50/60",
        selected && "outline-2 -outline-offset-2 outline-blue-600",
      )}
    >
      {cells.map((cell, index) => (
        <td key={index} className="relative px-3 py-2">
          {index === 0 && feedback > 0 ? (
            <span className="absolute left-0.5 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-blue-600 px-1 text-[9px] font-bold text-white">{feedback}</span>
          ) : null}
          {cell}
          {index === cells.length - 1 && node.noteNumber !== null ? (
            <span className="absolute right-1 top-1 flex size-5 items-center justify-center rounded-full bg-amber-400 text-[10px] font-bold text-amber-950">
              {node.noteNumber}
            </span>
          ) : null}
        </td>
      ))}
    </tr>
  );
}

function ChartBox({ node, random }: { node: WfNode; random: () => number }) {
  const type = ["line", "area", "pie"].find((kind) => has(node, kind)) ?? "bar";
  const points = Array.from({ length: 8 }, () => 20 + random() * 70);
  return (
    <div className="flex h-full flex-col gap-2 rounded-lg border border-zinc-300 bg-white p-3" style={{ minHeight: node.props.h ? undefined : 160 }}>
      {node.labels[0] ? <span className="text-xs font-medium text-zinc-600">{node.labels[0]}</span> : null}
      <svg className="min-h-0 w-full flex-1" viewBox="0 0 100 100" preserveAspectRatio="none">
        {type === "pie" ? (
          <g transform="translate(50 50)">
            <circle r="38" fill="#e4e4e7" />
            <path d="M0 0 L0 -38 A38 38 0 0 1 36 12 Z" fill="#52525b" />
            <path d="M0 0 L36 12 A38 38 0 0 1 -20 32 Z" fill="#a1a1aa" />
          </g>
        ) : type === "bar" ? (
          points.map((value, index) => <rect key={index} x={index * 12.5 + 2} y={100 - value} width="8.5" height={value} fill={index === 5 ? "#52525b" : "#d4d4d8"} />)
        ) : (
          <>
            {type === "area" ? (
              <polygon points={`0,100 ${points.map((value, index) => `${(index / 7) * 100},${100 - value}`).join(" ")} 100,100`} fill="#e4e4e7" />
            ) : null}
            <polyline
              points={points.map((value, index) => `${(index / 7) * 100},${100 - value}`).join(" ")}
              fill="none"
              stroke="#52525b"
              strokeWidth="1.5"
              vectorEffect="non-scaling-stroke"
            />
          </>
        )}
      </svg>
    </div>
  );
}

const DAYS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];

function CalendarBox({ node, random }: { node: WfNode; random: () => number }) {
  const events = int(node.props.events, 5, 0, 60);
  if (has(node, "week") || has(node, "day")) {
    const days = has(node, "day") ? [node.labels[0] ?? "Aujourd'hui"] : node.labels.length > 0 ? node.labels : DAYS.slice(0, has(node, "weekend") ? 7 : 5);
    const hours = int(node.props.hours, 9, 2, 24);
    const placed = Array.from({ length: events }, () => ({ day: Math.floor(random() * days.length), start: Math.floor(random() * (hours - 1)), span: 1 + Math.floor(random() * 2) }));
    return (
      <div className="flex h-full flex-col overflow-hidden rounded-lg border border-zinc-300 bg-white" style={{ minHeight: node.props.h ? undefined : 320 }}>
        <div className="grid border-b border-zinc-300 bg-zinc-50 text-xs font-medium text-zinc-600" style={{ gridTemplateColumns: `40px repeat(${days.length}, minmax(0,1fr))` }}>
          <span />
          {days.map((day, index) => (
            <span key={index} className="border-l border-zinc-200 px-2 py-1.5">
              {day}
            </span>
          ))}
        </div>
        <div className="relative grid flex-1" style={{ gridTemplateColumns: `40px repeat(${days.length}, minmax(0,1fr))`, gridTemplateRows: `repeat(${hours}, minmax(28px, 1fr))` }}>
          {Array.from({ length: hours }, (_, hour) => (
            <span key={`h${hour}`} className="border-t border-zinc-100 pr-1 text-right text-[10px] text-zinc-400" style={{ gridColumn: 1, gridRow: hour + 1 }}>
              {8 + hour}h
            </span>
          ))}
          {days.map((_, day) =>
            Array.from({ length: hours }, (_, hour) => (
              <span key={`c${day}-${hour}`} className="border-l border-t border-zinc-100" style={{ gridColumn: day + 2, gridRow: hour + 1 }} />
            )),
          )}
          {placed.map((event, index) => (
            <span
              key={`e${index}`}
              className="m-0.5 rounded border-l-2 border-zinc-500 bg-zinc-200 p-1"
              style={{ gridColumn: event.day + 2, gridRow: `${event.start + 1} / span ${Math.min(event.span, hours - event.start)}` }}
            >
              <Bar width="70%" className="bg-zinc-400" />
            </span>
          ))}
        </div>
      </div>
    );
  }
  const busy = new Set(Array.from({ length: events }, () => Math.floor(random() * 35)));
  return (
    <div className="flex h-full flex-col overflow-hidden rounded-lg border border-zinc-300 bg-white" style={{ minHeight: node.props.h ? undefined : 280 }}>
      {node.labels[0] ? <div className="border-b border-zinc-300 px-3 py-2 font-medium text-zinc-800">{node.labels[0]}</div> : null}
      <div className="grid grid-cols-7 bg-zinc-50 text-center text-xs font-medium text-zinc-500">
        {DAYS.map((day) => (
          <span key={day} className="py-1.5">
            {day}
          </span>
        ))}
      </div>
      <div className="grid flex-1 grid-cols-7 grid-rows-5">
        {Array.from({ length: 35 }, (_, index) => (
          <span key={index} className="flex flex-col gap-1 border-l border-t border-zinc-100 p-1 text-[10px] text-zinc-400">
            {((index + 27) % 31) + 1}
            {busy.has(index) ? <span className="h-1.5 w-4/5 rounded-full bg-zinc-400" /> : null}
          </span>
        ))}
      </div>
    </div>
  );
}

function GanttBox({ node, random }: { node: WfNode; random: () => number }) {
  const rows = node.labels.length > 0 ? node.labels : Array.from({ length: int(node.props.rows, 4, 1, 30) }, (_, index) => `Ligne ${index + 1}`);
  const days = int(node.props.days, 7, 2, 31);
  return (
    <div className="h-full overflow-hidden rounded-lg border border-zinc-300 bg-white text-xs">
      <div className="grid border-b border-zinc-300 bg-zinc-50 font-medium text-zinc-500" style={{ gridTemplateColumns: `140px repeat(${days}, minmax(0,1fr))` }}>
        <span />
        {Array.from({ length: days }, (_, index) => (
          <span key={index} className="border-l border-zinc-200 px-1 py-1.5 text-center">
            {days <= 7 ? DAYS[index % 7] : index + 1}
          </span>
        ))}
      </div>
      {rows.map((row, index) => {
        const start = Math.floor(random() * (days - 1));
        const span = 1 + Math.floor(random() * Math.min(3, days - start));
        return (
          <div key={index} className="grid border-t border-zinc-100" style={{ gridTemplateColumns: `140px repeat(${days}, minmax(0,1fr))` }}>
            <span className={cn("truncate px-2 py-2", active(row) ? "font-semibold text-zinc-900" : "text-zinc-700")}>{clean(row)}</span>
            {Array.from({ length: days }, (_, day) => (
              <span key={day} className="border-l border-zinc-100" style={{ gridColumn: day + 2, gridRow: 1 }} />
            ))}
            <span className="my-1.5 rounded bg-zinc-400" style={{ gridColumn: `${start + 2} / span ${span}`, gridRow: 1 }} />
          </div>
        );
      })}
    </div>
  );
}

function MapBox({ node, random }: { node: WfNode; random: () => number }) {
  const pins = Array.from({ length: int(node.props.pins, 4, 0, 50) }, () => ({ x: 8 + random() * 84, y: 10 + random() * 78 }));
  return (
    <div
      className="relative h-full overflow-hidden rounded-lg border border-zinc-300 bg-zinc-100"
      style={{
        minHeight: node.props.h ? undefined : 220,
        backgroundImage: "linear-gradient(#e4e4e7 1px, transparent 1px), linear-gradient(90deg, #e4e4e7 1px, transparent 1px)",
        backgroundSize: "32px 32px",
      }}
    >
      <svg className="absolute inset-0 size-full" viewBox="0 0 100 100" preserveAspectRatio="none">
        <path d="M0 62 C 25 55, 40 75, 62 60 S 90 40, 100 46" stroke="#d4d4d8" strokeWidth="5" fill="none" vectorEffect="non-scaling-stroke" />
        <path d="M30 0 C 34 30, 26 60, 40 100" stroke="#d4d4d8" strokeWidth="3" fill="none" vectorEffect="non-scaling-stroke" />
      </svg>
      {pins.map((pin, index) => (
        <span key={index} className="absolute -translate-x-1/2 -translate-y-full text-zinc-700" style={{ left: `${pin.x}%`, top: `${pin.y}%` }}>
          <Icon name="MapPin" className="size-5 fill-white" />
        </span>
      ))}
      {node.labels[0] ? <span className="absolute left-2 top-2 rounded bg-white/90 px-2 py-0.5 text-xs text-zinc-600 shadow-sm">{node.labels[0]}</span> : null}
    </div>
  );
}

// ── Calques ───────────────────────────────────────────────────────────────

function OverlayBody({ node }: { node: WfNode }) {
  const label = node.labels[0];
  return (
    <div className="flex max-h-full flex-col overflow-hidden rounded-lg bg-white shadow-2xl ring-1 ring-zinc-300" style={{ height: node.kind === "drawer" ? "100%" : undefined }}>
      <div className="flex items-center gap-2 border-b border-zinc-200 px-4 py-3">
        <span className="font-semibold text-zinc-900">{label ?? <Bar width={160} className="h-3 bg-zinc-300" />}</span>
        <Icon name="X" className="ml-auto size-4 text-zinc-500" />
      </div>
      <Children node={node} direction="col" className="min-h-0 flex-1 gap-3 overflow-hidden p-4" />
    </div>
  );
}

function Overlay({ node }: { node: WfNode }) {
  if (node.kind === "toast") {
    return (
      <div className="absolute bottom-5 right-5 z-30">
        <NodeList nodes={[node]} direction="col" />
      </div>
    );
  }
  const drawer = node.kind === "drawer";
  const width = length(node.props.w) ?? (drawer ? 400 : 480);
  // La largeur va au cadre du calque, pas au nœud lui-même.
  const { w: _width, ...props } = node.props;
  return (
    <div className={cn("absolute inset-0 z-30 flex bg-zinc-900/30", drawer ? (has(node, "left") ? "justify-start" : "justify-end") : "items-center justify-center p-8")}>
      <div style={{ width }} className={cn(drawer ? "h-full [&>div]:h-full [&>div>div]:rounded-none" : "max-h-full")}>
        <NodeList nodes={[{ ...node, props }]} direction="col" />
      </div>
    </div>
  );
}

// ── Écran ─────────────────────────────────────────────────────────────────

export type ScreenViewProps = {
  screen: Screen;
  mode?: Mode;
  onLink?: (target: string) => void;
  selectedKey?: string | null;
  onSelect?: (node: WfNode) => void;
  feedback?: Map<number, number>;
  /** Pas de clic du tout (vignettes). */
  inert?: boolean;
};

export function ScreenView({ screen, mode = "prototype", onLink, selectedKey = null, onSelect, feedback, inert }: ScreenViewProps) {
  const [flash, setFlash] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useLayoutEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  const ctx: RenderContext = {
    mode,
    onLink: onLink ?? (() => {}),
    selectedKey,
    onSelect: onSelect ?? (() => {}),
    showHotspots: flash,
    feedback: feedback ?? new Map(),
  };
  return (
    <Ctx.Provider value={ctx}>
      <div
        className={cn("wf relative flex flex-col overflow-hidden bg-white font-sans text-[13px] leading-normal text-zinc-700 antialiased", inert && "pointer-events-none")}
        style={{ width: screen.width, minHeight: screen.height, height: screen.fixed ? screen.height : undefined }}
        onClick={() => {
          // Un clic à côté montre où l'on peut cliquer.
          if (mode !== "prototype") return;
          setFlash(true);
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => setFlash(false), 700);
        }}
      >
        <NodeList nodes={screen.children} direction="col" />
        {screen.overlays.map((overlay) => (
          <Overlay key={overlay.key} node={overlay} />
        ))}
      </div>
    </Ctx.Provider>
  );
}

/** Met un contenu de largeur fixe à l'échelle de son conteneur. */
export function Scaled({ width, zoom, maxScale = 1, children, className }: { width: number; zoom?: number; maxScale?: number; children: ReactNode; className?: string }) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState(width);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const outerElement = outer.current;
    const innerElement = inner.current;
    if (!outerElement || !innerElement) return;
    const measure = () => {
      setAvailable(outerElement.clientWidth);
      setHeight(innerElement.offsetHeight);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(outerElement);
    observer.observe(innerElement);
    return () => observer.disconnect();
  }, []);
  const scale = zoom ?? Math.max(0.05, Math.min(maxScale, available / width));
  return (
    <div ref={outer} className={cn("w-full", className)}>
      <div style={{ width: width * scale, height: height * scale }} className="relative">
        <div ref={inner} style={{ width, transform: `scale(${scale})`, transformOrigin: "0 0" }} className="absolute left-0 top-0">
          {children}
        </div>
      </div>
    </div>
  );
}
