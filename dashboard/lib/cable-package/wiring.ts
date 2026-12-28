import { classifyGear, ledPanelsFromPackage, projectorIsHdmiOnly, switcherKind, type SwitcherKind } from "./classify";
import { ledCableMath } from "./led";
import type { GearLine, ParsedRoom, RoomAnswers } from "./types";

export type CableKind = "hdmi" | "sdi" | "displayport" | "optical" | "cat6" | "xlr" | "dmx" | "ac";

export const CABLE_COLORS: Record<CableKind, string> = {
  hdmi: "#dc2626",
  sdi: "#2563eb",
  displayport: "#15803d",
  optical: "#6d28d9",
  cat6: "#0f766e",
  xlr: "#ea580c",
  dmx: "#b45309",
  ac: "#1e293b",
};

export const CABLE_LABELS: Record<CableKind, string> = {
  hdmi: "HDMI",
  sdi: "SDI",
  displayport: "DisplayPort",
  optical: "Optical / Fiber",
  cat6: "Cat6 / Network",
  xlr: "XLR / Audio",
  dmx: "DMX",
  ac: "AC Power",
};

export type WirePort = {
  id: string;
  label: string;
  side: "in" | "out";
};

export type WireDevice = {
  id: string;
  column: 1 | 2 | 3 | 4 | 5;
  title: string;
  model: string;
  ports: WirePort[];
};

export type WireLink = {
  id: string;
  fromDevice: string;
  fromPort: string;
  toDevice: string;
  toPort: string;
  kind: CableKind;
};

export type PatchBand = "input" | "output" | "multiview";

export type PatchRow = {
  input: string;
  source: string;
  output: string;
  destination: string;
  destinationType: string;
  band: PatchBand;
};

export type WiringSheet = {
  kind: "video" | "audio";
  subject: string;
  devices: WireDevice[];
  links: WireLink[];
  patchModel: string;
  patch: PatchRow[];
  cableKinds: CableKind[];
  note: string;
};

export type RoomWiring = {
  video: WiringSheet | null;
  audio: WiringSheet | null;
};

const SHOW_CAP = 8;

function expand(gear: GearLine[], match: (name: string) => boolean): string[] {
  const names: string[] = [];
  for (const line of gear) {
    if (!match(line.name)) continue;
    const count = Math.max(0, Math.min(SHOW_CAP, Math.floor(line.quantity)));
    for (let i = 0; i < count; i++) names.push(line.name);
  }
  return names;
}

function shortModel(name: string): string {
  return name.replace(/\s+/g, " ").trim();
}

function device(id: string, column: WireDevice["column"], title: string, model: string, inputs: string[], outputs: string[]): WireDevice {
  return {
    id,
    column,
    title,
    model: shortModel(model),
    ports: [
      ...inputs.map((label, index) => ({ id: `${id}-in-${index}`, label, side: "in" as const })),
      ...outputs.map((label, index) => ({ id: `${id}-out-${index}`, label, side: "out" as const })),
    ],
  };
}

function portId(item: WireDevice, side: "in" | "out", index: number): string {
  return `${item.id}-${side}-${index}`;
}

function link(id: string, from: WireDevice, fromIndex: number, to: WireDevice, toIndex: number, kind: CableKind): WireLink {
  return {
    id,
    fromDevice: from.id,
    fromPort: portId(from, "out", fromIndex),
    toDevice: to.id,
    toPort: portId(to, "in", toIndex),
    kind,
  };
}

function kindsOf(links: WireLink[]): CableKind[] {
  const order: CableKind[] = ["hdmi", "sdi", "displayport", "optical", "cat6", "xlr", "dmx", "ac"];
  const present = new Set(links.map((item) => item.kind));
  return order.filter((kind) => present.has(kind));
}

function switcherInputs(kind: SwitcherKind): "sdi" | "hdmi" | "both" {
  if (kind === "sdi-only") return "sdi";
  if (kind === "hdmi-only") return "hdmi";
  if (kind === "sdi-hdmi") return "both";
  return "hdmi";
}

function projectorPrefersSdi(name: string, kind: SwitcherKind): boolean {
  return !projectorIsHdmiOnly(name) && (kind === "sdi-only" || kind === "sdi-hdmi");
}

function ledPanels(gear: GearLine[]): number {
  let panels = 0;
  for (const line of gear) {
    const role = classifyGear(line.name);
    if (role === "led-panel") panels += line.quantity;
    if (role === "led-package") panels += ledPanelsFromPackage(line.name, line.quantity);
  }
  return panels;
}

