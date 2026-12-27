import { Audio } from "expo-av";

let activeSound: Audio.Sound | null = null;

export async function stopSpeech(): Promise<void> {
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
