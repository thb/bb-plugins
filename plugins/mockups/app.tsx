// bb-plugin-mockups — frontend.
//
// 1. La page « Mockups » de la sidebar : à gauche les maquettes ; en haut les
//    écrans ; au centre l'écran en fil de fer, cliquable comme un prototype ;
//    à droite les notes, le parcours et les retours. Le source s'édite dans
//    la page, avec l'aperçu à côté.
// 2. Les blocs ```mockup des réponses d'agent, rendus en fil de fer dans le
//    chat, avec un bouton pour les enregistrer.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import {
  definePluginApp,
  useBbNavigate,
  useRealtime,
  useRpc,
  type ExperimentalCodeFenceRendererProps,
  type PluginNavPanelProps,
} from "@get-bb/plugin-sdk/app";
import type { Feedback, MockupMeta, MockupRecord, ProjectRef, rpcContract, VersionInfo } from "./server";
import { DEVICES, describeNode, flowGaps, flowLinks, parseMockup, walk, type Diagnostic, type MockupDoc, type Screen, type WfNode } from "./dsl";
import { Scaled, ScreenView, type Mode } from "./render";
import { Button } from "@/components/ui/button";
import { WfIcon as Icon } from "./icons";
import { cn } from "@/lib/utils";

const PANEL_PATH = "mockups";
const CHANGED = "mockups-changed";

const errorText = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

