// What this plugin adds to the vendored thread list: a section's "+" opens
// New thread on the section's default project, then applies its default
// provider, model and reasoning level to the new-thread composer.
//
// scripts/vendor.mjs wires the two exports into bb's bundled list:
// - `withSectionDefaults` wraps the list component, to mount the bridge below;
// - `openSectionCompose` replaces the section "+" handler, which bb calls with
//   `projectId: null` (meaning "the last project").
import { Fragment, useEffect, useState, type ComponentType } from "react";
import { experimental_useActiveComposer, useRpc, type PluginRpcClient } from "@get-bb/plugin-sdk/app";
import type { rpcContract, SectionDefaults } from "../contract.ts";

type Client = PluginRpcClient<typeof rpcContract>;
type Selection = Parameters<NonNullable<ReturnType<typeof experimental_useActiveComposer>>["setSelection"]>[0];
type OpenCompose = (args: { projectId: string | null; sectionId: string | null; split?: boolean }) => void;

let client: Client | null = null;
let pendingSelection: Selection | null = null;
const listeners = new Set<() => void>();

function warn(what: string, error: unknown) {
  console.warn(`sections: ${what}: ${error instanceof Error ? error.message : String(error)}`);
}

function selectionFor(defaults: SectionDefaults | null): Selection | null {
  if (!defaults?.providerId) return null;
  return {
    ...(defaults.projectId ? { projectId: defaults.projectId } : {}),
    providerId: defaults.providerId,
    ...(defaults.model ? { model: defaults.model } : {}),
    ...(defaults.reasoningLevel ? { reasoningLevel: defaults.reasoningLevel } : {}),
  };
}

/** The vendored list calls this instead of opening New thread with no project. */
export function openSectionCompose(sectionId: string, split: boolean | undefined, open: OpenCompose): void {
  const apply = (defaults: SectionDefaults | null) => {
    pendingSelection = selectionFor(defaults);
    open({ projectId: defaults?.projectId ?? null, sectionId, split });
    for (const listener of listeners) listener();
  };
  if (client === null) {
    apply(null);
    return;
  }
  client.call("sectionDefaults", { sectionId }).then(
    ({ defaults }) => apply(defaults),
    (error: unknown) => {
      warn("could not read the section's defaults", error);
      apply(null);
    },
  );
}

/** Applies a pending model selection once the new-thread composer is active. */
function SectionDefaultsBridge() {
  client = useRpc<typeof rpcContract>();
  const composer = experimental_useActiveComposer();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const listener = () => setTick((n) => n + 1);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
  const scopeKind = composer?.scope.kind;
  useEffect(() => {
    if (pendingSelection === null || composer === null || scopeKind !== "new-thread") return;
    const selection = pendingSelection;
    pendingSelection = null;
    composer.setSelection(selection).catch((error: unknown) => warn("could not apply the section's model", error));
  }, [composer, scopeKind, tick]);
  return null;
}

export function withSectionDefaults<P extends object>(List: ComponentType<P>): ComponentType<P> {
  function SectionsThreadList(props: P) {
    return (
      <Fragment>
        <List {...props} />
        <SectionDefaultsBridge />
      </Fragment>
    );
  }
  return SectionsThreadList;
}
