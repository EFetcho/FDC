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
    },
  ];
}

function line(productId: string, name: string, quantity: number, groupId: string, groupName: string, quoteOnly = false): RawGroup["lines"][number] {
  return { productId, name, quantity, quoteOnly, internalOnly: false, groupId, groupName };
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
