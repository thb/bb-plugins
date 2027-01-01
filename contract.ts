import { defineRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { PREFERENCE_KEYS, preferencesShape } from "./preferences.ts";

/**
 * What a section's "+" (New thread in this section) preselects. Every field is
 * optional: a missing field keeps bb's usual choice (the last project, the
 * default model).
 */
export const sectionDefaultsSchema = z
  .object({
    projectId: z.string().min(1).max(200).optional(),
    providerId: z.string().min(1).max(200).optional(),
    model: z.string().min(1).max(200).optional(),
    /** Provider-defined, e.g. low, medium, high, xhigh, max. */
    reasoningLevel: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/).optional(),
    /** Key of the Tadah project (board) the section works on, e.g. FBX. */
    tadahProject: z
      .string()
      .regex(/^[A-Z][A-Z0-9]{0,9}$/, { message: "Tadah project keys are upper case, e.g. FBX" })
      .optional(),
  })
  .strict();

export type SectionDefaults = z.infer<typeof sectionDefaultsSchema>;
export const sectionDefaultsMapSchema = z.record(z.string().min(1).max(200), sectionDefaultsSchema);
export type SectionDefaultsMap = z.infer<typeof sectionDefaultsMapSchema>;

const preferenceKey = z.enum(PREFERENCE_KEYS);

export const rpcContract = defineRpcContract({
  // Used as-is by the vendored thread list.
  listPreferences: {
    input: z.null(),
    output: z.object({ preferences: preferencesShape }).strict(),
  },
  setPreference: {
    input: z.object({ key: preferenceKey, value: z.unknown(), origin: z.string().min(1).optional() }).strict(),
    output: z.object({ key: preferenceKey, value: z.unknown() }).strict(),
  },
  resetPreference: {
    input: z.object({ key: preferenceKey }).strict(),
    output: z.object({ key: preferenceKey, value: z.unknown() }).strict(),
  },
  // Added by this plugin.
  sectionDefaults: {
    input: z.object({ sectionId: z.string().min(1).max(200) }).strict(),
    output: z.object({ defaults: sectionDefaultsSchema.nullable() }).strict(),
  },
});
