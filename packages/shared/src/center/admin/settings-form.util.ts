import type { AdminSettingsPatch, CenterSettings } from '../admin-api.type';

import { type SettingsValues, type WizardValues, toBytes, toMb } from './admin.schema';

export const toFormValues = (s: CenterSettings): SettingsValues => ({
  name: s.name,
  accent: s.accent,
  description: s.description,
  signup: s.signup,
  createFamily: s.createFamily,
  families: s.families,
  maxMembers: s.maxMembers,
  attachments: s.attachments,
  uploadMb: toMb(s.maxUploadBytes),
  retentionDays: s.retentionDays,
  pushGateway: s.pushGateway,
  linkPreviews: s.linkPreviews,
  gifs: s.gifs,
});

/** Only the fields that changed, since PATCH takes any subset and each write lands in the audit log. */
export const changedFields = (
  next: AdminSettingsPatch,
  current: CenterSettings,
): AdminSettingsPatch =>
  Object.fromEntries(
    Object.entries(next).filter(([key, value]) => current[key as keyof CenterSettings] !== value),
  );

export function toPatch(values: SettingsValues, current: CenterSettings): AdminSettingsPatch {
  const { uploadMb, ...rest } = values;
  return changedFields({ ...rest, maxUploadBytes: toBytes(uploadMb) }, current);
}

/** The wizard's fields as a patch of only what changed, so Continue on an untouched step writes nothing. */
export function wizardPatch(values: WizardValues, current: CenterSettings): AdminSettingsPatch {
  const { uploadMb, ...rest } = values;
  return changedFields({ ...rest, maxUploadBytes: toBytes(uploadMb) }, current);
}