function timeAgo(at: number): string {
  const minutes = Math.round((Date.now() - at) / 60_000);
  if (minutes < 1) return "à l'instant";
  if (minutes < 60) return `il y a ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `il y a ${hours} h`;
  return new Date(at).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
}

const BY: Record<string, string> = { agent: "un agent", page: "toi", chat: "le chat" };

const deviceIcon = (screen: Screen) => (screen.device === "mobile" ? "Smartphone" : screen.device === "tablet" ? "Tablet" : "Monitor");

function screenNotes(screen: Screen): WfNode[] {
  const notes: WfNode[] = [];
  walk([...screen.children, ...screen.overlays], (node) => {
    if (node.noteNumber !== null) notes.push(node);
  });
  return notes;
}

// ── Données ───────────────────────────────────────────────────────────────

function useMockupList() {
  const rpc = useRpc<typeof rpcContract>();
  const [data, setData] = useState<{ mockups: MockupMeta[]; projects: ProjectRef[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    rpc.call("list", null).then(
      (next) => {
        setData(next);
        setError(null);
      },
      (cause: unknown) => setError(errorText(cause)),
    );
  }, [rpc]);
  useEffect(load, [load]);
  useRealtime(CHANGED, load);
  return { data, error };
}

type Loaded = { mockup: MockupRecord; feedback: Feedback[]; versions: VersionInfo[] };

function useMockup(id: string) {
  const rpc = useRpc<typeof rpcContract>();
  const [data, setData] = useState<Loaded | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    rpc.call("get", { id }).then(
      (next) => {
        setData(next);
        setError(null);
      },
      (cause: unknown) => setError(errorText(cause)),
    );
  }, [rpc, id]);
  useEffect(load, [load]);
  useRealtime(CHANGED, (payload) => {
    if (typeof payload === "object" && payload !== null && (payload as { id?: unknown }).id === id) load();
  });
  return { data, error, reload: load };
}

// ── Page ──────────────────────────────────────────────────────────────────

type Go = (mockup: string | null, screen?: string | null) => void;

function MockupsPage({ subPath }: PluginNavPanelProps) {
  const [mockupId = null, screenId = null] = subPath.split("/").filter(Boolean).map(decodeURIComponent);
  const navigate = useBbNavigate();
  const go = useCallback<Go>(
    (mockup, screen) => navigate.toPluginPanel(PANEL_PATH, { subPath: [mockup, screen].filter(Boolean).join("/") }),
    [navigate],
  );
  const { data: list, error: listError } = useMockupList();

  return (
    <div className="flex h-full min-h-0 flex-1">
      <aside className="flex w-60 shrink-0 flex-col overflow-y-auto border-r border-border">
        <MockupList list={list} error={listError} selected={mockupId} onSelect={(id) => go(id)} />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        {mockupId ? <MockupView key={mockupId} id={mockupId} screenId={screenId} go={go} /> : <Welcome empty={list?.mockups.length === 0} />}
      </div>
    </div>
  );
}

function MockupList({
  list,
  error,
  selected,
  onSelect,
}: {
  list: { mockups: MockupMeta[]; projects: ProjectRef[] } | null;
  error: string | null;
  selected: string | null;
  onSelect: (id: string) => void;
}) {
  const [filter, setFilter] = useState("");
  if (error) return <p className="p-3 text-sm text-destructive">{error}</p>;
  if (!list) return <p className="p-3 text-sm text-muted-foreground">Chargement…</p>;
  const needle = filter.trim().toLowerCase();
  const shown = list.mockups.filter((meta) => !needle || meta.title.toLowerCase().includes(needle) || meta.id.includes(needle));
  const groups = new Map<string, MockupMeta[]>();
  for (const meta of shown) {
    const name = list.projects.find((project) => project.id === meta.project)?.name ?? "Sans projet";
    groups.set(name, [...(groups.get(name) ?? []), meta]);
  }
  return (
    <div className="flex flex-col gap-3 p-2">
      {list.mockups.length > 6 ? (
        <input
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          placeholder="Filtrer…"
          className="h-8 rounded-md border border-input bg-transparent px-2 text-sm outline-none focus:ring-1 focus:ring-ring"
        />
      ) : null}
      {list.mockups.length === 0 ? <p className="px-2 py-1 text-sm text-muted-foreground">Aucune maquette.</p> : null}
      {[...groups].map(([name, mockups]) => (
        <div key={name} className="flex flex-col gap-0.5">
          <div className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{name}</div>
          {mockups.map((meta) => (
            <button
              key={meta.id}
              type="button"
              onClick={() => onSelect(meta.id)}
              className={cn("flex flex-col items-start gap-0.5 rounded-md px-2 py-1.5 text-left text-sm hover:bg-state-hover", selected === meta.id && "bg-state-active")}
            >
              <span className="w-full truncate font-medium">{meta.title}</span>
              <span className="text-xs text-muted-foreground">
                {meta.screens} écran{meta.screens > 1 ? "s" : ""} · {timeAgo(meta.updatedAt)}
                {meta.warnings > 0 ? ` · ${meta.warnings} ⚠` : ""}
              </span>
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

function Welcome({ empty }: { empty: boolean }) {
  return (
    <div className="flex h-full items-center justify-center p-8">
      <div className="max-w-lg space-y-3 text-sm text-muted-foreground">
        <h2 className="text-base font-semibold text-foreground">Maquettes fil de fer</h2>
        <p>
          {empty ? "Aucune maquette pour l'instant. " : "Choisis une maquette à gauche. "}
          Demande à un agent de dessiner une fonctionnalité, par exemple :
        </p>
        <p className="rounded-md border border-border bg-muted/40 p-3 italic text-foreground">
          « Fais une maquette des écrans pour planifier une intervention depuis la liste des demandes, et note les questions d'ergonomie. »
        </p>
        <p>
          L'agent écrit les écrans dans un petit langage texte (<code>bb mockups elements</code>) et les enregistre avec <code>bb mockups save</code>. Ici,
          tu cliques dans les écrans comme dans un prototype, tu inspectes un élément et tu laisses des retours que l'agent relit avec{" "}
          <code>bb mockups feedback</code>.
        </p>
      </div>
    </div>
  );
}

// ── Une maquette ──────────────────────────────────────────────────────────

type Editing = { source: string; base: number; line: number | null };

function MockupView({ id, screenId, go }: { id: string; screenId: string | null; go: Go }) {
  const rpc = useRpc<typeof rpcContract>();
  const { data, error, reload } = useMockup(id);
  const [mode, setMode] = useState<Mode>("prototype");
  const [zoom, setZoom] = useState<"fit" | "1">("fit");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const source = editing?.source ?? data?.mockup.source ?? "";
  const doc = useMemo(() => parseMockup(source), [source]);

  useEffect(() => setSelectedKey(null), [screenId]);

  if (error) return <Centered>{error}</Centered>;
  if (data === undefined) return <Centered>Chargement…</Centered>;
  if (data === null) return <Centered>Cette maquette n'existe plus.</Centered>;

  const { mockup, feedback, versions } = data;
  // L'écran affiché : celui de l'URL ; en édition sans écran choisi, le premier.
  const screen = doc.screens.find((candidate) => candidate.id === screenId) ?? (editing ? doc.screens[0] : undefined) ?? null;
  const selectedNode = screen && selectedKey ? findNode(screen, selectedKey) : null;
  const feedbackByLine = new Map<number, number>();
  for (const entry of feedback) {
    if (!entry.resolved && entry.line !== null && entry.screen === screen?.id) feedbackByLine.set(entry.line, (feedbackByLine.get(entry.line) ?? 0) + 1);
  }

  const follow = (target: string) => {
    if (target === "back") window.history.back();
    else if (doc.screens.some((candidate) => candidate.id === target)) go(id, target);
  };

  const openEditor = (line: number | null) => {
    setSaveError(null);
    setEditing({ source: mockup.source, base: mockup.updatedAt, line });
  };

  const save = async () => {
    if (!editing) return;
    setSaveError(null);
    try {
      await rpc.call("save", { id, source: editing.source, by: "page", baseUpdatedAt: editing.base });
      setEditing(null);
      reload();
    } catch (cause) {
      setSaveError(errorText(cause));
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
        <button type="button" className="min-w-0 truncate text-sm font-semibold hover:underline" onClick={() => go(id)} title="Vue d'ensemble">
          {mockup.title}
        </button>
        {screen ? (
          <>
            <span className="text-muted-foreground">›</span>
            <span className="truncate text-sm">{screen.title}</span>
            <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
              {DEVICES[screen.device].label} · {screen.width} px
            </span>
          </>
        ) : null}
        <div className="ml-auto flex items-center gap-1.5">
          {screen ? (
            <>
              <Segmented
                value={mode}
                onChange={(value) => {
                  setMode(value);
                  setSelectedKey(null);
                }}
                options={[
                  { value: "prototype", label: "Prototype", icon: "MousePointerClick" },
                  { value: "inspect", label: "Inspecter", icon: "Crosshair" },
                ]}
              />
              <Segmented
                value={zoom}
                onChange={setZoom}
                options={[
                  { value: "fit", label: "Ajuster" },
                  { value: "1", label: "100 %" },
                ]}
              />
            </>
          ) : null}
          <Button size="sm" variant={editing ? "secondary" : "ghost"} onClick={() => (editing ? setEditing(null) : openEditor(null))}>
            <Icon name="Code" className="size-4" />
            Source
          </Button>
        </div>
      </div>

      <div className="flex items-center gap-1 overflow-x-auto border-b border-border px-3 py-1.5">
        <ScreenTab active={!screen} onClick={() => go(id)} icon="LayoutGrid">
          Vue d'ensemble
        </ScreenTab>
        {doc.screens.map((candidate) => (
          <ScreenTab key={candidate.id} active={screen?.id === candidate.id} onClick={() => go(id, candidate.id)} icon={deviceIcon(candidate)}>
            {candidate.title}
          </ScreenTab>
        ))}
      </div>

      <div className="flex min-h-0 flex-1">
        {editing ? (
          <SourceEditor
            editing={editing}
            diagnostics={doc.diagnostics}
            onChange={(next) => setEditing({ ...editing, source: next, line: null })}
            onSave={() => void save()}
            onClose={() => setEditing(null)}
            onReload={() => openEditor(null)}
            dirty={editing.source !== mockup.source}
            stale={editing.base !== mockup.updatedAt}
            error={saveError}
          />
        ) : null}
        <main className="min-w-0 flex-1 overflow-auto bg-muted/40">
          {screen ? (
            <div className="p-6">
              <div
                className={cn("mx-auto overflow-hidden rounded-md shadow-lg ring-1 ring-black/10", zoom === "1" && "w-fit")}
                style={zoom === "fit" ? { maxWidth: screen.width } : undefined}
              >
                <Scaled width={screen.width} zoom={zoom === "1" ? 1 : undefined}>
                  <ScreenView
                    screen={screen}
                    mode={mode}
                    onLink={follow}
                    selectedKey={selectedKey}
                    onSelect={(node) => setSelectedKey(node.key)}
                    feedback={feedbackByLine}
                  />
                </Scaled>
              </div>
              <p className="mt-3 text-center text-xs text-muted-foreground">
                {mode === "prototype"
                  ? "Clique sur les éléments pour suivre le parcours. Un clic dans le vide montre les zones cliquables."
                  : "Clique sur un élément pour le sélectionner et y laisser un retour."}
              </p>
            </div>
          ) : (
            <Overview doc={doc} feedback={feedback} onOpen={(target) => go(id, target)} />
          )}
        </main>
        {!editing ? (
          <SidePanel
            mockup={mockup}
            doc={doc}
            screen={screen}
            selected={selectedNode}
            feedback={feedback}
            versions={versions}
            onSelectNode={(node) => {
              setMode("inspect");
              setSelectedKey(node.key);
              requestAnimationFrame(() => document.querySelector(`[data-wf-key="${CSS.escape(node.key)}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" }));
            }}
            onClearSelection={() => setSelectedKey(null)}
            onOpenScreen={(target) => go(id, target)}
            onEditLine={openEditor}
            onDeleted={() => go(null)}
          />
        ) : null}
      </div>
    </div>
  );
}

