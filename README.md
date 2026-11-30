# Living ASCII Portrait

Serve this folder from a local web server (for example, VS Code Live Server) and open `index.html`. Choose or drop a clear photo with exactly one face looking toward the camera and both eyes open.

On first use, the browser downloads Google's MediaPipe face-landmark and person-segmentation models and runtime. Face checking, background removal, and portrait rendering run in your browser; the photo itself is not uploaded. An internet connection is needed for the first run.

The result follows the supplied reference animation: a falling character reveal, silver monochrome glow, breeze-driven hair movement, a slow traveling wave through the ASCII characters, cursor response, a natural blink mapped to the detected eyes, and a slow close-up zoom. The background is removed so the person appears against black. Use **New portrait** to start over.


