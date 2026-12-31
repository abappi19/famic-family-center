import type { CenterCapability } from '../descriptor.type';

export type WizardStep = 'name' | 'files' | 'access' | 'push' | 'family' | 'invite';

const ALL: { step: WizardStep; needs?: CenterCapability }[] = [
  { step: 'name' },
  { step: 'files', needs: 'attachments' },
  { step: 'access' },
  { step: 'push', needs: 'push:gateway' },
  { step: 'family' },
  { step: 'invite' },
];

/** The steps this center can do: an older one without a capability skips its step. */
export const stepsFor = (capabilities: readonly CenterCapability[]): WizardStep[] =>
  ALL.filter((s) => !s.needs || capabilities.includes(s.needs)).map((s) => s.step);

export const nextStep = (steps: WizardStep[], at: WizardStep) =>
  steps[Math.min(steps.indexOf(at) + 1, steps.length - 1)]!;

export const previousStep = (steps: WizardStep[], at: WizardStep) =>
  steps[Math.max(steps.indexOf(at) - 1, 0)]!;
