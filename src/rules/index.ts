import type { RulePreset } from '../domain/types';
import { rulePresetSchema } from '../domain/schema';
import defaultJson from './presets/default.json';

export const DEFAULT_PRESET: RulePreset = rulePresetSchema.parse(defaultJson);

/** 프리셋 조회. 없으면 기본 프리셋으로 대체 */
export function resolvePreset(presets: readonly RulePreset[], presetId: string | undefined): RulePreset {
  return presets.find((p) => p.id === presetId) ?? presets.find((p) => p.id === DEFAULT_PRESET.id) ?? DEFAULT_PRESET;
}
