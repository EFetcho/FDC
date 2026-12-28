import {
  DANTE_SWITCH_NAME,
  DISTRO_NAME,
  DMX_SPLITTER_NAME,
  ETHERCON_BARREL,
  FIBER_REEL_NAME,
  FIBER_SET_NAME,
  GAFF_NAME,
  HDMI_TO_SDI_NAME,
  LED_DATA_MAIN,
  LED_DATA_SHORT,
  LED_POWER_MAIN,
  LED_POWER_SHORT,
  MICRO_NAME,
  PCDI_NAME,
  RAMP_NAME,
  SHORT_ETHERNET,
  SHORT_HDMI,
  SHORT_SDI,
  SHORT_XLR,
  SNAKE_NAME,
  STRIP_NAME,
  TRI_TAP_NAME,
  XLR_BARREL,
  acFor,
  catalogItem,
  dmxFor,
  ethernetFor,
  hdmiFor,
  l21For,
  nl4For,
  sdiFor,
  skuByName,
  xlrFor,
  type CatalogItem,
} from "./catalog";
import {
  classifyGear,
  ledPanelsFromPackage,
  projectorIs20k,
  projectorIsHdmiOnly,
  switcherKind,
  type SwitcherKind,
} from "./classify";
import { ledCableMath } from "./led";
import { gearCount } from "./rooms";
import { spareCount, spareWhy } from "./spares";
import { buildRoomWiring } from "./wiring";
import type {
  CableLine,
  CablePackage,
  CustomLine,
  GearLine,
  LineOverride,
  ParsedRoom,
  RoomAnswers,
  RoomTier,
  SignalEdge,
  SignalNode,
  SpareKind,
} from "./types";

type Acc = {
  id: string;
  productId: number | null;
  name: string;
  base: number;
  spareKind: SpareKind;
  category: CableLine["category"];
  reasons: string[];
  pullNote: boolean;
};

function countRole(gear: GearLine[], role: ReturnType<typeof classifyGear>): number {
  return gearCount(gear, (name) => classifyGear(name) === role);
}

function namesFor(gear: GearLine[], role: ReturnType<typeof classifyGear>): string[] {
  return gear.filter((line) => classifyGear(line.name) === role).map((line) => line.name);
}

function fohFeet(room: ParsedRoom, tier: RoomTier): number {
  if (room.dimensions.lengthFt) return Math.ceil(room.dimensions.lengthFt);
  if (room.dimensions.widthFt) return Math.ceil(room.dimensions.widthFt);
  return tier === "large" ? 100 : 25;
}

function stageFeet(room: ParsedRoom, tier: RoomTier): number {
  const span = room.dimensions.widthFt ?? room.dimensions.lengthFt;
  if (span) return Math.max(25, Math.ceil(span / 2));
  return tier === "large" ? 50 : 25;
}

function bestSwitcher(gear: GearLine[]): SwitcherKind {
  const kinds = namesFor(gear, "switcher").map(switcherKind);
  if (kinds.includes("sdi-only")) return "sdi-only";
  if (kinds.includes("sdi-hdmi")) return "sdi-hdmi";
  if (kinds.includes("hdmi-only")) return "hdmi-only";
  return "none";
}

function switcherHasSdi(kind: SwitcherKind): boolean {
  return kind === "sdi-only" || kind === "sdi-hdmi";
}

