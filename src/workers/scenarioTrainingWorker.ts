import { getAugmentedTrainingPresets, getScenarioPresets, getScenarioReferenceProfiles } from "@/data/scenarioLibrary";
import { trainScenarioModel } from "@/lib/scenarioModel";

self.onmessage = () => {
  try {
    const sourcePresets = getScenarioPresets();
    const augmentedPresets = getAugmentedTrainingPresets();
    const existingSyntheticCount = sourcePresets.filter((preset) => preset.sourceRunId && preset.sourceRunId !== preset.id).length;
    const model = trainScenarioModel([...sourcePresets, ...augmentedPresets]);
    const labeledCases = getScenarioReferenceProfiles(sourcePresets);
    self.postMessage({
      type: "ready",
      model,
      labeledCases,
      augmentedCount: augmentedPresets.length + existingSyntheticCount,
      classCount: model.classes.length,
    });
  } catch (error) {
    self.postMessage({
      type: "error",
      message: error instanceof Error ? error.message : "Could not prepare the CSV scenario model.",
    });
  }
};

export {};