function buildVideo(room: ParsedRoom, answers: RoomAnswers): WiringSheet | null {
  const gear = room.gear;
  const switcherName = gear.find((line) => classifyGear(line.name) === "switcher")?.name ?? "";
  const kind = switcherName ? switcherKind(switcherName) : "none";
  const inputMode = switcherInputs(kind);
  const computers = [
    ...expand(gear, (name) => classifyGear(name) === "playback").map((name, index) => ({ title: `PB ${index + 1}`, model: name, role: "playback" })),
    ...expand(gear, (name) => classifyGear(name) === "lenovo-pro" || classifyGear(name) === "computer").map((name, index) => ({
      title: `GFX ${index + 1}`,
      model: name,
      role: "gfx",
    })),
  ];
  const cameras = expand(gear, (name) => classifyGear(name) === "camera");
  const projectors = expand(gear, (name) => classifyGear(name) === "projector");
  const dsms = expand(gear, (name) => classifyGear(name) === "dsm" || (classifyGear(name) === "display" && /55|65/.test(name))).flatMap((name) =>
    /pair/i.test(name) ? [name, name] : [name],
  );
  const monitors = expand(gear, (name) => classifyGear(name) === "monitor");
  const recorders = expand(gear, (name) => classifyGear(name) === "recorder");
  const decimators = expand(gear, (name) => /decimator/i.test(name));
  const panels = ledPanels(gear);
  const hasVideo = Boolean(switcherName || computers.length || cameras.length || projectors.length || dsms.length || panels);
  if (!hasVideo) return null;

  const devices: WireDevice[] = [];
  const links: WireLink[] = [];
  const patch: PatchRow[] = [];
  let inputNumber = 0;
  let outputNumber = 0;

  const switcher = switcherName
    ? device("switcher", 3, "Video Switcher", switcherName, [], [])
    : null;
  if (switcher) devices.push(switcher);

  const addSwitcherIn = (label: string) => {
    if (!switcher) return -1;
    const index = switcher.ports.filter((port) => port.side === "in").length;
    switcher.ports.push({ id: portId(switcher, "in", index), label, side: "in" });
    return index;
  };
  const addSwitcherOut = (label: string) => {
    if (!switcher) return -1;
    const index = switcher.ports.filter((port) => port.side === "out").length;
    switcher.ports.push({ id: portId(switcher, "out", index), label, side: "out" });
    return index;
  };

  computers.forEach((computer, index) => {
    const source = device(`src-${index}`, 1, computer.title, computer.model, [], ["HDMI OUT"]);
    devices.push(source);
    const needsConverter = Boolean(switcher) && inputMode === "sdi";
    if (needsConverter && switcher) {
      const converter = device(`in-conv-${index}`, 2, "Video Converter", "HDMI to SDI Micro Converter", ["HDMI IN"], ["SDI OUT"]);
      devices.push(converter);
      links.push(link(`l-src-conv-${index}`, source, 0, converter, 0, "hdmi"));
      inputNumber += 1;
      const inIndex = addSwitcherIn(`SDI IN ${inputNumber}`);
      links.push(link(`l-conv-sw-${index}`, converter, 0, switcher, inIndex, "sdi"));
      patch.push({
        input: String(inputNumber),
        source: computer.title,
        output: "",
        destination: "",
        destinationType: "",
        band: "input",
      });
    } else if (switcher) {
      inputNumber += 1;
      const inLabel = inputMode === "sdi" ? `SDI IN ${inputNumber}` : `HDMI IN ${inputNumber}`;
      const inIndex = addSwitcherIn(inLabel);
      links.push(link(`l-src-sw-${index}`, source, 0, switcher, inIndex, inputMode === "sdi" ? "sdi" : "hdmi"));
      patch.push({ input: String(inputNumber), source: computer.title, output: "", destination: "", destinationType: "", band: "input" });
    } else if (projectors[index]) {
      const dest = device(`pj-direct-${index}`, 5, projectors.length === 1 ? "C PJ" : `PJ ${index + 1}`, projectors[index], ["HDMI IN"], []);
      devices.push(dest);
      links.push(link(`l-src-pj-${index}`, source, 0, dest, 0, "hdmi"));
    }
  });

  decimators.forEach((name, index) => {
    const stage = device(`stage-${index}`, 1, "Stage Input", name, ["HDMI IN"], ["SDI OUT"]);
    devices.push(stage);
    if (!switcher) return;
    inputNumber += 1;
    const inIndex = addSwitcherIn(inputMode === "hdmi" ? `HDMI IN ${inputNumber}` : `SDI IN ${inputNumber}`);
    links.push(link(`l-stage-sw-${index}`, stage, 0, switcher, inIndex, inputMode === "hdmi" ? "hdmi" : "sdi"));
    patch.push({ input: String(inputNumber), source: "Stage Input", output: "", destination: "", destinationType: "", band: "input" });
  });

  cameras.forEach((name, index) => {
    const camera = device(`cam-${index}`, inputMode === "hdmi" ? 1 : 2, cameras.length > 1 ? `Camera ${index + 1}` : "Camera", name, [], ["SDI OUT", "LAN"]);
    devices.push(camera);
    if (!switcher) return;
    inputNumber += 1;
    if (inputMode === "hdmi") {
      const converter = device(`cam-conv-${index}`, 2, "Video Converter", "SDI to HDMI Micro Converter", ["SDI IN"], ["HDMI OUT"]);
      devices.push(converter);
      links.push(link(`l-cam-conv-${index}`, camera, 0, converter, 0, "sdi"));
      const inIndex = addSwitcherIn(`HDMI IN ${inputNumber}`);
      links.push(link(`l-cam-sw-${index}`, converter, 0, switcher, inIndex, "hdmi"));
    } else {
      const inIndex = addSwitcherIn(`SDI IN ${inputNumber}`);
      links.push(link(`l-cam-sw-${index}`, camera, 0, switcher, inIndex, "sdi"));
    }
    patch.push({ input: String(inputNumber), source: camera.title, output: "", destination: "", destinationType: "", band: "input" });
  });

  const projectorLabel = (index: number, total: number) => {
    if (total === 1) return "C PJ";
    if (total === 2) return index === 0 ? "HL PJ" : "HR PJ";
    if (index === 0) return "HL PJ";
    if (index === total - 1) return "HR PJ";
    if (index === 1 && total === 3) return "C PJ";
    return `PJ ${index + 1}`;
  };

  if (switcher) {
    projectors.forEach((name, index) => {
      const useSdi = projectorPrefersSdi(name, kind);
      outputNumber += 1;
      const outIndex = addSwitcherOut(useSdi ? `SDI OUT ${outputNumber}` : `HDMI OUT ${outputNumber}`);
      const dest = device(`pj-${index}`, 5, projectorLabel(index, projectors.length), name, [useSdi ? "SDI IN" : "HDMI IN"], []);
      devices.push(dest);
      if (useSdi && answers.useSdiSnake && index === 0) {
        const snake = device("snake", 4, "SDI Snake", "12G SDI 5 Wire Snake", ["SDI IN"], ["SDI OUT"]);
        devices.push(snake);
        links.push(link("l-sw-snake", switcher, outIndex, snake, 0, "sdi"));
        links.push(link(`l-snake-pj-${index}`, snake, 0, dest, 0, "sdi"));
      } else {
        links.push(link(`l-sw-pj-${index}`, switcher, outIndex, dest, 0, useSdi ? "sdi" : "hdmi"));
      }
      patch.push({
        input: "",
        source: "",
        output: String(outputNumber),
        destination: dest.title,
        destinationType: "Projector",
        band: "output",
      });
    });

    dsms.forEach((name, index) => {
      outputNumber += 1;
      const useSdi = kind === "sdi-only" || kind === "sdi-hdmi";
      const outIndex = addSwitcherOut(useSdi ? `SDI OUT ${outputNumber}` : `HDMI OUT ${outputNumber}`);
      const dest = device(`dsm-${index}`, 5, `DSM ${index + 1}`, name, ["HDMI IN"], []);
      devices.push(dest);
      if (useSdi) {
        const converter = device(`dsm-conv-${index}`, 4, "Video Converter", "SDI to HDMI Micro Converter", ["SDI IN"], ["HDMI OUT"]);
        devices.push(converter);
        links.push(link(`l-sw-dsm-${index}`, switcher, outIndex, converter, 0, "sdi"));
        links.push(link(`l-dsm-hdmi-${index}`, converter, 0, dest, 0, "hdmi"));
      } else {
        links.push(link(`l-sw-dsm-${index}`, switcher, outIndex, dest, 0, "hdmi"));
      }
      patch.push({
        input: "",
        source: "",
        output: String(outputNumber),
        destination: dest.title,
        destinationType: "DSM",
        band: "output",
      });
    });

    const mvName = monitors[0] ?? "Operator Monitor";
    const mvOut = addSwitcherOut("MV OUT");
    const mv = device("mv", 5, "Switcher MV", mvName, ["HDMI IN"], []);
    devices.push(mv);
    links.push(link("l-sw-mv", switcher, mvOut, mv, 0, "hdmi"));
    patch.push({
      input: "",
      source: "",
      output: "MV",
      destination: "Switcher MV",
      destinationType: "Multiview",
      band: "multiview",
    });

    recorders.forEach((name, index) => {
      outputNumber += 1;
      const useSdi = kind !== "hdmi-only";
      const outIndex = addSwitcherOut(useSdi ? `SDI OUT ${outputNumber}` : `HDMI OUT ${outputNumber}`);
      const recorder = device(`rec-${index}`, 4, "Recorder", name, [useSdi ? "SDI IN" : "HDMI IN"], []);
      devices.push(recorder);
      links.push(link(`l-sw-rec-${index}`, switcher, outIndex, recorder, 0, useSdi ? "sdi" : "hdmi"));
      patch.push({
        input: "",
        source: "",
        output: String(outputNumber),
        destination: "Recorder",
        destinationType: "Record",
        band: "output",
      });
    });

    if (panels > 0) {
      const math = ledCableMath(panels);
      outputNumber += 1;
      const outIndex = addSwitcherOut(kind === "hdmi-only" ? `HDMI OUT ${outputNumber}` : `SDI OUT ${outputNumber}`);
      const processor = device("led-proc", 4, "LED Processor", "LED Wall Processor", [kind === "hdmi-only" ? "HDMI IN" : "SDI IN"], ["DATA OUT"]);
      const wall = device(
        "led-wall",
        5,
        "LED Wall",
        math ? `${panels} panels · ${math.runs} runs of 12` : `${panels} panels`,
        ["DATA IN"],
        [],
      );
      devices.push(processor, wall);
      links.push(link("l-sw-led", switcher, outIndex, processor, 0, kind === "hdmi-only" ? "hdmi" : "sdi"));
      links.push(link("l-led-wall", processor, 0, wall, 0, "cat6"));
      patch.push({
        input: "",
        source: "",
        output: String(outputNumber),
        destination: "LED Wall",
        destinationType: "LED",
        band: "output",
      });
    }

    if (answers.includeFiber) {
      outputNumber += 1;
      const outIndex = addSwitcherOut(`SDI OUT ${outputNumber}`);
      const fiber = device("fiber", 4, "Fiber", "SDI Fiber Converter", ["SDI IN"], ["OPTICAL OUT"]);
      devices.push(fiber);
      links.push(link("l-sw-fiber", switcher, outIndex, fiber, 0, "sdi"));
      patch.push({
        input: "",
        source: "",
        output: String(outputNumber),
        destination: "Fiber",
        destinationType: "Optical",
        band: "output",
      });
    }
  }

  if (devices.length === 0) return null;
  const where = answers.videoControl === "boh" ? "Video control is backstage." : "Video control is at FOH.";
  return {
    kind: "video",
    subject: "Video Wiring Diagram",
    devices,
    links,
    patchModel: switcherName || "No switcher",
    patch,
    cableKinds: kindsOf(links),
    note: where,
  };
}

