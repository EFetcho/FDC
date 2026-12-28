import type { RawGroup, ShowSummary } from "./types";

export const SAMPLE_ORDER_ID = "sample-hearten";

export function sampleShows(): ShowSummary[] {
  return [
    {
      orderId: SAMPLE_ORDER_ID,
      orderName: "Hearten House Gala",
      eventId: "968965",
      eventName: "Hearten House Gala",
      client: "Hearten House",
      statusLabel: "Confirmed",
      dateBegin: "2027-02-27",
      dateEnd: "2027-02-27",
      leavesAt: "2027-02-27",
      returnAt: "2027-02-28",
      total: null,
      locked: false,
      venue: "Kruse Plaza",
    },
    {
      orderId: "sample-gs",
      orderName: "General Session",
      eventId: "sample-gs",
      eventName: "Sample General Session",
      client: "FDC",
      statusLabel: "Confirmed",
      dateBegin: "2027-03-12",
      dateEnd: "2027-03-12",
      leavesAt: "2027-03-11",
      returnAt: "2027-03-13",
      total: null,
      locked: false,
      venue: "Sample Ballroom",
    },
  ];
}

function line(productId: string, name: string, quantity: number, groupId: string, groupName: string, quoteOnly = false): RawGroup["lines"][number] {
  return { productId, name, quantity, quoteOnly, internalOnly: false, groupId, groupName };
}

export function sampleGeneralSessionGroups(): RawGroup[] {
  return [
    {
      id: "gs-audio",
      name: "General Session Audio - Sample Ballroom (120' x 80' x 22')",
      lines: [
        line("145219", "Yamaha DM7 Compact Digital Mixer DM7C", 1, "gs-audio", "General Session Audio"),
        line("145236", "Yamaha Rio 1608-D2 Dante Stagebox", 1, "gs-audio", "General Session Audio"),
        line("146548", "Shure ULXD QUAD Wireless Mic Combo (J50)", 2, "gs-audio", "General Session Audio"),
        line("145204", "QSC K12.2 12\" Powered Active Speaker", 4, "gs-audio", "General Session Audio"),
        line("145196", "QSC KS118 Subwoofer w/Soft cover", 2, "gs-audio", "General Session Audio"),
      ],
    },
    {
      id: "gs-video",
      name: "General Session Video - Sample Ballroom (120' x 80' x 22')",
      lines: [
        line("145034", "Blackmagic ATEM 2ME Constellation Rack SDI/HDMI Video Switcher", 1, "gs-video", "General Session Video"),
        line("145280", "Apple MacBook Pro 14\" 2023 M4 (Single Video Output)", 2, "gs-video", "General Session Video"),
        line("145294", "Video Playback Machines (Primary & Backup)", 1, "gs-video", "General Session Video"),
        line("145252", "JVC 4K PTZ Robo Cam", 3, "gs-video", "General Session Video"),
        line("176084", "Epson 20k Lumen Laser Projector - EB-PU2220B", 2, "gs-video", "General Session Video"),
        line("152198", "Downstage Confidence Monitor (Pair)", 1, "gs-video", "General Session Video"),
        line("145067", "HP Pro LED Computer Monitor", 1, "gs-video", "General Session Video"),
        line("145017", "Decimator MD-Cross w/Test Pattern", 1, "gs-video", "General Session Video"),
      ],
    },
  ];
}

export function sampleGroups(): RawGroup[] {
  return [
    {
      id: "529505",
      name: "Audio",
      lines: [
        line("145197", "Yamaha DM3D Digital Mixer (Dante DM3-D)", 1, "529505", "Audio"),
        line("145204", "QSC K12.2 12\" Powered Active Speaker", 6, "529505", "Audio"),
        line("145196", "QSC KS118 Subwoofer w/Soft cover", 2, "529505", "Audio"),
        line("145162", "Yamaha Tio 1608-D Dante Stagebox", 1, "529505", "Audio"),
      ],
    },
    {
      id: "529501",
      name: "Video",
      lines: [
        line("232950", "Roland VR-6HD Switcher", 1, "529501", "Video"),
        line("335924", "Epson 10k Laser Projector - 10,000 Lumens", 2, "529501", "Video"),
        line("145067", "HP Pro LED Computer Monitor", 1, "529501", "Video"),
        line("145280", "Apple MacBook Pro 14\" 2023 M4 (Single Video Output)", 2, "529501", "Video"),
      ],
    },
  ];
}
