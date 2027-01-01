import type { VoiceGender } from "./types.ts";

export const FIXED_VOICE: Record<VoiceGender, { id: string; name: string }> = {
  female: { id: "ara", name: "Ara" },
  male: { id: "leo", name: "Leo" },
};

export function fixedVoiceLabel(gender: VoiceGender) {
  const voice = FIXED_VOICE[gender];
  return gender === "male" ? `男声 ${voice.name}` : `女声 ${voice.name}`;
}
