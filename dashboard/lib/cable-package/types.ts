import type { RoomWiring } from "./wiring";

export type RoomTier = "small" | "large";
export type VideoControl = "foh" | "boh";
export type RoutingSide = "left" | "right" | "back";
export type PowerSetup = "distro" | "wall";

export type RoomDimensions = {
  lengthFt: number | null;
  widthFt: number | null;
  heightFt: number | null;
  raw: string | null;
};

export type GearLine = {
  productId: string;
  name: string;
  quantity: number;
  quoteOnly: boolean;
  internalOnly: boolean;
  groupId: string;
  groupName: string;
};

export type SourceGroup = {
  id: string;
  name: string;
  dimensions: RoomDimensions;
};

export type ParsedRoom = {
  id: string;
  name: string;
  copies: number;
  dimensions: RoomDimensions;
  groups: SourceGroup[];
  gear: GearLine[];
  flowed: GearLine[];
};

export type RoomAnswers = {
  tier: RoomTier;
  videoControl: VideoControl;
  routingSide: RoutingSide;
  walkwayCrossings: number;
  heavyWalkway: boolean;
  flownTruss: boolean;
  powerSetup: PowerSetup;
  useSdiSnake: boolean;
  includeFiber: boolean;
  notes: string;
  diagramUrl: string;
};

export type SpareKind = "workhorse" | "specialty" | "included" | "none";

export type CableLine = {
  id: string;
  productId: number | null;
  name: string;
  quantity: number;
  base: number;
  spare: number;
  pullNote: boolean;
  category: "audio" | "video" | "data" | "lighting" | "power" | "led" | "safety" | "gear" | "note";
  why: string;
  notes: string;
  /** Per-room quantity before identical-room copies. */
  perRoom: number;
  rooms: number;
};

export type SignalNode = {
  id: string;
  label: string;
  detail: string;
};

export type SignalEdge = {
  from: string;
  to: string;
  label: string;
};

export type CablePackage = {
  roomId: string;
  roomName: string;
  copies: number;
  dimensions: RoomDimensions;
  answers: RoomAnswers;
  flags: string[];
  flowed: GearLine[];
  lines: CableLine[];
  nodes: SignalNode[];
  edges: SignalEdge[];
  wiring: RoomWiring;
  powerSummary: string;
};

export type LineOverride = {
  id: string;
  quantity?: number;
  productId?: number | null;
  notes?: string;
  removed?: boolean;
};

export type CustomLine = {
  id: string;
  productId: number | null;
  name: string;
  quantity: number;
  notes: string;
};

export type RoomPlan = {
  answers: RoomAnswers;
  overrides: LineOverride[];
  customLines: CustomLine[];
  updatedAt: string;
};

export type ShowPlan = {
  orderId: string;
  rooms: Record<string, RoomPlan>;
  pushedLineIds: Record<string, string[]>;
  updatedAt: string;
};

export type ShowSummary = {
  orderId: string;
  orderName: string;
  eventId: string;
  eventName: string;
  client: string;
  statusLabel: string;
  dateBegin: string;
  dateEnd: string;
  leavesAt: string;
  returnAt: string;
  total: number | null;
  locked: boolean;
  venue: string;
};

export type RawGroup = {
  id: string;
  name: string;
  lines: GearLine[];
};
