export const SYSTEM_AUDIO = {
  deviceId: "hydractrl:windows-loopback",
  label: "Windows System Audio (Loopback)",
};

export function createLoopbackCapture(activate, mediaDevices, target = globalThis) {
  if (!activate || !mediaDevices?.getDisplayMedia) return null;
  let pending = Promise.resolve();

  function request() {
    let capture;
    const onActivation = () => {
      capture = mediaDevices.getDisplayMedia({
        video: true,
        audio: { suppressLocalAudioPlayback: false },
        selfBrowserSurface: "include",
      });
      // The activation promise may settle after getDisplayMedia rejects.
      capture.catch(() => {});
    };
    target.addEventListener("hydractrl:loopback", onActivation, { once: true });
    return Promise.resolve()
      .then(activate)
      .then(() => {
        if (!capture) throw new Error("Windows system audio could not be activated.");
        return capture;
      })
      .finally(() => target.removeEventListener("hydractrl:loopback", onActivation))
      .then((stream) => {
        for (const track of stream.getVideoTracks()) {
          track.stop();
          stream.removeTrack(track);
        }
        if (stream.getAudioTracks().some((track) => track.readyState === "live")) return stream;
        for (const track of stream.getTracks()) track.stop();
        throw new Error("Windows system audio did not provide an audio track.");
      });
  }

  return () => {
    const result = pending.then(request);
    pending = result.catch(() => {});
    return result;
  };
}
