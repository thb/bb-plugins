// Icônes du plugin : un trait de 2 px dans une grille 24×24, dans l'esprit de
// Lucide. Le jeu d'icônes de bb est restreint ; les maquettes ont besoin des
// icônes d'interface courantes (`icon Calendar`, `button icon=Plus`).
import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

const c = (cx: number, cy: number, r: number) => `<circle cx="${cx}" cy="${cy}" r="${r}"/>`;
const p = (...ds: string[]) => ds.map((d) => `<path d="${d}"/>`).join("");
const r = (x: number, y: number, w: number, h: number, rx = 2) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}"/>`;

const FILE = "M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z";

const ICONS: Record<string, string> = {
  AlertTriangle: p("m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z", "M12 9v4", "M12 17h.01"),
  ArrowDown: p("M12 5v14", "m19 12-7 7-7-7"),
  ArrowLeft: p("m12 19-7-7 7-7", "M19 12H5"),
  ArrowRight: p("M5 12h14", "m12 5 7 7-7 7"),
  ArrowUp: p("m5 12 7-7 7 7", "M12 19V5"),
  Bell: p("M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9", "M10.3 21a1.94 1.94 0 0 0 3.4 0"),
  Calendar: r(3, 4, 18, 18) + p("M16 2v4", "M8 2v4", "M3 10h18"),
  CalendarPlus: r(3, 4, 18, 18) + p("M16 2v4", "M8 2v4", "M3 10h18", "M12 13v6", "M9 16h6"),
  Camera: p("M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z") + c(12, 13, 3),
  Check: p("M20 6 9 17l-5-5"),
  ChevronDown: p("m6 9 6 6 6-6"),
  ChevronLeft: p("m15 18-6-6 6-6"),
  ChevronRight: p("m9 18 6-6-6-6"),
  ChevronUp: p("m18 15-6-6-6 6"),
  CircleAlert: c(12, 12, 10) + p("M12 8v4", "M12 16h.01"),
  CircleCheck: c(12, 12, 10) + p("m9 12 2 2 4-4"),
  CircleHelp: c(12, 12, 10) + p("M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3", "M12 17h.01"),
  CircleX: c(12, 12, 10) + p("m15 9-6 6", "m9 9 6 6"),
  Clock: c(12, 12, 10) + p("M12 6v6l4 2"),
  Code: p("m16 18 6-6-6-6", "m8 6-6 6 6 6"),
  Copy: r(8, 8, 14, 14) + p("M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"),
  Crosshair: c(12, 12, 10) + p("M22 12h-4", "M6 12H2", "M12 6V2", "M12 22v-4"),
  Download: p("M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4", "m7 10 5 5 5-5", "M12 15V3"),
  Euro: p("M4 10h12", "M4 14h9", "M19 6a7.7 7.7 0 0 0-5.2-2A7.9 7.9 0 0 0 6 12c0 4.4 3.5 8 7.8 8 2 0 3.8-.8 5.2-2"),
  ExternalLink: p("M15 3h6v6", "M10 14 21 3", "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"),
  Eye: p("M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z") + c(12, 12, 3),
  EyeOff: p("M9.88 9.88a3 3 0 1 0 4.24 4.24", "M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68", "M6.61 6.61A13.53 13.53 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61", "m2 2 20 20"),
  File: p(FILE, "M14 2v4a2 2 0 0 0 2 2h4"),
  FileText: p(FILE, "M14 2v4a2 2 0 0 0 2 2h4", "M16 13H8", "M16 17H8", "M10 9H8"),
  Filter: p("M22 3H2l8 9.46V19l4 2v-8.54L22 3z"),
  Folder: p("M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"),
  GripVertical: c(9, 5, 1) + c(9, 12, 1) + c(9, 19, 1) + c(15, 5, 1) + c(15, 12, 1) + c(15, 19, 1),
  Heart: p("M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"),
  Home: p("m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z", "M9 22V12h6v10"),
  Image: r(3, 3, 18, 18) + c(9, 9, 2) + p("m21 15-3.09-3.09a2 2 0 0 0-2.82 0L6 21"),
  Inbox: p("M22 12h-6l-2 3h-4l-2-3H2", "M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"),
  Info: c(12, 12, 10) + p("M12 16v-4", "M12 8h.01"),
  LayoutGrid: r(3, 3, 7, 7, 1) + r(14, 3, 7, 7, 1) + r(14, 14, 7, 7, 1) + r(3, 14, 7, 7, 1),
  Link: p("M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71", "M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"),
  List: p("M8 6h13", "M8 12h13", "M8 18h13", "M3 6h.01", "M3 12h.01", "M3 18h.01"),
  Lock: r(3, 11, 18, 11) + p("M7 11V7a5 5 0 0 1 10 0v4"),
  LogOut: p("M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4", "m16 17 5-5-5-5", "M21 12H9"),
  Mail: r(2, 4, 20, 16) + p("m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"),
  Map: p(
    "M14.1 5.55a2 2 0 0 0 1.8 0l3.66-1.83A1 1 0 0 1 21 4.62v12.76a1 1 0 0 1-.55.9l-4.55 2.27a2 2 0 0 1-1.8 0l-4.2-2.1a2 2 0 0 0-1.8 0l-3.66 1.83A1 1 0 0 1 3 19.38V6.62a1 1 0 0 1 .55-.9l4.55-2.27a2 2 0 0 1 1.8 0z",
    "M15 5.76v15",
    "M9 3.24v15",
  ),
  MapPin: p("M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z") + c(12, 10, 3),
  Menu: p("M4 6h16", "M4 12h16", "M4 18h16"),
  MessageSquare: p("M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"),
  Minus: p("M5 12h14"),
  Monitor: r(2, 3, 20, 14) + p("M8 21h8", "M12 17v4"),
  Moon: p("M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"),
  MoreHorizontal: c(5, 12, 1) + c(12, 12, 1) + c(19, 12, 1),
  MoreVertical: c(12, 5, 1) + c(12, 12, 1) + c(12, 19, 1),
  MousePointerClick: p("M9 9l5 12 1.8-5.2L21 14Z", "M7.2 2.2 8 5.1", "m5.1 8-2.9-.8", "M14 4.1 12 6", "m6 12-1.9 2"),
  PanelsTopLeft: r(3, 3, 18, 18) + p("M3 9h18", "M9 21V9"),
  Paperclip: p("m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"),
  Pencil: p("M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z", "m15 5 4 4"),
  Phone: p(
    "M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z",
  ),
  Plus: p("M5 12h14", "M12 5v14"),
  RefreshCw: p("M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8", "M21 3v5h-5", "M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16", "M8 16H3v5"),
  RotateCcw: p("M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8", "M3 3v5h5"),
  Save: p("M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z", "M17 21v-7a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v7", "M7 3v4a1 1 0 0 0 1 1h7"),
  Search: c(11, 11, 8) + p("m21 21-4.3-4.3"),
  Send: p("m22 2-7 20-4-9-9-4Z", "M22 2 11 13"),
  Settings: c(12, 12, 3) + p("M12 2v3", "M12 19v3", "m4.93 4.93 2.12 2.12", "m16.95 16.95 2.12 2.12", "M2 12h3", "M19 12h3", "m4.93 19.07 2.12-2.12", "m16.95 7.05 2.12-2.12") + c(12, 12, 7),
  Share: c(18, 5, 3) + c(6, 12, 3) + c(18, 19, 3) + p("m8.59 13.51 6.83 3.98", "m15.41 6.51-6.82 3.98"),
  SlidersHorizontal: p("M21 4h-7", "M10 4H3", "M21 12h-9", "M8 12H3", "M21 20h-5", "M12 20H3", "M14 2v4", "M8 10v4", "M16 18v4"),
  Smartphone: r(5, 2, 14, 20) + p("M12 18h.01"),
  Star: p("M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"),
  Sun: c(12, 12, 4) + p("M12 2v2", "M12 20v2", "m4.93 4.93 1.41 1.41", "m17.66 17.66 1.41 1.41", "M2 12h2", "M20 12h2", "m6.34 17.66-1.41 1.41", "m19.07 4.93-1.41 1.41"),
  Tablet: r(4, 2, 16, 20) + p("M12 18h.01"),
  Tag: p("M12.59 2.59A2 2 0 0 0 11.17 2H4a2 2 0 0 0-2 2v7.17a2 2 0 0 0 .59 1.42l8.7 8.7a2.43 2.43 0 0 0 3.42 0l6.58-6.58a2.43 2.43 0 0 0 0-3.42z") + c(7.5, 7.5, 0.5),
  Trash2: p("M3 6h18", "M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6", "M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2", "M10 11v6", "M14 11v6"),
  Truck: p("M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2", "M15 18H9", "M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.62l-3.48-4.35A1 1 0 0 0 17.52 8H14") + c(17, 18, 2) + c(7, 18, 2),
  Upload: p("M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4", "m17 8-5-5-5 5", "M12 3v12"),
  User: c(12, 7, 4) + p("M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"),
  Users: c(9, 7, 4) + p("M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2", "M22 21v-2a4 4 0 0 0-3-3.87", "M16 3.13a4 4 0 0 1 0 7.75"),
  Wrench: p("M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"),
  X: p("M18 6 6 18", "m6 6 12 12"),
  Zap: p("M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"),
};