function findNode(screen: Screen, key: string): WfNode | null {
  let found: WfNode | null = null;
  walk([...screen.children, ...screen.overlays], (node) => {
    if (node.key === key) found = node;
  });
  return found;
}

function ScreenTab({ active, onClick, icon, children }: { active: boolean; onClick: () => void; icon: string; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-xs",
        active ? "bg-state-active font-medium text-foreground" : "text-muted-foreground hover:bg-state-hover hover:text-foreground",
      )}
    >
      <Icon name={icon} className="size-3.5" />
      {children}
    </button>
  );
}

function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (value: T) => void; options: { value: T; label: string; icon?: string }[] }) {
  return (
    <div className="flex items-center rounded-md border border-border p-0.5">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          onClick={() => onChange(option.value)}
          className={cn(
            "flex h-7 items-center gap-1.5 rounded px-2 text-xs",
            value === option.value ? "bg-state-active font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {option.icon ? <Icon name={option.icon} className="size-3.5" /> : null}
          {option.label}
        </button>
      ))}
    </div>
  );
}

function Centered({ children }: { children: ReactNode }) {
  return <div className="flex h-full flex-1 items-center justify-center p-6 text-sm text-muted-foreground">{children}</div>;
}

// ── Vue d'ensemble ────────────────────────────────────────────────────────