function isWireless(name: string): boolean {
  return /wireless|ulxd|slxd|glxd|qlxd|receiver/i.test(name) && !/camera|in ear|iem/i.test(name);
}

function isLectern(name: string): boolean {
  return /lectern/i.test(name);
}

function buildAudio(room: ParsedRoom, answers: RoomAnswers): WiringSheet | null {
  const gear = room.gear;
  const mixerName = gear.find((line) => classifyGear(line.name) === "mixer")?.name ?? "";
  const stageboxName = gear.find((line) => classifyGear(line.name) === "stagebox")?.name ?? "";
  const wireless = expand(gear, isWireless);
  const lecterns = expand(gear, isLectern);
  const speakers = [
    ...expand(gear, (name) => classifyGear(name) === "line-array").map((name, index) => ({ title: `Array ${index + 1}`, model: name })),
    ...expand(gear, (name) => classifyGear(name) === "powered-speaker").map((name, index) => ({ title: `PA ${index + 1}`, model: name })),
    ...expand(gear, (name) => classifyGear(name) === "passive-speaker").map((name, index) => ({ title: `PA ${index + 1}`, model: name })),
    ...expand(gear, (name) => classifyGear(name) === "subwoofer").map((name, index) => ({ title: `Sub ${index + 1}`, model: name })),
  ];
  const playback = expand(gear, (name) => classifyGear(name) === "playback");
  if (!mixerName && speakers.length === 0 && wireless.length === 0) return null;

  const devices: WireDevice[] = [];
  const links: WireLink[] = [];
  const patch: PatchRow[] = [];
  let channel = 0;

  const mixer = mixerName ? device("mixer", 3, "Audio Console", mixerName, [], ["MAIN L", "MAIN R"]) : null;
  if (mixer) devices.push(mixer);

  const stagebox = stageboxName || answers.videoControl === "boh"
    ? device("stagebox", 2, "Stagebox", stageboxName || "Stagebox needed", ["MIC IN 1"], ["DANTE"])
    : null;
  if (stagebox) devices.push(stagebox);

  const sources: { title: string; model: string }[] = [
    ...wireless.map((name, index) => ({ title: `WL ${index + 1}`, model: name })),
    ...lecterns.map((name, index) => ({ title: `Lectern ${index + 1}`, model: name })),
    ...playback.map((name, index) => ({ title: `PB ${index + 1}`, model: name })),
  ];
  if (sources.length === 0 && mixer) sources.push({ title: "Stage Input", model: "Stage inputs" });

  sources.forEach((source, index) => {
    const box = device(`asrc-${index}`, 1, source.title, source.model, [], ["XLR OUT"]);
    devices.push(box);
    channel += 1;
    if (stagebox) {
      if (index === 0) {
        links.push(link(`l-asrc-sb-${index}`, box, 0, stagebox, 0, "xlr"));
      } else {
        stagebox.ports.push({ id: `${stagebox.id}-in-${index}`, label: `MIC IN ${index + 1}`, side: "in" });
        links.push({
          id: `l-asrc-sb-${index}`,
          fromDevice: box.id,
          fromPort: portId(box, "out", 0),
          toDevice: stagebox.id,
          toPort: `${stagebox.id}-in-${index}`,
          kind: "xlr",
        });
      }
    } else if (mixer) {
      const inIndex = mixer.ports.filter((port) => port.side === "in").length;
      mixer.ports.push({ id: portId(mixer, "in", inIndex), label: `CH ${channel}`, side: "in" });
      links.push(link(`l-asrc-mx-${index}`, box, 0, mixer, inIndex, "xlr"));
    }
    patch.push({ input: String(channel), source: source.title, output: "", destination: "", destinationType: "", band: "input" });
  });

  if (mixer && stagebox) {
    const inIndex = mixer.ports.filter((port) => port.side === "in").length;
    mixer.ports.push({ id: portId(mixer, "in", inIndex), label: "DANTE", side: "in" });
    links.push(link("l-sb-mx", stagebox, 0, mixer, inIndex, "cat6"));
  }

  speakers.forEach((speaker, index) => {
    const dest = device(`spk-${index}`, 5, speaker.title, speaker.model, ["XLR IN"], []);
    devices.push(dest);
    if (!mixer) return;
    const outIndex = mixer.ports.filter((port) => port.side === "out").length;
    const label = index === 0 ? "MAIN L" : index === 1 ? "MAIN R" : `OUT ${index + 1}`;
    if (index < 2) {
      links.push(link(`l-mx-spk-${index}`, mixer, index, dest, 0, "xlr"));
    } else {
      mixer.ports.push({ id: portId(mixer, "out", outIndex), label, side: "out" });
      links.push(link(`l-mx-spk-${index}`, mixer, outIndex, dest, 0, "xlr"));
    }
    patch.push({
      input: "",
      source: "",
      output: label,
      destination: speaker.title,
      destinationType: speaker.title.startsWith("Sub") ? "Sub" : "PA",
      band: "output",
    });
  });

  if (devices.length === 0) return null;
  return {
    kind: "audio",
    subject: "Audio Wiring Diagram",
    devices,
    links,
    patchModel: mixerName || "No mixer",
    patch,
    cableKinds: kindsOf(links),
    note: stagebox ? "Stage inputs land on the stagebox, then Ethernet to the FOH console." : "Sources land on the FOH console.",
  };
}

export function buildRoomWiring(room: ParsedRoom, answers: RoomAnswers): RoomWiring {
  return {
    video: buildVideo(room, answers),
    audio: buildAudio(room, answers),
  };
}
