import { Audio } from "expo-av";
import { Platform } from "react-native";

let activeSound: Audio.Sound | null = null;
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

  if (!activeSound) return;
  try {
    await activeSound.stopAsync();
    await activeSound.unloadAsync();
  } catch {
    // Ignore cleanup errors on already-unloaded sound
  } finally {
    activeSound = null;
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

  await Audio.setAudioModeAsync({
    playsInSilentModeIOS: true,
    staysActiveInBackground: false,
  });

  const { sound } = await Audio.Sound.createAsync(
    { uri },
    { shouldPlay: true },
    (status) => {
      if (status.isLoaded && status.didJustFinish) {
        onFinished?.();
        void stopSpeech();
      }
    },
  );
  activeSound = sound;
}
