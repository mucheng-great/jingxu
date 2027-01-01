import { create } from "zustand";

type Clock = {
  time: number;
  playing: boolean;
  muted: boolean;
  burn: boolean;
  setTime: (time: number) => void;
  setPlaying: (playing: boolean) => void;
  setMuted: (muted: boolean) => void;
  setBurn: (burn: boolean) => void;
};

export const useClock = create<Clock>((set) => ({
  time: 0,
  playing: false,
  muted: true,
  burn: true,
  setTime: (time) => set({ time }),
  setPlaying: (playing) => set({ playing }),
  setMuted: (muted) => set({ muted }),
  setBurn: (burn) => set({ burn }),
}));