function add(
  bag: Map<string, Acc>,
  skuName: string | null,
  base: number,
  reason: string,
  spareKind: SpareKind,
  category: CableLine["category"],
  noteName?: string,
): void {
  if (base <= 0) return;
  const sku = skuName ? skuByName(skuName) : null;
  const pullNote = !sku;
  const name = sku?.name ?? noteName ?? skuName ?? "Pull note";
  const id = sku ? `sku-${sku.id}` : `note-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  const existing = bag.get(id);
  if (existing) {
    existing.base += base;
    existing.reasons.push(reason);
    if (spareKind === "workhorse") existing.spareKind = "workhorse";
    else if (existing.spareKind === "none" && spareKind !== "none") existing.spareKind = spareKind;
    return;
  }
  bag.set(id, {
    id,
    productId: sku?.id ?? null,
    name,
    base,
    spareKind,
    category,
    reasons: [reason],
    pullNote,
  });
}

function addItem(bag: Map<string, Acc>, item: CatalogItem, base: number, reason: string, spareKind: SpareKind, category: CableLine["category"]): void {
  add(bag, item.name, base, reason, spareKind, category);
}

export function suggestAnswers(room: ParsedRoom): RoomAnswers {
  const gear = room.gear;
  const span = Math.max(room.dimensions.lengthFt ?? 0, room.dimensions.widthFt ?? 0);
  const large =
    countRole(gear, "line-array") > 0 ||
    countRole(gear, "led-panel") > 0 ||
    countRole(gear, "led-package") > 0 ||
    countRole(gear, "console") > 0 ||
    namesFor(gear, "projector").some((name) => !projectorIsHdmiOnly(name)) ||
    span >= 60 ||
    /general session|\bgs\b/i.test(room.name) ||
    room.groups.some((group) => /general session/i.test(group.name));
  const tier: RoomTier = large ? "large" : "small";
  const cameras = countRole(gear, "camera");
  const comm = countRole(gear, "clearcom") > 0;
  const atem = namesFor(gear, "switcher").some((name) => switcherKind(name) === "sdi-only");
  const videoControl = tier === "large" && (atem || cameras >= 3 || comm) ? "boh" : "foh";
  return {
    tier,
    videoControl,
    routingSide: "right",
    walkwayCrossings: tier === "large" ? 1 : 0,
    heavyWalkway: false,
    flownTruss: countRole(gear, "truss") > 0,
    powerSetup: tier === "large" ? "distro" : "wall",
    useSdiSnake: false,
    includeFiber: false,
    notes: "",
    diagramUrl: "",
  };
}

function ledPanels(gear: GearLine[]): number {
  const panels = countRole(gear, "led-panel");
  if (panels > 0) return panels;
  let fromPackage = 0;
  for (const line of gear) {
    if (classifyGear(line.name) === "led-package") fromPackage += ledPanelsFromPackage(line.name, line.quantity);
  }
  return fromPackage;
}

export function calculatePackage(room: ParsedRoom, answers: RoomAnswers): CablePackage {
  const gear = room.gear;
  const bag = new Map<string, Acc>();
  const flags: string[] = [];
  const tier = answers.tier;
  const longRun = fohFeet(room, tier);
  const shortRun = stageFeet(room, tier);
  const videoSide = answers.videoControl === "boh" ? "backstage video control" : "FOH tech table";
  const wall = answers.routingSide === "back" ? "back wall" : `${answers.routingSide} wall`;

  const speakers = countRole(gear, "powered-speaker");
  const arrays = countRole(gear, "line-array");
  const passives = countRole(gear, "passive-speaker");
  const subs = countRole(gear, "subwoofer");
  const mixers = countRole(gear, "mixer");
  const stageboxes = countRole(gear, "stagebox");
  const playback = countRole(gear, "playback");
  const lenovos = countRole(gear, "lenovo-pro");
  const computers = countRole(gear, "computer") + lenovos + playback;
  const cameras = countRole(gear, "camera");
  const projectors = namesFor(gear, "projector");
  const projectorCount = countRole(gear, "projector");
  const dsms = countRole(gear, "dsm");
  const monitors = countRole(gear, "monitor");
  const displays = countRole(gear, "display");
  const timers = countRole(gear, "timer");
  const consoles = countRole(gear, "console");
  const fixtures = countRole(gear, "fixture");
  const recorders = countRole(gear, "recorder");
  const switcher = bestSwitcher(gear);
  const panels = ledPanels(gear);
  const hasDistro = countRole(gear, "distro") > 0;
  const hasComm = countRole(gear, "clearcom") > 0;

  if (room.flowed.length > 0) {
    flags.push(
      `${room.flowed.length} flowed gear line${room.flowed.length === 1 ? "" : "s"} marked quote-only ${room.flowed.length === 1 ? "is" : "are"} left off this cable count.`,
    );
  }

  // Audio
  if (speakers > 0) {
    const cable = xlrFor(shortRun);
    addItem(
      bag,
      cable,
      speakers,
      `${speakers} powered speaker${speakers === 1 ? "" : "s"} (EV, QSC, and similar) each get one XLR home run. Large rooms do not loop speaker to speaker.`,
      "workhorse",
      "audio",
    );
  }
  if (arrays > 0) {
    const clusters = arrays >= 2 ? 2 : 1;
    const jumpers = Math.max(0, arrays - clusters);
    addItem(bag, xlrFor(shortRun), clusters, `${arrays} line-array cabinets in ${clusters} cluster${clusters === 1 ? "" : "s"}: one XLR home run per cluster.`, "workhorse", "audio");
    if (jumpers > 0) {
      add(bag, SHORT_XLR, jumpers, `${jumpers} short XLR jumper${jumpers === 1 ? "" : "s"} loop the cabinets inside each line-array cluster.`, "workhorse", "audio");
    }
  }
  if (subs > 0) {
    addItem(bag, xlrFor(shortRun), subs, `${subs} powered subwoofer${subs === 1 ? "" : "s"} each get an XLR feed.`, "workhorse", "audio");
  }
  if (passives > 0) {
    addItem(bag, nl4For(shortRun), passives, `${passives} passive speaker${passives === 1 ? "" : "s"} need NL4, not XLR.`, "workhorse", "audio");
    if (countRole(gear, "amp") === 0) {
      add(bag, null, 1, "Passive speakers need an external amplifier. No amp is on this room's gear list.", "none", "note", "External amplifier for passive speakers");
    }
  }

  const needsStagebox = answers.videoControl === "boh" || stageboxes > 0;
  if (mixers > 0 && needsStagebox) {
    const link = ethernetFor(longRun);
    addItem(
      bag,
      link,
      2,
      `Two Ethernet cables connect the FOH mixer to the ${answers.videoControl === "boh" ? "backstage" : "stage"} stagebox.`,
      "workhorse",
      "data",
    );
    if (longRun > 200) {
      add(bag, ETHERCON_BARREL, 1, "The mixer-to-stagebox path is longer than one 200' reel, so a barrel is included.", "specialty", "data");
    }
  }
  if (answers.videoControl === "boh" && stageboxes === 0) {
    add(bag, null, 1, "Video control is backstage, so a stagebox is needed to get BOH computer audio to the FOH mixer.", "none", "note", "Stagebox for backstage video audio");
  }
  if (answers.videoControl === "boh" && !hasComm) {
    add(bag, null, 1, "Comm is needed when the video team is backstage. No Clear-Com is on this room's gear list.", "none", "note", "Clear-Com for backstage video");
  }
  if (tier === "large" && (mixers > 0 || stageboxes > 0)) {
    add(bag, DANTE_SWITCH_NAME, 1, "Medium and large rooms get a Dante network switch.", "none", "gear");
    add(bag, SHORT_ETHERNET, 2, "Short Ethernet patches the mixer and stagebox into the Dante switch.", "workhorse", "data");
  }

  let pcdi = playback;
  if (tier === "large") pcdi += lenovos;
  if (pcdi > 4) pcdi = 4;
  if (tier === "small" && lenovos > 0) {
    flags.push("Breakout and small rooms do not get PCDIs for Lenovo Pro laptops.");
  }
  if (pcdi > 0) {
    add(bag, PCDI_NAME, pcdi, `${pcdi} PCDI (318) for video playback${tier === "large" && lenovos > 0 ? " and Lenovo Pro laptops" : ""}, capped at 4 per room.`, "none", "gear");
    addItem(bag, xlrFor(Math.min(shortRun, 25)), pcdi, `${pcdi} XLR run${pcdi === 1 ? "" : "s"} from each PCDI to the mixer or stagebox.`, "workhorse", "audio");
  }

  if (timers > 0) {
    if (longRun <= 200) {
      addItem(bag, ethernetFor(longRun), timers, `${timers} speaker timer${timers === 1 ? "" : "s"} can run on Ethernet because the path is 200' or under. An XLR run is also acceptable.`, "workhorse", "data");
    } else {
      addItem(bag, xlrFor(Math.min(longRun, 100)), timers, `${timers} speaker timer${timers === 1 ? "" : "s"} need a dedicated XLR because the path is over 200'.`, "workhorse", "audio");
    }
  }

  // Video
  const hdmiProjectorQty = gear
    .filter((line) => classifyGear(line.name) === "projector" && (projectorIsHdmiOnly(line.name) || !switcherHasSdi(switcher)))
    .reduce((sum, line) => sum + line.quantity, 0);
  const sdiProjectorQty = gear
    .filter((line) => classifyGear(line.name) === "projector" && !projectorIsHdmiOnly(line.name) && switcherHasSdi(switcher))
    .reduce((sum, line) => sum + line.quantity, 0);

  let sdiOutputs = sdiProjectorQty;
  const dsmUsesSdi = dsms > 0 && switcherHasSdi(switcher) && answers.useSdiSnake;
  if (dsms > 0 && !dsmUsesSdi) {
    addItem(bag, hdmiFor(shortRun), dsms, `${dsms} downstage monitor${dsms === 1 ? "" : "s"} cabled with HDMI.`, "workhorse", "video");
  }
  if (dsmUsesSdi) sdiOutputs += dsms;

  if (hdmiProjectorQty > 0) {
    const why = projectors.some((name) => projectorIsHdmiOnly(name))
      ? `${hdmiProjectorQty} HDMI-only projector${hdmiProjectorQty === 1 ? "" : "s"} (Optoma or Epson 5k UST, or a switcher with no SDI output).`
      : `${hdmiProjectorQty} projector${hdmiProjectorQty === 1 ? "" : "s"} on HDMI.`;
    addItem(bag, hdmiFor(longRun), hdmiProjectorQty, why, "workhorse", "video");
  }
  if (sdiProjectorQty > 0) {
    addItem(
      bag,
      sdiFor(longRun),
      sdiProjectorQty,
      `${sdiProjectorQty} larger projector${sdiProjectorQty === 1 ? "" : "s"} prefer SDI because the switcher has SDI outputs.`,
      "workhorse",
      "video",
    );
  }

  if (answers.useSdiSnake && sdiOutputs > 0) {
    const snakes = Math.min(2, Math.ceil(sdiOutputs / 5));
    add(bag, SNAKE_NAME, snakes, `${snakes} of FDC's two 5-channel SDI snakes carry projector and DSM feeds from ${videoSide}.`, "none", "video");
    add(bag, SHORT_SDI, sdiOutputs, `${sdiOutputs} short SDI breakout${sdiOutputs === 1 ? "" : "s"} at the far end of the snake.`, "workhorse", "video");
    // The long SDI lines added above are replaced by the snake for the channels it carries.
    const longSdi = bag.get(`sku-${sdiFor(longRun).id}`);
    if (longSdi) {
      longSdi.base = Math.max(0, longSdi.base - Math.min(longSdi.base, snakes * 5));
      longSdi.reasons.push("Long SDI runs covered by the 5-channel snake were removed.");
      if (longSdi.base === 0) bag.delete(longSdi.id);
    }
    if (dsmUsesSdi) {
      add(bag, MICRO_NAME, dsms, `${dsms} microconverter${dsms === 1 ? "" : "s"} at the DSM because the snake feed is SDI and the TV is HDMI.`, "none", "gear");
    }
    if (sdiOutputs > 10) flags.push("More than 10 SDI outputs are needed. FDC owns only two 5-channel snakes, so the rest stay on individual SDI runs.");
  } else if (answers.useSdiSnake) {
    flags.push("5-channel SDI snakes were requested, but this room has no SDI projector or DSM outputs to put on a snake.");
  }

  if (cameras > 0) {
    addItem(bag, sdiFor(longRun), cameras, `${cameras} camera${cameras === 1 ? "" : "s"} (studio and robo) each need SDI to ${videoSide}.`, "workhorse", "video");
    addItem(bag, ethernetFor(longRun), cameras, `${cameras} camera${cameras === 1 ? "" : "s"} each need Ethernet to ${videoSide}.`, "workhorse", "data");
  }

  if (monitors > 0) {
    add(bag, SHORT_HDMI, monitors, `${monitors} operator monitor${monitors === 1 ? "" : "s"} are HDMI only.`, "workhorse", "video");
  } else if (switcher !== "none") {
    add(bag, SHORT_HDMI, 1, "The video switcher gets one HDMI operator monitor.", "workhorse", "video");
  }

  const computerInputs = Math.max(0, computers);
  if (switcher === "sdi-only" && computerInputs > 0) {
    add(bag, HDMI_TO_SDI_NAME, computerInputs, `ATEM 2 M/E is SDI only, so each of ${computerInputs} computer input${computerInputs === 1 ? "" : "s"} gets a microconverter.`, "none", "gear");
    add(bag, SHORT_HDMI, computerInputs, `${computerInputs} short HDMI from each computer to its microconverter.`, "workhorse", "video");
    add(bag, SHORT_SDI, computerInputs, `${computerInputs} short SDI from each microconverter to the switcher.`, "workhorse", "video");
  } else if (switcher !== "none" && computerInputs > 0) {
    const hdmi = switcher === "hdmi-only" || switcher === "sdi-hdmi";
    if (hdmi) {
      addItem(
        bag,
        answers.videoControl === "boh" ? hdmiFor(Math.min(shortRun, 25)) : hdmiFor(15),
        computerInputs,
        `${computerInputs} show computer${computerInputs === 1 ? "" : "s"} feed the switcher at ${videoSide}.`,
        "workhorse",
        "video",
      );
    }
  } else if (switcher === "none" && projectorCount > 0 && computerInputs > 0) {
    addItem(bag, hdmiFor(shortRun), Math.min(projectorCount, computerInputs), "No switcher in this room, so the computer feeds the projector directly.", "workhorse", "video");
  }

  if (displays > 0 && switcher === "none" && projectorCount === 0) {
    addItem(bag, hdmiFor(shortRun), displays, `${displays} display${displays === 1 ? "" : "s"} need HDMI.`, "workhorse", "video");
  } else if (displays > 0 && dsms === 0 && switcher !== "none") {
    addItem(bag, hdmiFor(shortRun), displays, `${displays} TV${displays === 1 ? "" : "s"} in the room are HDMI.`, "workhorse", "video");
  }

  if (recorders > 0) {
    if (switcherHasSdi(switcher)) addItem(bag, sdiFor(25), recorders, `${recorders} recorder${recorders === 1 ? "" : "s"} take SDI from the switcher.`, "workhorse", "video");
    else add(bag, SHORT_HDMI, recorders, `${recorders} recorder${recorders === 1 ? "" : "s"} take HDMI from the switcher.`, "workhorse", "video");
    addItem(bag, xlrFor(25), recorders, `${recorders} recorder${recorders === 1 ? "" : "s"} also need an audio feed from the mixer.`, "workhorse", "audio");
  }

  if (answers.includeFiber) {
    add(bag, FIBER_REEL_NAME, 1, "Fiber was turned on for this room. It is never added unless someone asks for it.", "specialty", "video");
    add(bag, FIBER_SET_NAME, 1, "Fiber converter set for the reel that was turned on.", "none", "gear");
  } else {
    flags.push("Fiber is off. It is never added unless you turn it on.");
  }

  // LED
  const led = ledCableMath(panels);
  if (led) {
    add(bag, LED_DATA_MAIN, led.mainData, `${led.panels} LED panels in ${led.runs} run${led.runs === 1 ? "" : "s"} of 12: one main data cable per run.`, "none", "led");
    add(bag, LED_POWER_MAIN, led.mainPower, `${led.runs} main power cable${led.runs === 1 ? "" : "s"}, one per LED run.`, "none", "led");
    add(
      bag,
      LED_DATA_SHORT,
      led.shortData,
      `${led.shortDataBase} short data jumpers for the panels, plus ${led.shortDataExtra} extras (2 per run).`,
      "included",
      "led",
    );
    add(
      bag,
      LED_POWER_SHORT,
      led.shortPower,
      `${led.shortPowerBase} short power jumpers for the panels, plus ${led.shortPowerExtra} extras (2 per run).`,
      "included",
      "led",
    );
    flags.push("LED walls run best on 208V. Confirm 208V is available.");
  }
  if (projectors.some(projectorIs20k)) flags.push("20k projectors run best on 208V. Confirm 208V is available.");

  // Lighting
  if (consoles > 0 || fixtures > 0) {
    if (tier === "large") {
      add(bag, DMX_SPLITTER_NAME, 1, "Medium and large rooms get a DMX splitter with 3-pin and 5-pin outputs. Lighting control stays at FOH.", "none", "gear");
    }
    const clusters = fixtures > 0 ? Math.max(1, Math.ceil(fixtures / 4)) : 1;
    const loops = Math.max(0, fixtures - clusters);
    addItem(bag, dmxFor(tier === "large" ? longRun : shortRun), clusters, `${clusters} DMX home run${clusters === 1 ? "" : "s"} from FOH. Nearby fixtures loop.`, "workhorse", "lighting");
    if (loops > 0) addItem(bag, dmxFor(10), loops, `${loops} short DMX jumper${loops === 1 ? "" : "s"} loop clustered fixtures, trees, and uplights.`, "workhorse", "lighting");
  }

  // Power and safety
  let powerSummary = "";
  if (answers.powerSetup === "distro") {
    powerSummary = "FOH gets a 60A drop for the tech table only. Speakers, lights, and projectors feed from a 100–200A backstage distro.";
    if (!hasDistro) add(bag, DISTRO_NAME, 1, "No power distro is on the gear list. Large-room power lands on a backstage distro.", "none", "gear");
    const remote = (answers.flownTruss ? 1 : 0) + (projectorCount > 0 ? 1 : 0) + (fixtures > 0 ? 1 : 0);
    if (remote > 0) {
      addItem(bag, l21For(Math.min(longRun, 100)), remote, `${remote} L21-30 stringer${remote === 1 ? "" : "s"} take power from the distro to truss, trees, or projectors.`, "specialty", "power");
    }
    add(bag, STRIP_NAME, 2, "Two power strips at the FOH tech table.", "workhorse", "power");
    addItem(bag, acFor(25), 2, "Two 25' AC cords for the FOH tech table.", "workhorse", "power");
    const stagePower = speakers + arrays + subs + projectorCount;
    if (stagePower > 0) addItem(bag, acFor(shortRun), stagePower, `${stagePower} AC extension${stagePower === 1 ? "" : "s"} from the backstage distro to speakers and projectors.`, "workhorse", "power");
  } else {
    powerSummary = "This room uses wall outlets. Power strips and tri-taps cover the gear.";
    const devices = speakers + arrays + subs + projectorCount + displays + computers + (switcher !== "none" ? 1 : 0);
    const strips = Math.max(1, Math.ceil(Math.max(devices, 1) / 4));
    add(bag, STRIP_NAME, strips, `${strips} power strip${strips === 1 ? "" : "s"} for wall-outlet power.`, "workhorse", "power");
    add(bag, TRI_TAP_NAME, 1, "One tri-tap for the room's wall outlets.", "workhorse", "power");
    const cords = speakers + projectorCount + (switcher !== "none" ? 1 : 0);
    if (cords > 0) addItem(bag, acFor(25), cords, `${cords} AC extension cord${cords === 1 ? "" : "s"} to wall outlets.`, "workhorse", "power");
  }

  if (answers.walkwayCrossings > 0) {
    add(bag, GAFF_NAME, answers.walkwayCrossings, `${answers.walkwayCrossings} walkway crossing${answers.walkwayCrossings === 1 ? "" : "s"} need black gaff tape.`, tier === "small" ? "specialty" : "none", "safety");
  }
  if (answers.heavyWalkway) {
    const ramps = Math.max(1, answers.walkwayCrossings);
    add(bag, RAMP_NAME, ramps, `${ramps} low-profile 5-channel cable ramp${ramps === 1 ? "" : "s"} (unified SKU 209072) for a heavy walkway.`, "specialty", "safety");
  }

  if (longRun > 100 && (speakers > 0 || mixers > 0)) {
    add(bag, XLR_BARREL, 1, "The room is longer than the longest XLR, so a barrel is on the pull sheet if a run has to be joined.", "specialty", "audio");
  }

  flags.push(`Cable path hugs the ${wall} and avoids attendee doors where it can.`);
  if (answers.flownTruss) flags.push("Truss is flying. Cables follow the shortest path down the truss to backstage or FOH.");
  if (room.copies > 1) flags.push(`This package is for one room. Pull ${room.copies} identical copies.`);

  const lines: CableLine[] = [];
  for (const row of bag.values()) {
    if (row.base <= 0) continue;
    const spare = row.pullNote ? 0 : spareCount(row.base, tier, row.spareKind);
    const perRoom = row.base + spare;
    lines.push({
      id: row.id,
      productId: row.productId,
      name: row.name,
      quantity: perRoom * room.copies,
      base: row.base,
      spare,
      pullNote: row.pullNote,
      category: row.category,
      why: `${row.reasons.join(" ")} ${spareWhy(row.base, spare, tier, row.spareKind)}`,
      notes: "",
      perRoom,
      rooms: room.copies,
    });
  }
  lines.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));

  const nodes: SignalNode[] = [
    { id: "foh", label: "FOH tech", detail: mixers > 0 ? "Mixer and lighting control" : "Tech table" },
    { id: "stage", label: "Stage", detail: `${speakers + arrays + subs} speakers · ${projectorCount} projectors` },
  ];
  if (answers.videoControl === "boh" || answers.powerSetup === "distro") {
    nodes.push({
      id: "boh",
      label: "Backstage",
      detail: answers.videoControl === "boh" ? "Video control and computers" : "Power distro",
    });
  }
  if (answers.flownTruss) nodes.push({ id: "truss", label: "Truss", detail: "Flown drop to the wall path" });

  const edges: SignalEdge[] = [];
  const xlrLine = lines.find((line) => /xlr/i.test(line.name) && !line.pullNote);
  if (xlrLine) edges.push({ from: "foh", to: "stage", label: `${xlrLine.quantity} × ${xlrLine.name}` });
  const videoLine = lines.find((line) => line.category === "video" && !line.pullNote);
  if (videoLine) {
    edges.push({
      from: answers.videoControl === "boh" ? "boh" : "foh",
      to: "stage",
      label: `${videoLine.quantity} × ${videoLine.name}`,
    });
  }
  if (needsStagebox) edges.push({ from: "foh", to: answers.videoControl === "boh" ? "boh" : "stage", label: "2 × Ethernet to stagebox" });
  edges.push({ from: "foh", to: "stage", label: `Path along the ${wall}` });

  return {
    roomId: room.id,
    roomName: room.name,
    copies: room.copies,
    dimensions: room.dimensions,
    answers,
    flags,
    flowed: room.flowed,
    lines,
    nodes,
    edges,
    wiring: buildRoomWiring(room, answers),
    powerSummary,
  };
}

