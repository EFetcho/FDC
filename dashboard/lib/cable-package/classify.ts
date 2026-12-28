export type GearRole =
  | "line-array"
  | "powered-speaker"
  | "passive-speaker"
  | "subwoofer"
  | "mixer"
  | "stagebox"
  | "playback"
  | "lenovo-pro"
  | "computer"
  | "switcher"
  | "projector"
  | "camera"
  | "dsm"
  | "monitor"
  | "display"
  | "timer"
  | "console"
  | "fixture"
  | "led-panel"
  | "led-package"
  | "truss"
  | "clearcom"
  | "distro"
  | "recorder"
  | "amp"
  | "ignore";

function norm(name: string): string {
  return name.toLowerCase().replace(/\s+/g, " ").trim();
}

export function classifyGear(name: string): GearRole {
  const n = norm(name);
  if (!n) return "ignore";
  if (/fly bracket|flown/.test(n)) return "truss";
  if (/power supply|roadcase|screen frame|dress kit|sandbag|battery|charger|lens|cart skirt|speaker stand|guitar stand|case\b|drape|frame|upright|crossbar|base plate|bracket|pole mount|hardware kit/.test(n)) {
    return "ignore";
  }
  if (/\b(906|910)\b|line array|srx906|srx910/.test(n)) return "line-array";
  if (/subwoofer|ks118|\bsub\b/.test(n)) return "subwoofer";
  if (/yorkville|sr4722|passive speaker/.test(n)) return "passive-speaker";
  if (/powered|qsc k|ev zlx|k8\.2|k12|active speaker|speaker/.test(n) && !/stand|timer|monitor/.test(n)) return "powered-speaker";
  if (/stagebox|stage box/.test(n)) return "stagebox";
  if (/mixer/.test(n)) return "mixer";
  if (/video playback|playback machine/.test(n)) return "playback";
  if (/lenovo/.test(n) && /pro|business/.test(n)) return "lenovo-pro";
  if (/laptop|macbook|mac book|computer/.test(n)) return "computer";
  if (/switcher|atem|v-160|v160|vr-6|vr6|p20/.test(n)) return "switcher";
  if (/projector/.test(n)) return "projector";
  if (/camera|robo cam|ptz|camcorder/.test(n) && !/controller|hood|lens/.test(n)) return "camera";
  if (/downstage|confidence|dsm/.test(n)) return "dsm";
  if (/monitor/.test(n) && !/tv/.test(n)) return "monitor";
  if (/\btv\b|smart tv|led tv/.test(n)) return "display";
  if (/speaker timer|limitimer/.test(n)) return "timer";
  if (/lighting console|dmx controller|colorsource|cs20/.test(n)) return "console";
  if (/leko|par\b|uplight|colorband|strip light|stage wash|mac aura|moving|fixture|wash kit/.test(n)) return "fixture";
  if (/500\s*mm|pl2\.5|led panel/.test(n)) return "led-panel";
  if (/led wall package/.test(n)) return "led-package";
  if (/truss|fly bracket|flown/.test(n)) return "truss";
  if (/clear-com|clear com|freespeak|helixnet|arcadia/.test(n)) return "clearcom";
  if (/power distro|distro/.test(n)) return "distro";
  if (/kipro|ki pro|shogun|recorder/.test(n)) return "recorder";
  if (/amplifier|\bamp\b/.test(n)) return "amp";
  return "ignore";
}

export type SwitcherKind = "sdi-only" | "hdmi-only" | "sdi-hdmi" | "none";

export function switcherKind(name: string): SwitcherKind {
  const n = norm(name);
  if (/2\s*m\/?e|2me|constellation/.test(n)) return "sdi-only";
  if (/atem/.test(n) && /sdi/.test(n) && !/hdmi/.test(n)) return "sdi-only";
  if (/vr-6|vr6|atem mini|extreme iso hdmi|hdmi switcher/.test(n)) return "hdmi-only";
  if (/v-160|v160|p20/.test(n)) return "sdi-hdmi";
  if (/switcher|atem/.test(n)) return "sdi-hdmi";
  return "none";
}

export function projectorIsHdmiOnly(name: string): boolean {
  const n = norm(name);
  return /optoma|5k|5,000|5000|ust|ultra short|h453|3500|3,600|4,200/.test(n);
}

export function projectorIs20k(name: string): boolean {
  const n = norm(name);
  return /20k|20,000|20000|pu2220|mz20/.test(n);
}

export function ledPanelsFromPackage(name: string, quantity: number): number {
  const match = name.match(/(\d+(?:\.\d+)?)\s*m\s*[x×]\s*(\d+(?:\.\d+)?)\s*m/i);
  if (!match) return 0;
  const columns = Math.round(Number(match[1]) / 0.5);
  const rows = Math.round(Number(match[2]) / 0.5);
  if (columns <= 0 || rows <= 0) return 0;
  return columns * rows * Math.max(1, quantity);
}
