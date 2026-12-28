import type { WireDevice, WireLink, WiringSheet } from "./wiring";

export type PlacedPort = {
  id: string;
  label: string;
  side: "in" | "out";
  x: number;
  y: number;
};

export type PlacedDevice = WireDevice & {
  x: number;
  y: number;
  width: number;
  height: number;
  placedPorts: PlacedPort[];
};

export type PlacedLink = WireLink & {
  points: { x: number; y: number }[];
};

export type SheetLayout = {
  width: number;
  height: number;
  devices: PlacedDevice[];
  links: PlacedLink[];
};

const COL_X = [0, 28, 318, 608, 898, 1188];
const BOX_W = 236;
const TOP = 78;

function portY(deviceY: number, index: number): number {
  return deviceY + 62 + index * 18;
}

export function layoutSheet(sheet: WiringSheet): SheetLayout {
  const columns = new Map<number, WireDevice[]>();
  for (const device of sheet.devices) {
    const list = columns.get(device.column) ?? [];
    list.push(device);
    columns.set(device.column, list);
  }

  const placed: PlacedDevice[] = [];
  let maxBottom = TOP;
  for (let column = 1; column <= 5; column++) {
    let y = TOP;
    for (const device of columns.get(column) ?? []) {
      const rows = Math.max(
        device.ports.filter((port) => port.side === "in").length,
        device.ports.filter((port) => port.side === "out").length,
        1,
      );
      const height = 56 + rows * 18;
      const x = COL_X[column];
      const placedPorts: PlacedPort[] = [];
      const inputs = device.ports.filter((port) => port.side === "in");
      const outputs = device.ports.filter((port) => port.side === "out");
      inputs.forEach((port, index) => placedPorts.push({ ...port, x, y: portY(y, index) }));
      outputs.forEach((port, index) => placedPorts.push({ ...port, x: x + BOX_W, y: portY(y, index) }));
      placed.push({ ...device, x, y, width: BOX_W, height, placedPorts });
      y += height + 26;
      maxBottom = Math.max(maxBottom, y);
    }
  }

  const byId = new Map(placed.map((device) => [device.id, device]));
  const laneCount = new Map<string, number>();
  const links: PlacedLink[] = [];
  for (const item of sheet.links) {
    const from = byId.get(item.fromDevice);
    const to = byId.get(item.toDevice);
    const fromPort = from?.placedPorts.find((port) => port.id === item.fromPort);
    const toPort = to?.placedPorts.find((port) => port.id === item.toPort);
    if (!from || !to || !fromPort || !toPort) continue;
    const gutter = `${from.column}-${to.column}`;
    const lane = laneCount.get(gutter) ?? 0;
    laneCount.set(gutter, lane + 1);
    const startX = fromPort.x;
    const endX = toPort.x;
    const gap = Math.max(28, endX - startX);
    const step = Math.max(4, Math.min(8, Math.floor((gap - 18) / 8)));
    const midX = startX + 10 + (lane % 8) * step;
    const points =
      to.column > from.column + 1
        ? [
            { x: startX, y: fromPort.y },
            { x: midX, y: fromPort.y },
            { x: midX, y: 58 + lane * 6 },
            { x: endX - 16 - (lane % 8) * step, y: 58 + lane * 6 },
            { x: endX - 16 - (lane % 8) * step, y: toPort.y },
            { x: endX, y: toPort.y },
          ]
        : [
            { x: startX, y: fromPort.y },
            { x: midX, y: fromPort.y },
            { x: midX, y: toPort.y },
            { x: endX, y: toPort.y },
          ];
    links.push({ ...item, points });
  }

  const rail = 430;
  const width = COL_X[5] + BOX_W + 24 + rail;
  const height = maxBottom + 36;
  return { width, height, devices: placed, links };
}