function Overview({ doc, feedback, onOpen }: { doc: MockupDoc; feedback: Feedback[]; onOpen: (screen: string) => void }) {
  const links = flowLinks(doc);
  const gaps = flowGaps(doc);
  const open = feedback.filter((entry) => !entry.resolved);
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5 p-6">
      {doc.description ? <p className="max-w-3xl whitespace-pre-line text-sm text-muted-foreground">{doc.description}</p> : null}
      <Diagnostics diagnostics={doc.diagnostics} />
      {gaps.unreachable.length > 0 || open.length > 0 ? (
        <div className="flex flex-wrap gap-2 text-xs">
          {gaps.unreachable.length > 0 ? (
            <span className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-amber-700 dark:text-amber-300">
              Aucun lien n'amène à : {gaps.unreachable.join(", ")}
            </span>
          ) : null}
          {open.length > 0 ? (
            <span className="rounded-md border border-blue-500/40 bg-blue-500/10 px-2 py-1 text-blue-700 dark:text-blue-300">
              {open.length} retour{open.length > 1 ? "s" : ""} à traiter
            </span>
          ) : null}
        </div>
      ) : null}
      <div className="grid gap-5" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))" }}>
        {doc.screens.map((screen, index) => {
          const outgoing = [...new Set(links.filter((link) => link.from === screen.id && link.to !== screen.id).map((link) => link.to))];
          const notes = screen.notes.length + screenNotes(screen).length;
          const screenFeedback = open.filter((entry) => entry.screen === screen.id).length;
          return (
            <button
              key={screen.id}
              type="button"
              onClick={() => onOpen(screen.id)}
              className="flex flex-col gap-2 rounded-lg border border-border bg-background p-3 text-left hover:border-foreground/30 hover:shadow-md"
            >
              <div className="flex items-center gap-2">
                <span className="flex size-5 items-center justify-center rounded-full bg-muted text-[11px] font-semibold">{index + 1}</span>
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{screen.title}</span>
                <Icon name={deviceIcon(screen)} className="size-3.5 text-muted-foreground" />
              </div>
              <div className="max-h-60 overflow-hidden rounded border border-border bg-white">
                <Scaled width={screen.width}>
                  <ScreenView screen={screen} inert />
                </Scaled>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                {outgoing.length > 0 ? <span>→ {outgoing.join(", ")}</span> : <span className="italic">aucun lien sortant</span>}
                {notes > 0 ? <span className="text-amber-600 dark:text-amber-400">{notes} note{notes > 1 ? "s" : ""}</span> : null}
                {screenFeedback > 0 ? <span className="text-blue-600 dark:text-blue-400">{screenFeedback} retour{screenFeedback > 1 ? "s" : ""}</span> : null}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Diagnostics({ diagnostics, onLine }: { diagnostics: Diagnostic[]; onLine?: (line: number) => void }) {
  if (diagnostics.length === 0) return null;
  return (
    <ul className="flex flex-col gap-0.5 text-xs">
      {diagnostics.map((diagnostic, index) => (
        <li key={index}>
          <button
            type="button"
            disabled={!onLine}
            onClick={() => onLine?.(diagnostic.line)}
            className={cn("text-left", diagnostic.level === "error" ? "text-destructive" : "text-amber-700 dark:text-amber-400", onLine && "hover:underline")}
          >
            {diagnostic.level === "error" ? "✗" : "⚠"} ligne {diagnostic.line} : {diagnostic.message}
          </button>
        </li>
      ))}
    </ul>
  );
}

// ── Panneau latéral ───────────────────────────────────────────────────────

function SidePanel({
  mockup,
  doc,
  screen,
  selected,
  feedback,
  versions,
  onSelectNode,
  onClearSelection,
  onOpenScreen,
  onEditLine,
  onDeleted,
}: {
  mockup: MockupRecord;
  doc: MockupDoc;
  screen: Screen | null;
  selected: WfNode | null;
  feedback: Feedback[];
  versions: VersionInfo[];
  onSelectNode: (node: WfNode) => void;
  onClearSelection: () => void;
  onOpenScreen: (screen: string) => void;
  onEditLine: (line: number) => void;
  onDeleted: () => void;
}) {
  const notes = screen ? screenNotes(screen) : [];
  const links = flowLinks(doc);
  const outgoing = screen ? links.filter((link) => link.from === screen.id) : [];
  const incoming = screen ? [...new Set(links.filter((link) => link.to === screen.id && link.from !== screen.id).map((link) => link.from))] : [];
  const screenTitle = (screenId: string) => doc.screens.find((candidate) => candidate.id === screenId)?.title ?? `${screenId} ?`;

  return (
    <aside className="flex w-80 shrink-0 flex-col gap-5 overflow-y-auto border-l border-border p-4 text-sm">
      {selected ? (
        <Section title="Élément" action={<IconButton icon="X" label="Désélectionner" onClick={onClearSelection} />}>
          <div className="font-medium">{describeNode(selected)}</div>
          <div className="flex flex-wrap gap-1 text-xs text-muted-foreground">
            {selected.from ? <Chip>composant {selected.from}</Chip> : null}
            {selected.link ? <Chip>→ {selected.link}</Chip> : null}
            {selected.flags.map((flag) => (
              <Chip key={flag}>{flag}</Chip>
            ))}
            {Object.entries(selected.props).map(([key, value]) => (
              <Chip key={key}>
                {key}={value}
              </Chip>
            ))}
          </div>
          {selected.notes.map((note, index) => (
            <p key={index} className="rounded-md bg-amber-500/10 px-2 py-1.5 text-xs">
              {note}
            </p>
          ))}
          <button type="button" className="self-start text-xs text-muted-foreground hover:text-foreground hover:underline" onClick={() => onEditLine(selected.line)}>
            Ligne {selected.line} du source
          </button>
        </Section>
      ) : null}

      {screen ? (
        <Section title="Notes">
          {screen.notes.length === 0 && notes.length === 0 ? <p className="text-xs text-muted-foreground">Aucune note sur cet écran.</p> : null}
          {screen.notes.map((note, index) => (
            <p key={`s${index}`} className="whitespace-pre-line text-[13px] text-muted-foreground">
              {note}
            </p>
          ))}
          {notes.map((node) => (
            <button key={node.key} type="button" onClick={() => onSelectNode(node)} className="flex gap-2 rounded-md p-1 text-left hover:bg-state-hover">
              <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-amber-400 text-[10px] font-bold text-amber-950">{node.noteNumber}</span>
              <span className="min-w-0 text-[13px]">
                <span className="text-xs text-muted-foreground">{describeNode(node)}</span>
                <br />
                {node.notes.join(" / ")}
              </span>
            </button>
          ))}
        </Section>
      ) : null}

      {screen ? (
        <Section title="Parcours">
          {incoming.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
              Arrive de
              {incoming.map((from) => (
                <LinkChip key={from} onClick={() => onOpenScreen(from)}>
                  {screenTitle(from)}
                </LinkChip>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">Aucun lien n'amène ici.</p>
          )}
          {outgoing.length > 0 ? (
            <ul className="flex flex-col gap-1">
              {outgoing.map((link, index) => (
                <li key={index} className="flex items-center gap-1.5 text-xs">
                  <span className="min-w-0 truncate text-muted-foreground">{link.via}</span>
                  <span>→</span>
                  {link.to === "back" ? <span>retour</span> : <LinkChip onClick={() => onOpenScreen(link.to)}>{screenTitle(link.to)}</LinkChip>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-muted-foreground">Rien ne part de cet écran.</p>
          )}
        </Section>
      ) : null}

      <FeedbackSection mockupId={mockup.id} screen={screen} selected={selected} feedback={feedback.filter((entry) => !screen || entry.screen === screen.id)} />

      {!screen ? <MockupSettings mockup={mockup} versions={versions} onDeleted={onDeleted} /> : null}
    </aside>
  );
}

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function Chip({ children }: { children: ReactNode }) {
  return <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px]">{children}</span>;
}

function LinkChip({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="rounded bg-blue-500/10 px-1.5 py-0.5 text-blue-700 hover:bg-blue-500/20 dark:text-blue-300">
      {children}
    </button>
  );
}

function IconButton({ icon, label, onClick }: { icon: string; label: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="rounded p-1 text-muted-foreground hover:bg-state-hover hover:text-foreground">
      <Icon name={icon} className="size-3.5" />
    </button>
  );
}

function FeedbackSection({ mockupId, screen, selected, feedback }: { mockupId: string; screen: Screen | null; selected: WfNode | null; feedback: Feedback[] }) {
  const rpc = useRpc<typeof rpcContract>();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [showResolved, setShowResolved] = useState(false);
  const shown = feedback.filter((entry) => showResolved || !entry.resolved);
  const resolvedCount = feedback.filter((entry) => entry.resolved).length;
  const report = (cause: unknown) => setError(errorText(cause));

  const add = async () => {
    if (!screen || !text.trim()) return;
    try {
      await rpc.call("addFeedback", { id: mockupId, screen: screen.id, line: selected?.line ?? null, element: selected ? describeNode(selected) : null, text });
      setText("");
      setError(null);
    } catch (cause) {
      report(cause);
    }
  };

  return (
    <Section
      title="Retours"
      action={
        resolvedCount > 0 ? (
          <button type="button" className="text-xs text-muted-foreground hover:text-foreground" onClick={() => setShowResolved(!showResolved)}>
            {showResolved ? "Masquer les traités" : `${resolvedCount} traité${resolvedCount > 1 ? "s" : ""}`}
          </button>
        ) : null
      }
    >
      {shown.length === 0 ? <p className="text-xs text-muted-foreground">{screen ? "Aucun retour sur cet écran." : "Aucun retour."}</p> : null}
      {shown.map((entry) => (
        <div key={entry.id} className={cn("flex flex-col gap-1 rounded-md border border-border p-2", entry.resolved && "opacity-60")}>
          <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
            <span className="min-w-0 flex-1 truncate">
              {screen ? "" : `${entry.screen} › `}
              {entry.element ?? "écran"} · {timeAgo(entry.createdAt)}
            </span>
            <IconButton
              icon={entry.resolved ? "RotateCcw" : "Check"}
              label={entry.resolved ? "Rouvrir" : "Marquer traité"}
              onClick={() => void rpc.call("setFeedbackResolved", { id: mockupId, feedbackId: entry.id, resolved: !entry.resolved }).catch(report)}
            />
            <IconButton icon="Trash2" label="Supprimer" onClick={() => void rpc.call("deleteFeedback", { id: mockupId, feedbackId: entry.id }).catch(report)} />
          </div>
          <p className={cn("whitespace-pre-line text-[13px]", entry.resolved && "line-through")}>{entry.text}</p>
        </div>
      ))}
      {screen ? (
        <div className="flex flex-col gap-1.5">
          <textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void add();
            }}
            rows={3}
            placeholder={selected ? `Retour sur ${describeNode(selected)}…` : "Retour sur l'écran… (Inspecter pour viser un élément)"}
            className="w-full resize-y rounded-md border border-input bg-transparent px-2 py-1.5 text-[13px] outline-none focus:ring-1 focus:ring-ring"
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-muted-foreground">L'agent les lit avec bb mockups feedback.</span>
            <Button size="sm" variant="secondary" disabled={!text.trim()} onClick={() => void add()}>
              Ajouter
            </Button>
          </div>
        </div>
      ) : null}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </Section>
  );
}

function MockupSettings({ mockup, versions, onDeleted }: { mockup: MockupRecord; versions: VersionInfo[]; onDeleted: () => void }) {
  const rpc = useRpc<typeof rpcContract>();
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const report = (cause: unknown) => setError(errorText(cause));
  return (
    <Section title="Maquette">
      <p className="text-xs text-muted-foreground">
        <code>{mockup.id}</code> · modifiée {timeAgo(mockup.updatedAt)} par {BY[mockup.updatedBy] ?? mockup.updatedBy}
      </p>
      {versions.length > 0 ? (
        <details className="text-xs">
          <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
            {versions.length} version{versions.length > 1 ? "s" : ""} précédente{versions.length > 1 ? "s" : ""}
          </summary>
          <ul className="mt-1 flex flex-col gap-0.5">
            {versions.map((version) => (
              <li key={version.index} className="flex items-center gap-2">
                <span className="flex-1 text-muted-foreground">
                  {new Date(version.at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })} · {BY[version.by] ?? version.by} · {version.lines} l.
                </span>
                <button type="button" className="hover:underline" onClick={() => void rpc.call("restore", { id: mockup.id, index: version.index }).catch(report)}>
                  Restaurer
                </button>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {confirmDelete ? (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span>Supprimer la maquette et ses retours ?</span>
          <Button size="sm" variant="destructive" onClick={() => void rpc.call("remove", { id: mockup.id }).then(onDeleted, report)}>
            Supprimer
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>
            Annuler
          </Button>
        </div>
      ) : (
        <button type="button" className="self-start text-xs text-muted-foreground hover:text-destructive" onClick={() => setConfirmDelete(true)}>
          Supprimer…
        </button>
      )}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </Section>
  );
}

// ── Éditeur ───────────────────────────────────────────────────────────────

const LINE_HEIGHT = 18;

function SourceEditor({
  editing,
  diagnostics,
  onChange,
  onSave,
  onClose,
  onReload,
  dirty,
  stale,
  error,
}: {
  editing: Editing;
  diagnostics: Diagnostic[];
  onChange: (source: string) => void;
  onSave: () => void;
  onClose: () => void;
  onReload: () => void;
  dirty: boolean;
  stale: boolean;
  error: string | null;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const goToLine = useCallback((line: number) => {
    const textarea = ref.current;
    if (!textarea) return;
    const lines = textarea.value.split("\n");
    const start = lines.slice(0, line - 1).reduce((sum, text) => sum + text.length + 1, 0);
    textarea.focus();
    textarea.setSelectionRange(start, start + (lines[line - 1]?.length ?? 0));
    textarea.scrollTop = Math.max(0, (line - 6) * LINE_HEIGHT);
  }, []);
  useEffect(() => {
    if (editing.line !== null) goToLine(editing.line);
  }, [editing.line, goToLine]);
  const hasErrors = diagnostics.some((diagnostic) => diagnostic.level === "error");

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "s" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      if (!hasErrors && dirty) onSave();
    } else if (event.key === "Tab" && !event.shiftKey) {
      // Tab indente de deux espaces au lieu de quitter le champ.
      event.preventDefault();
      const textarea = event.currentTarget;
      const { selectionStart, selectionEnd, value } = textarea;
      onChange(`${value.slice(0, selectionStart)}  ${value.slice(selectionEnd)}`);
      requestAnimationFrame(() => textarea.setSelectionRange(selectionStart + 2, selectionStart + 2));
    }
  };

  return (
    <div className="flex w-[42%] min-w-80 max-w-2xl flex-col border-r border-border">
      {stale ? (
        <div className="flex flex-wrap items-center gap-2 border-b border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-800 dark:text-amber-300">
          La maquette a été modifiée entre-temps.
          <button type="button" className="font-medium underline" onClick={onReload}>
            Repartir de la dernière version
          </button>
        </div>
      ) : null}
      <textarea
        ref={ref}
        value={editing.source}
        spellCheck={false}
        wrap="off"
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKeyDown}
        className="min-h-0 flex-1 resize-none overflow-auto whitespace-pre bg-background p-3 font-mono text-[12px] outline-none"
        style={{ lineHeight: `${LINE_HEIGHT}px`, tabSize: 2 }}
      />
      <div className="flex flex-col gap-2 border-t border-border p-3">
        <div className="max-h-32 overflow-y-auto">
          <Diagnostics diagnostics={diagnostics} onLine={goToLine} />
        </div>
        {error ? <p className="whitespace-pre-line text-xs text-destructive">{error}</p> : null}
        <div className="flex items-center gap-2">
          <span className="flex-1 text-[11px] text-muted-foreground">⌘S enregistre · l'aperçu suit la frappe</span>
          <Button size="sm" variant="ghost" onClick={onClose}>
            Fermer
          </Button>
          <Button size="sm" disabled={!dirty || hasErrors} onClick={onSave}>
            Enregistrer
          </Button>
        </div>
      </div>
    </div>
  );
}

// ── Bloc ```mockup dans le chat ───────────────────────────────────────────

function MockupFence({ code, status, Original }: ExperimentalCodeFenceRendererProps) {
  const rpc = useRpc<typeof rpcContract>();
  const navigate = useBbNavigate();
  const doc = useMemo(() => (status === "streaming" ? null : parseMockup(code)), [code, status]);
  const [screenId, setScreenId] = useState<string | null>(null);
  const [trail, setTrail] = useState<string[]>([]);
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showSource, setShowSource] = useState(false);

  if (!doc) return <Original />;
  if (doc.screens.length === 0 || doc.diagnostics.some((diagnostic) => diagnostic.level === "error")) {
    return (
      <div className="flex flex-col gap-1">
        <Original />
        <Diagnostics diagnostics={doc.diagnostics} />
      </div>
    );
  }
  const screen = doc.screens.find((candidate) => candidate.id === screenId) ?? doc.screens[0]!;
  const notes = screenNotes(screen);

  const follow = (target: string) => {
    if (target === "back") {
      setScreenId(trail[trail.length - 1] ?? null);
      setTrail(trail.slice(0, -1));
    } else if (doc.screens.some((candidate) => candidate.id === target)) {
      setTrail([...trail, screen.id]);
      setScreenId(target);
    }
  };

  const save = async () => {
    try {
      const { mockup } = await rpc.call("save", { source: code, by: "chat" });
      setSaved(mockup.id);
      setError(null);
    } catch (cause) {
      setError(errorText(cause));
    }
  };

  return (
    <div className="my-2 flex flex-col overflow-hidden rounded-lg border border-border">
      <div className="flex flex-wrap items-center gap-1 border-b border-border bg-muted/40 px-2 py-1.5">
        <Icon name="PanelsTopLeft" className="size-4 text-muted-foreground" />
        <span className="mr-2 text-sm font-medium">{doc.title ?? "Maquette"}</span>
        {doc.screens.map((candidate) => (
          <ScreenTab key={candidate.id} active={candidate.id === screen.id} onClick={() => setScreenId(candidate.id)} icon={deviceIcon(candidate)}>
            {candidate.title}
          </ScreenTab>
        ))}
        <div className="ml-auto flex items-center gap-1">
          <Button size="sm" variant={showSource ? "secondary" : "ghost"} onClick={() => setShowSource(!showSource)} aria-label="Source">
            <Icon name="Code" className="size-4" />
          </Button>
          {saved ? (
            <Button size="sm" variant="secondary" onClick={() => navigate.toPluginPanel(PANEL_PATH, { subPath: `${saved}/${screen.id}` })}>
              Ouvrir dans Mockups
            </Button>
          ) : (
            <Button size="sm" variant="secondary" onClick={() => void save()}>
              Enregistrer
            </Button>
          )}
        </div>
      </div>
      {showSource ? (
        <Original />
      ) : (
        <div className="bg-muted/30 p-3">
          <div className="mx-auto overflow-hidden rounded shadow ring-1 ring-black/10" style={{ maxWidth: screen.width }}>
            <Scaled width={screen.width}>
              <ScreenView screen={screen} onLink={follow} />
            </Scaled>
          </div>
        </div>
      )}
      {screen.notes.length > 0 || notes.length > 0 ? (
        <div className="flex flex-col gap-1 border-t border-border px-3 py-2 text-xs">
          {screen.notes.map((note, index) => (
            <p key={`s${index}`} className="text-muted-foreground">
              {note}
            </p>
          ))}
          {notes.map((node) => (
            <p key={node.key} className="flex gap-2">
              <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-amber-400 text-[9px] font-bold text-amber-950">{node.noteNumber}</span>
              <span>{node.notes.join(" / ")}</span>
            </p>
          ))}
        </div>
      ) : null}
      {error ? <p className="whitespace-pre-line border-t border-border px-3 py-2 text-xs text-destructive">{error}</p> : null}
    </div>
  );
}

export default definePluginApp((app) => {
  app.slots.navPanel({
    id: "mockups",
    title: "Mockups",
    icon: "mockups/mockups",
    path: PANEL_PATH,
    component: MockupsPage,
  });
  app.slots.experimental_codeFenceRenderer({
    id: "mockup-fence",
    languages: ["mockup", "wireframe"],
    component: MockupFence,
  });
});
