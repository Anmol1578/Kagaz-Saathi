import {
  createAudioPlayer,
  setAudioModeAsync,
  type AudioPlayer,
} from "expo-audio";
import { Platform } from "react-native";

let activePlayer: AudioPlayer | null = null;
let activeSubscription: { remove: () => void } | null = null;
let activeWebAudio: HTMLAudioElement | null = null;

export async function stopSpeech(): Promise<void> {
  if (Platform.OS === "web" && activeWebAudio) {
    try {
      activeWebAudio.pause();
      activeWebAudio.currentTime = 0;
    } catch {
      // Ignore web audio cleanup error
    } finally {
      activeWebAudio = null;
    }
  }

  if (activeSubscription) {
    try {
      activeSubscription.remove();
    } catch {
      // Ignore listener cleanup error
    } finally {
      activeSubscription = null;
    }
  }

  if (!activePlayer) return;
  try {
    activePlayer.pause();
    activePlayer.remove();
  } catch {
    // Ignore cleanup errors on already-released player
  } finally {
    activePlayer = null;
  }
}

export async function playSpeechFromUrl(
  uri: string,
  onFinished?: () => void,
): Promise<void> {
  await stopSpeech();

  if (Platform.OS === "web" && typeof window !== "undefined") {
    const audio = new window.Audio(uri);
    activeWebAudio = audio;
    audio.onended = () => {
      activeWebAudio = null;
      onFinished?.();
    };
    audio.onerror = () => {
      activeWebAudio = null;
      onFinished?.();
    };
    await audio.play();
    return;
  }

  await setAudioModeAsync({
    playsInSilentMode: true,
    shouldPlayInBackground: false,
  });

  const player = createAudioPlayer({ uri });
  activePlayer = player;
  activeSubscription = player.addListener("playbackStatusUpdate", (status) => {
    if (status.didJustFinish) {
      onFinished?.();
      void stopSpeech();
    }
  });
  player.play();
}
