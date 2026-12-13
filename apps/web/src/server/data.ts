import { DEMO_END, scorecard, type DailyAggregate, type Incident, type Scorecard } from "@driftgauge/core";
import { getRepository } from "./context";
import type { ModelRow } from "./repository";

export interface ModelView {
  model: ModelRow;
  days: DailyAggregate[];
  scorecard: Scorecard;
  incidents: Incident[];
  openIncidents: number;
}

export function fleet(): { models: ModelView[]; incidents: Incident[]; simulated: boolean; end: string } {
  const repo = getRepository();
  const incidents = repo.listIncidents({ limit: 1000 });
  const models = repo.listModels().map((model) => {
    const days = repo.getDays(model.id);
    const mine = incidents.filter((i) => i.model === model.id);
    return { model, days, scorecard: scorecard(days), incidents: mine, openIncidents: mine.filter((i) => !i.resolved_day).length };
  });
  const ends = models.map((m) => m.days[m.days.length - 1]?.day ?? "").sort();
  return { models, incidents, simulated: models.some((m) => m.model.simulated), end: ends[ends.length - 1] ?? DEMO_END };
}

export function modelView(id: string): ModelView | null {
  const repo = getRepository();
  const model = repo.getModel(id);
  if (!model) return null;
  const days = repo.getDays(id);
  const incidents = repo.listIncidents({ modelId: id });
  return { model, days, scorecard: scorecard(days), incidents, openIncidents: incidents.filter((i) => !i.resolved_day).length };
}

export const modelHref = (id: string) => "/models/" + id.split("/").map(encodeURIComponent).join("/");
