"use strict";
// Camera for time clock photos. The picture goes to a manager to look at; nothing here recognizes faces.
window.TimeCamera = (() => {
  let stream = null;
  const stop = () => { stream?.getTracks().forEach(t => t.stop()); stream = null; };
  async function start(video) {
    stop();
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("This device doesn\u2019t have a camera the browser can use.");
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } } }); }
    catch (e) { throw new Error(e?.name === "NotAllowedError" ? "The camera is blocked. Allow it in the browser\u2019s address bar, then try again." : "The camera isn\u2019t available. Check that it is connected and no other app is using it."); }
    if (!video.isConnected) return stop();
    video.srcObject = stream; await video.play().catch(() => {});
  }
  // A small JPEG, about 20 to 40 KB. Empty when the camera has no picture yet.
  function snap(video) {
    if (!stream || !video?.videoWidth) return "";
    const w = 360, h = Math.round(w * video.videoHeight / video.videoWidth), c = document.createElement("canvas"); c.width = w; c.height = h;
    c.getContext("2d").drawImage(video, 0, 0, w, h); return c.toDataURL("image/jpeg", .72);
  }
  window.addEventListener("pagehide", stop);
  return { start, snap, stop };
})();
