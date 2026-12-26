import {
  Camera,
  Check,
  ChevronDown,
  createElement,
  House,
  type IconNode,
  Keyboard,
  MousePointer2,
  Pencil,
  Square,
  Trash2,
  Undo2,
  Video,
  ZoomIn,
  ZoomOut,
  X,
} from "lucide";

const LENS: IconNode = [
  ["circle", { cx: 11, cy: 11, r: 8 }],
  ["path", { d: "m21 21-4.3-4.3" }],
];

const icons = {
  camera: Camera,
  check: Check,
  chevron: ChevronDown,
  home: House,
  keyboard: Keyboard,
  pointer: MousePointer2,
  pencil: Pencil,
  stop: Square,
  clear: Trash2,
  close: X,
  undo: Undo2,
  video: Video,
  in: ZoomIn,
  out: ZoomOut,
  // Lucide has none for these.
  fit: [...LENS, ["path", { d: "M7.5 9.5v-2h2M12.5 7.5h2v2M14.5 12.5v2h-2M9.5 14.5h-2v-2" }]],
  actual: [...LENS, ["path", { d: "m9.7 8.8 1.5-1v6.4" }]],
  turn: [
    ["rect", { x: 3, y: 8, width: 11, height: 14, rx: 2 }],
    ["path", { d: "M7.5 11.5h2" }],
    ["path", { d: "M12 3.5h3a5 5 0 0 1 5 5V10" }],
    ["path", { d: "m17.5 8 2.5 2.5L22.5 8" }],
  ],
} satisfies Record<string, IconNode>;

export type Icon = keyof typeof icons;

export function icon(name: Icon, className = ""): SVGElement {
  const drawn = createElement(icons[name], { "aria-hidden": "true", "stroke-width": 1.75 });
  if (className) drawn.setAttribute("class", className);
  return drawn;
}
