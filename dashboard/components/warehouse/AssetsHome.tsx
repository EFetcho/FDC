"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type ReactNode } from "react";
import ChangeTask from "./ChangeTask";
import FindIt from "./FindIt";
import IdentifyScan from "./IdentifyScan";
import ItemLookup from "./ItemLookup";
import RfPower from "./RfPower";

const MODES = ["convert", "add", "identify", "lookup", "find"] as const;
type Mode = (typeof MODES)[number];

const TASKS: { mode: Mode; title: string; detail: string; needsAdd?: boolean }[] = [
  { mode: "convert", title: "RFID conversion", detail: "Scan one barcode, then the new tag." },
  { mode: "add", title: "Add asset", detail: "Add a new unit to an item.", needsAdd: true },
  { mode: "identify", title: "Identification scan", detail: "See what is in a case." },
  { mode: "lookup", title: "Item lookup", detail: "Look up a barcode, RFID tag, or asset tag." },
  { mode: "find", title: "Find it", detail: "Home in on one tag." },
];

function parseMode(value: string | null): Mode | null {
  if (value && (MODES as readonly string[]).includes(value)) return value as Mode;
  return null;
}

export default function AssetsHome({
  canAdd,
  profile,
  flow,
  add,
}: {
  canAdd: boolean;
  profile: string;
  flow: ReactNode;
  add: ReactNode;
}) {
  const params = useSearchParams();
  const router = useRouter();
  const requested = parseMode(params.get("mode"));
  const mode = requested === "add" && !canAdd ? null : requested;
  const target = params.get("target") ?? "";

  function setTarget(code: string) {
    if (!code) {
      router.replace("/warehouse/assets?mode=find");
      return;
    }
    router.replace(`/warehouse/assets?mode=find&target=${encodeURIComponent(code)}`);
  }

  if (mode === "identify") return <IdentifyScan profile={profile} />;

  return (
    <>
      <RfPower compact profile={profile} />
      {mode === "find" ? <p className="wh-rf-note">Set RF power to Low for a tighter range.</p> : null}
      {mode ? <ChangeTask /> : (
        <div className="wh-picker" role="list" aria-label="Asset tasks">
          {TASKS.filter((task) => !task.needsAdd || canAdd).map((task) => (
            <Link className="wh-task" href={`/warehouse/assets?mode=${task.mode}`} key={task.mode}>
              <strong>{task.title}</strong>
              <span>{task.detail}</span>
            </Link>
          ))}
        </div>
      )}
      {mode === "convert" ? flow : null}
      {mode === "add" ? add : null}
      {mode === "lookup" ? <ItemLookup /> : null}
      {mode === "find" ? <FindIt target={target} onTarget={setTarget} /> : null}
    </>
  );
}
