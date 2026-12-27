// The camera inside the app: live view, card outline, shutter. Resolves to a photo, or null if cancelled.
// Throws when the camera cannot be used here.
const $ = id => document.getElementById(id);
const wait = ms => new Promise((_, no) => setTimeout(() => no(new Error('slow')), ms));

export async function takePhoto() {
  if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('No camera support', 'NotFoundError');
  const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } } });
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
    if ('ImageCapture' in window) {
      try { const b = await Promise.race([new ImageCapture(track).takePhoto(), wait(4000)]); if (b?.size > 20000) return b; } catch { /* use the live frame */ }
    }
    const c = document.createElement('canvas'); c.width = video.videoWidth; c.height = video.videoHeight;
    c.getContext('2d').drawImage(video, 0, 0);
    return await new Promise(r => c.toBlob(r, 'image/jpeg', 0.95));
  } finally {
    removeEventListener('resize', fit); video.onresize = null;
    document.removeEventListener('visibilitychange', hide);
    track.onended = null; stream.getTracks().forEach(t => t.stop()); video.srcObject = null; box.hidden = true;
  }
}
