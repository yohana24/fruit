// camera.js
// Thin wrapper around getUserMedia. Knows nothing about hand tracking or
// the game — its only job is to hand back a playing <video> element.

export class Camera {
  /** @param {HTMLVideoElement} videoEl */
  constructor(videoEl) {
    this.video = videoEl;
    this.stream = null;
  }

  /** Requests webcam access and starts the <video> element playing. */
  async start() {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('This browser does not support camera access (getUserMedia).');
    }

    this.stream = await navigator.mediaDevices.getUserMedia({
      video: {
        width: { ideal: 1280 },
        height: { ideal: 720 },
        facingMode: 'user',
        frameRate: { ideal: 60, max: 60 },
      },
      audio: false,
    });

    this.video.srcObject = this.stream;

    await new Promise((resolve, reject) => {
      this.video.onloadedmetadata = () => {
        this.video.play().then(resolve).catch(reject);
      };
      this.video.onerror = () => reject(new Error('Webcam video element failed to load.'));
    });

    return this.video;
  }

  /** Shows/hides the small mirrored camera preview in the corner. */
  setPreviewVisible(visible) {
    this.video.classList.toggle('preview', visible);
  }

  get width() { return this.video.videoWidth; }
  get height() { return this.video.videoHeight; }

  stop() {
    this.stream?.getTracks().forEach((track) => track.stop());
  }
}
