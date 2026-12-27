'use client';

/**
 * Automatic Microphone ↔ Music Ducking / Pause-Resume Coordinator
 *
 * Whenever ANY part of the web app acquires the microphone via:
 *   - `navigator.mediaDevices.getUserMedia({ audio: ... })`
 *   - `window.SpeechRecognition` / `window.webkitSpeechRecognition`
 *
 * This module automatically:
 *   1. Pauses any currently playing in-page music/media (`<audio>`, `<video>`,
 *      `MiniPlayer`, `NoiseGenerator`, etc.) and remembers what was playing.
 *   2. Pauses macOS system music (NetEase Cloud Music, Apple Music, Spotify, etc.)
 *      via `/__desktop/v1/lyrics` (`mic-pause`), only if music is actually playing.
 *   3. Tracks every audio `MediaStreamTrack` (`stop()` / `ended`) and recognition
 *      session with reference counting.
 *   4. Once all microphone sessions finish (with a short debounce to avoid stutter
 *      across back-to-back voice turns), automatically resumes only the music that
 *      was paused by us.
 */

export const MIC_AUDIO_DUCK_EVENT = 'jackyun-mic-audio-duck';

declare global {
  interface Window {
    __JY_MIC_MUSIC_DUCKING_INSTALLED__?: boolean;
  }
}

let activeSessions = 0;
let sessionSeq = 0;
let resumeTimer: ReturnType<typeof setTimeout> | null = null;
const pausedDomMedia = new Set<HTMLMediaElement>();
const activeTokens = new Set<string>();

function isDesktopBridgeAvailable(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.location.hostname === '127.0.0.1' ||
    window.location.hostname === 'localhost' ||
    Boolean((window as unknown as { __TAURI__?: unknown }).__TAURI__)
  );
}

async function requestDesktopMicPause(token: string): Promise<boolean> {
  if (!isDesktopBridgeAvailable()) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 700);
  try {
    const res = await fetch('/__desktop/v1/lyrics', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'mic-pause', token }),
      signal: controller.signal,
    });
    if (!res.ok) return false;
    const data = await res.json().catch(() => null);
    return Boolean(data?.result?.paused);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function requestDesktopMicResume(token: string, immediate = false): void {
  if (!isDesktopBridgeAvailable()) return;
  const payload = JSON.stringify({ action: 'mic-resume', token, immediate });
  if (immediate && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
    try {
      navigator.sendBeacon('/__desktop/v1/lyrics', new Blob([payload], { type: 'application/json' }));
      return;
    } catch {
      // fall through to fetch
    }
  }
  void fetch('/__desktop/v1/lyrics', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: payload,
    keepalive: immediate,
  }).catch(() => {});
}

function pauseInPageMedia(): boolean {
  let pausedAny = false;
  if (typeof document !== 'undefined') {
    const elements = document.querySelectorAll<HTMLMediaElement>('audio, video');
    elements.forEach((el) => {
      if (el.dataset.jyTts === '1') return;
      if (!el.paused && !el.ended) {
        try {
          el.pause();
          pausedDomMedia.add(el);
          pausedAny = true;
        } catch {
          // ignore
        }
      }
    });
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(MIC_AUDIO_DUCK_EVENT, { detail: { active: true } }));
  }
  return pausedAny;
}

function resumeInPageMedia(): void {
  const toResume = Array.from(pausedDomMedia);
  pausedDomMedia.clear();
  for (const el of toResume) {
    if (el.isConnected && el.paused && !el.ended) {
      el.play().catch(() => {});
    }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(MIC_AUDIO_DUCK_EVENT, { detail: { active: false } }));
  }
}

/**
 * Acquire a ref-counted microphone audio session.
 * Pauses in-page & system music on 0 -> 1 transition and returns an idempotent `release()` callback.
 */
export async function acquireMicAudioSession(waitForSettle = true): Promise<() => void> {
  const token = `mic-${Date.now()}-${++sessionSeq}`;
  if (resumeTimer) {
    clearTimeout(resumeTimer);
    resumeTimer = null;
  }

  const wasIdle = activeSessions === 0;
  activeSessions += 1;
  activeTokens.add(token);

  if (wasIdle) {
    const pausedLocal = pauseInPageMedia();
    const pausedSystem = await requestDesktopMicPause(token);
    // Give CoreAudio / Bluetooth headset a brief window to settle before opening the mic
    if (waitForSettle && (pausedLocal || pausedSystem)) {
      await new Promise((resolve) => setTimeout(resolve, 140));
    }
  } else {
    void requestDesktopMicPause(token);
  }

  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeTokens.delete(token);
    activeSessions = Math.max(0, activeSessions - 1);
    requestDesktopMicResume(token, false);

    if (activeSessions === 0) {
      if (resumeTimer) clearTimeout(resumeTimer);
      resumeTimer = setTimeout(() => {
        resumeTimer = null;
        if (activeSessions === 0) {
          resumeInPageMedia();
        }
      }, 450);
    }
  };
}

/**
 * Synchronous variant for APIs like `SpeechRecognition.start()` that must run within the user gesture turn.
 */
