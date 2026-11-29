import { useResourcesStore } from "@/stores/resources.store";
import type { Module } from "@/types";
import { ref } from "vue";

// Shared singleton: every consumer (sidebar menu gating, Master > Modules,
// ...) reads and mutates the same `modules` ref, so toggles propagate
// instantly without re-fetching stale cached copies.
const modules = ref<Module[]>([]);

function toModuleArray(items: unknown): Module[] {
  if (Array.isArray(items)) return items as Module[];
  if (items && typeof items === "object" && Array.isArray((items as any).data)) {
    return (items as any).data as Module[];
  }
  return [];
}

export function useModules() {
  const resources = useResourcesStore();

  async function fetchModules(): Promise<Module[]> {
    // useCache=false: always hit the server for module state (e.g. is_active)
    // so sidebar gating reflects the latest toggle immediately.
    const items = await resources.fetchAll("modules", undefined, true, false);
    // fetchAll swallows errors and returns []; only replace on a real read so a
    // transient network hiccup never wipes sidebar gating.
    if (resources.errors["modules"]) return modules.value;
    modules.value = toModuleArray(items ?? resources.records("modules"));
    return modules.value;
  }

  // Initial load (best-effort); consumers re-read the shared ref reactively.
  void fetchModules().catch(() => {
    /* keep current modules on transient failure */
  });

  async function addModule(mod: Module) {
    await resources.create(
      "modules",
      mod as unknown as Record<string, unknown>,
    );
    await fetchModules();
  }

  async function updateModule(id: string | number, data: Partial<Module>) {
    // Optimistic local update so the sidebar reacts before the server
    // round-trip completes; re-fetch then reconciles with server truth.
    const idx = modules.value.findIndex((m) => String(m.id) === String(id));
    const prev = idx > -1 ? modules.value[idx] : undefined;
    if (idx > -1) {
      modules.value = modules.value.map((m, i) =>
        i === idx ? { ...m, ...data } : m,
      );
    }
    try {
      await resources.update(
        "modules",
        String(id),
        data as unknown as Record<string, unknown>,
      );
      await fetchModules();
    } catch (err) {
      // Revert optimistic change on failure.
      if (idx > -1 && prev) {
        modules.value = modules.value.map((m, i) => (i === idx ? prev : m));
      }
      throw err;
    }
  }

  async function removeModule(id: string | number) {
    await resources.remove("modules", String(id));
    await fetchModules();
  }

  return {
    modules,
    fetchModules,
    addModule,
    updateModule,
    removeModule,
  };
}
