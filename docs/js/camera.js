// The camera inside the app: live view, card outline, shutter. Resolves to a photo (file or canvas), or null if cancelled.
// Throws when the camera cannot be used here.
const $ = id => document.getElementById(id);
const wait = ms => new Promise((_, no) => setTimeout(() => no(new Error('slow')), ms));

export async function takePhoto() {
  if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('No camera support', 'NotFoundError');
  const big = /Android/.test(navigator.userAgent); // a 4K live picture can push an iPhone over its memory limit
  const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: big ? 3840 : 1920 }, height: { ideal: big ? 2160 : 1440 } } });
  const box = $('cam'), video = $('live'), track = stream.getVideoTracks()[0];
  let hide;
  const fit = () => { // size the outline to the picture actually shown
    const w = video.clientWidth, h = video.clientHeight, k = Math.min(w / video.videoWidth, h / video.videoHeight), g = $('guide').style;
    const high = Math.min(video.videoHeight * k * 0.95, video.videoWidth * k * 0.95 * 2.7);
    g.height = high + 'px'; g.width = high / 2.7 + 'px';
  };
  try {
    video.srcObject = stream; box.hidden = false; $('shutter').disabled = true;
    await video.play(); fit(); video.onresize = fit; addEventListener('resize', fit); $('shutter').disabled = false; $('shutter').focus();
    const go = await new Promise(done => {
      $('shutter').onclick = () => done(true); $('camClose').onclick = () => done(false);
      box.onkeydown = e => { if (e.key === 'Escape') done(false); };
      track.onended = () => done(false);
      hide = () => { if (document.hidden) done(false); }; document.addEventListener('visibilitychange', hide);
    });
    if (!go) return null;
    $('shutter').disabled = true;
    // A full-quality still where the phone offers one, otherwise the sharp live frame.
    if (big && 'ImageCapture' in window) {
      try { const b = await Promise.race([new ImageCapture(track).takePhoto(), wait(4000)]); if (b?.size > 20000) return b; } catch { /* use the live frame */ }
    }
    const k = Math.min(1, 2212 / Math.max(video.videoWidth, video.videoHeight)), c = document.createElement('canvas');
    c.width = Math.round(video.videoWidth * k); c.height = Math.round(video.videoHeight * k);
    if (!c.width) throw new Error('The camera gave an empty picture');
    c.getContext('2d', { willReadFrequently: true }).drawImage(video, 0, 0, c.width, c.height);
    return c; // handed over as it is: no extra copies
  } finally {
    removeEventListener('resize', fit); video.onresize = null;
    document.removeEventListener('visibilitychange', hide);
    track.onended = null; stream.getTracks().forEach(t => t.stop()); video.srcObject = null; box.hidden = true;
  }
}