const ALIASES: Record<string, string> = {
  alertcircle: "CircleAlert",
  warning: "AlertTriangle",
  triangle: "AlertTriangle",
  checkcircle: "CircleCheck",
  help: "CircleHelp",
  question: "CircleHelp",
  close: "X",
  delete: "Trash2",
  trash: "Trash2",
  edit: "Pencil",
  pen: "Pencil",
  gear: "Settings",
  cog: "Settings",
  more: "MoreHorizontal",
  dots: "MoreHorizontal",
  hamburger: "Menu",
  add: "Plus",
  refresh: "RefreshCw",
  undo: "RotateCcw",
  chat: "MessageSquare",
  message: "MessageSquare",
  comment: "MessageSquare",
  grid: "LayoutGrid",
  drag: "GripVertical",
  grip: "GripVertical",
  pin: "MapPin",
  location: "MapPin",
  photo: "Image",
  picture: "Image",
  document: "FileText",
  doc: "FileText",
  attachment: "Paperclip",
  time: "Clock",
  date: "Calendar",
  person: "User",
  team: "Users",
  email: "Mail",
  logout: "LogOut",
  external: "ExternalLink",
  money: "Euro",
  price: "Euro",
  tool: "Wrench",
};

const LOOKUP = new Map<string, string>(Object.keys(ICONS).map((name) => [name.toLowerCase(), name]));

export function resolveIcon(name: string): string | null {
  const key = name.toLowerCase().replace(/[-_\s]/g, "");
  return LOOKUP.get(key) ?? ALIASES[key] ?? null;
}

export const ICON_NAMES = Object.keys(ICONS);

/** Une icône du jeu du plugin ; un nom inconnu donne un rond avec son initiale. */
export function WfIcon({ name, className, style }: { name: string; className?: string; style?: CSSProperties }) {
  const resolved = resolveIcon(name);
  if (!resolved) {
    return (
      <span
        title={name}
        className={cn("inline-flex size-4 shrink-0 items-center justify-center rounded-full border border-dashed border-current text-[8px] font-bold uppercase leading-none", className)}
        style={style}
      >
        {name.slice(0, 1)}
      </span>
    );
  }
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cn("size-4 shrink-0", className)}
      style={style}
      dangerouslySetInnerHTML={{ __html: ICONS[resolved]! }}
    />
  );
}