function acquireMicAudioSessionSync(): () => void {
  const token = `mic-sync-${Date.now()}-${++sessionSeq}`;
  if (resumeTimer) {
    clearTimeout(resumeTimer);
    resumeTimer = null;
  }

  const wasIdle = activeSessions === 0;
  activeSessions += 1;
  activeTokens.add(token);

  if (wasIdle) {
    pauseInPageMedia();
  }
  void requestDesktopMicPause(token);

  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeTokens.delete(token);
    activeSessions = Math.max(0, activeSessions - 1);
    requestDesktopMicResume(token, false);

    if (activeSessions === 0) {
      if (resumeTimer) clearTimeout(resumeTimer);
      resumeTimer = setTimeout(() => {
        resumeTimer = null;
        if (activeSessions === 0) {
          resumeInPageMedia();
        }
      }, 450);
    }
  };
}

/**
 * Install global interceptors for `getUserMedia` (when audio is requested) and `SpeechRecognition`.
 * Safe to call multiple times; installs at most once per window.
 */
export function installMicMusicDucking(): void {
  if (typeof window === 'undefined') return;
  if (window.__JY_MIC_MUSIC_DUCKING_INSTALLED__) return;
  window.__JY_MIC_MUSIC_DUCKING_INSTALLED__ = true;

  // 1. Intercept navigator.mediaDevices.getUserMedia
  const mediaDevices = navigator.mediaDevices;
  if (mediaDevices && typeof mediaDevices.getUserMedia === 'function') {
    const originalGetUserMedia = mediaDevices.getUserMedia.bind(mediaDevices);
    mediaDevices.getUserMedia = async function wrappedGetUserMedia(
      constraints?: MediaStreamConstraints,
    ): Promise<MediaStream> {
      const wantsAudio = Boolean(constraints && constraints.audio);
      if (!wantsAudio) {
        return originalGetUserMedia(constraints);
      }

      const release = await acquireMicAudioSession(true);
      let stream: MediaStream;
      try {
        stream = await originalGetUserMedia(constraints);
      } catch (err) {
        release();
        throw err;
      }

      const audioTracks = stream.getAudioTracks();
      if (audioTracks.length === 0) {
        release();
        return stream;
      }

      const aliveTracks = new Set<MediaStreamTrack>(audioTracks);
      const markTrackDone = (track: MediaStreamTrack) => {
        if (!aliveTracks.delete(track)) return;
        if (aliveTracks.size === 0) {
          release();
        }
      };

      for (const track of audioTracks) {
        if (track.readyState === 'ended') {
          markTrackDone(track);
          continue;
        }
        const origStop = track.stop.bind(track);
        track.stop = () => {
          try {
            origStop();
          } finally {
            markTrackDone(track);
          }
        };
        track.addEventListener('ended', () => markTrackDone(track), { once: true });
      }

      return stream;
    };
  }

  // 2. Intercept SpeechRecognition / webkitSpeechRecognition
  const w = window as unknown as Record<string, unknown>;
  for (const ctorName of ['SpeechRecognition', 'webkitSpeechRecognition'] as const) {
    const OrigCtor = w[ctorName] as (new () => Record<string, unknown>) | undefined;
    if (typeof OrigCtor !== 'function') continue;

    const WrappedSpeechRecognition = function (this: unknown) {
      const instance = new OrigCtor();
      let activeRelease: (() => void) | null = null;
      const finish = () => {
        if (!activeRelease) return;
        const fn = activeRelease;
        activeRelease = null;
        fn();
      };

      const origStart = typeof instance.start === 'function'
        ? (instance.start as () => void).bind(instance)
        : null;
      if (origStart) {
        instance.start = () => {
          finish();
          activeRelease = acquireMicAudioSessionSync();
          try {
            origStart();
          } catch (err) {
            finish();
            throw err;
          }
        };
      }

      const origStop = typeof instance.stop === 'function'
        ? (instance.stop as () => void).bind(instance)
        : null;
      if (origStop) {
        instance.stop = () => {
          try {
            origStop();
          } finally {
            // Actual release happens on 'end' event, with fallback safety if end doesn't fire
            setTimeout(() => finish(), 1200);
          }
        };
      }

      const origAbort = typeof instance.abort === 'function'
        ? (instance.abort as () => void).bind(instance)
        : null;
      if (origAbort) {
        instance.abort = () => {
          try {
            origAbort();
          } finally {
            finish();
          }
        };
      }

      if (typeof instance.addEventListener === 'function') {
        (instance.addEventListener as (ev: string, cb: () => void) => void)('end', finish);
      }

      return instance;
    };

    WrappedSpeechRecognition.prototype = OrigCtor.prototype;
    w[ctorName] = WrappedSpeechRecognition;
  }

  // 3. Release any held session if the page unloads while recording
  const flushOnLeave = () => {
    if (activeSessions > 0 || activeTokens.size > 0) {
      activeSessions = 0;
      activeTokens.clear();
      requestDesktopMicResume('*', true);
    }
  };
  window.addEventListener('pagehide', flushOnLeave);
  window.addEventListener('beforeunload', flushOnLeave);
}
