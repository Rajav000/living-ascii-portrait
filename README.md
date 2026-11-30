# Living ASCII Portrait

Serve this folder from a local web server (for example, VS Code Live Server) and open `index.html`. Choose or drop a clear photo with exactly one face looking toward the camera and both eyes open. The picker accepts standard browser-supported image formats plus HEIC/HEIF iPhone photos.

HEIC/HEIF photos are converted to JPEG in the browser before face checking. On first use, the browser downloads Google's MediaPipe face-landmark and person-segmentation models and runtime. The HEIC converter is downloaded only when a HEIC/HEIF image is selected. Face checking, background removal, and portrait rendering run in your browser; the photo itself is not uploaded. An internet connection is needed for these first downloads.

The result follows the supplied reference animation: a falling character reveal, silver monochrome glow, breeze-driven hair movement, a slow traveling wave through the ASCII characters, cursor response, a natural blink mapped to the detected eyes, and a slow close-up zoom. The background is removed so the person appears against black. Use **New portrait** to start over.