export function applyEdits(pkg: CablePackage, overrides: LineOverride[], customLines: CustomLine[]): CablePackage {
  const byId = new Map(overrides.map((row) => [row.id, row]));
  const lines: CableLine[] = [];
  for (const line of pkg.lines) {
    const edit = byId.get(line.id);
    if (edit?.removed) continue;
    const productId = edit && "productId" in edit ? edit.productId ?? null : line.productId;
    const catalog = productId ? catalogItem(productId) : null;
    const quantity = edit?.quantity != null && Number.isFinite(edit.quantity) ? Math.max(0, Math.floor(edit.quantity)) : line.quantity;
    lines.push({
      ...line,
      productId: catalog?.id ?? (edit && "productId" in edit ? null : line.productId),
      name: catalog?.name ?? (productId == null && edit && "productId" in edit ? line.name : line.name),
      pullNote: catalog ? false : line.pullNote || productId == null,
      quantity,
      notes: edit?.notes ?? line.notes,
      why: edit?.quantity != null && edit.quantity !== line.quantity ? `${line.why} Quantity edited by hand to ${quantity}.` : line.why,
    });
  }
  for (const custom of customLines) {
    const catalog = custom.productId ? catalogItem(custom.productId) : null;
    lines.push({
      id: custom.id,
      productId: catalog?.id ?? null,
      name: catalog?.name ?? custom.name,
      quantity: Math.max(0, Math.floor(custom.quantity)),
      base: custom.quantity,
      spare: 0,
      pullNote: !catalog,
      category: catalog ? "gear" : "note",
      why: "Added by hand.",
      notes: custom.notes,
      perRoom: custom.quantity,
      rooms: 1,
    });
  }
  return { ...pkg, lines };
}

export function pushableLines(pkg: CablePackage): CableLine[] {
  return pkg.lines.filter((line) => !line.pullNote && line.productId != null && line.quantity > 0);
}

/** Confirms every non-note line uses an id that exists in the cable catalog. */
export function assertCatalogLines(pkg: CablePackage): void {
  for (const line of pkg.lines) {
    if (line.pullNote || line.productId == null) continue;
    if (!catalogItem(line.productId)) throw new Error(`Line ${line.name} uses unknown product ${line.productId}.`);
  }
}

