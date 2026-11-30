(() => {
  const picker = document.getElementById('photo');
  const welcome = document.getElementById('welcome');
  const error = document.getElementById('error');
  const canvas = document.getElementById('wallpaper');
  const change = document.getElementById('changePhoto');
  const colorModeControl = document.getElementById('colorMode');
  const colorSlider = document.getElementById('colorSlider');
  const W = 1024;
  const COLS = 220;
  const RAMP = ' .,:;-~=+*!?#%@08&$';
  let landmarkerPromise;
  let visionPromise;
  let segmenterPromise;
  let heicLibraryPromise;

  colorSlider.addEventListener('input', () => {
    const useColor = colorSlider.value === '1';
    colorSlider.setAttribute('aria-valuetext', useColor ? 'Color' : 'Monochrome');
    window.__WALLPAPER__?.setColorMode(useColor);
  });

  function isHeicFile(file) {
    return /\.(heic|heif)$/i.test(file.name) || /image\/(heic|heif|heic-sequence|heif-sequence)/i.test(file.type);
  }

  function loadHeicLibrary() {
    if (window.HeicTo) return Promise.resolve(window.HeicTo);
    if (!heicLibraryPromise) heicLibraryPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/heic-to@1.6.7/dist/iife/heic-to.js';
      script.onload = () => window.HeicTo ? resolve(window.HeicTo) : reject(new Error('HEIC converter did not start.'));
      script.onerror = () => reject(new Error('HEIC converter could not be downloaded.'));
      document.head.appendChild(script);
    });
    return heicLibraryPromise;
  }

  async function makeBrowserImage(file) {
    if (!isHeicFile(file)) return file;
    const heicTo = await loadHeicLibrary();
    const jpeg = await heicTo({ blob: file, type: 'image/jpeg', quality: 0.96 });
    const jpgName = file.name.replace(/\.(heic|heif)$/i, '') + '.jpg';
    return new File([jpeg], jpgName, { type: 'image/jpeg', lastModified: file.lastModified });
  }

  async function getVision() {
    if (!visionPromise) visionPromise = (async () => {
      const mp = await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/+esm');
      return { mp, vision: await mp.FilesetResolver.forVisionTasks('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/wasm') };
    })();
    return visionPromise;
  }

  async function getLandmarker() {
    if (!landmarkerPromise) landmarkerPromise = (async () => {
      const { mp, vision } = await getVision();
      const options = {
        baseOptions: { modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task', delegate: 'GPU' },
        runningMode: 'IMAGE', numFaces: 2, outputFaceBlendshapes: true
      };
      try { return await mp.FaceLandmarker.createFromOptions(vision, options); }
      catch (_) {
        options.baseOptions.delegate = 'CPU';
        return await mp.FaceLandmarker.createFromOptions(vision, options);
      }
    })();
    return landmarkerPromise;
  }

  async function getSegmenter() {
    if (!segmenterPromise) segmenterPromise = (async () => {
      const { mp, vision } = await getVision();
      const options = {
        baseOptions: { modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite', delegate: 'GPU' },
        runningMode: 'IMAGE', outputCategoryMask: true, outputConfidenceMasks: true
      };
      try { return await mp.ImageSegmenter.createFromOptions(vision, options); }
      catch (_) {
        options.baseOptions.delegate = 'CPU';
        return await mp.ImageSegmenter.createFromOptions(vision, options);
      }
    })();
    return segmenterPromise;
  }

  function getPersonMask(segmenter, image) {
    const result = segmenter.segment(image);
    const labels = (segmenter.getLabels?.() || []).map(label => label.toLowerCase());
    const personIndex = labels.findIndex(label => label.includes('person') || label.includes('foreground'));
    const confidenceMasks = result.confidenceMasks || [];
    const confidenceIndex = personIndex >= 0 ? personIndex : confidenceMasks.length > 1 ? 1 : 0;
    const confidenceMask = confidenceMasks[confidenceIndex];
    if (confidenceMask) {
      const data = confidenceMask.getAsFloat32Array();
      if (data?.length) return { width: confidenceMask.width, height: confidenceMask.height, data };
    }
    const categoryMask = result.categoryMask;
    if (categoryMask) {
      const raw = categoryMask.getAsUint8Array();
      if (raw?.length) {
        const data = new Float32Array(raw.length);
        for (let i = 0; i < raw.length; i++) data[i] = raw[i] > 0 ? 1 : 0;
        return { width: categoryMask.width, height: categoryMask.height, data };
      }
    }
    throw new Error('The person mask was not available. Try another photo.');
  }

  function point(landmarks, index) { return landmarks[index]; }
  function centerOf(landmarks, indices) {
    return indices.reduce((p, i) => ({ x: p.x + landmarks[i].x / indices.length, y: p.y + landmarks[i].y / indices.length }), { x: 0, y: 0 });
  }
  function eyeGeometry(landmarks, corners, upper, lower) {
    const a = point(landmarks, corners[0]), b = point(landmarks, corners[1]);
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const dx = b.x - a.x, dy = b.y - a.y;
    const width = Math.hypot(dx, dy) || 0.001;
    const top = point(landmarks, upper), bottom = point(landmarks, lower);
    const ry = Math.max(Math.hypot(bottom.x - top.x, bottom.y - top.y) * .72, width * .12);
    // Use a horizontal eye axis so the renderer's eyelid sweep stays level.
    return { cx: mid.x, cy: mid.y, rx: width * .57, ry, ux: dx / width, uy: dy / width };
  }
  function relativeInEye(p, eye) {
    const dx = p.x - eye.cx, dy = p.y - eye.cy;
    const u = (dx * eye.ux + dy * eye.uy) / eye.rx;
    const v = (-dx * eye.uy + dy * eye.ux) / eye.ry;
    return { u, v };
  }
  function validateFace(result) {
    const faces = result.faceLandmarks || [];
    if (faces.length !== 1) throw new Error(faces.length ? 'Please choose a photo with one face.' : 'No face was found. Choose a clear, front-facing portrait.');
    const lm = faces[0];
    if (lm.length < 478) throw new Error('The face could not be checked. Try a clearer front-facing photo.');
    const xs = lm.map(p => p.x), ys = lm.map(p => p.y);
    const fw = Math.max(...xs) - Math.min(...xs), fh = Math.max(...ys) - Math.min(...ys);
    if (fw < .12 || fh < .14) throw new Error('Move closer: the face needs to be clearly visible.');

    const leftEye = eyeGeometry(lm, [33, 133], 159, 145);
    const rightEye = eyeGeometry(lm, [362, 263], 386, 374);
    const eyeWidthRatio = Math.min(leftEye.rx, rightEye.rx) / Math.max(leftEye.rx, rightEye.rx);
    if (eyeWidthRatio < .38) throw new Error('Turn toward the camera so both eyes are clearly visible.');

    const irisLeft = point(lm, 468), irisRight = point(lm, 473);
    const gazeLeft = relativeInEye(irisLeft, leftEye), gazeRight = relativeInEye(irisRight, rightEye);
    if ([gazeLeft.u, gazeLeft.v, gazeRight.u, gazeRight.v].some(v => !Number.isFinite(v)) ||
        Math.abs(gazeLeft.u) > .48 || Math.abs(gazeRight.u) > .48 || Math.abs(gazeLeft.v) > .62 || Math.abs(gazeRight.v) > .62) {
      throw new Error('Choose a photo where the person is looking at the camera.');
    }
    const blinkScores = result.faceBlendshapes?.[0]?.categories || [];
    const score = name => blinkScores.find(item => item.categoryName === name)?.score || 0;
    if (score('eyeBlinkLeft') > .45 || score('eyeBlinkRight') > .45) throw new Error('Choose a photo with both eyes open.');

    return { landmarks: lm, eyes: { left: leftEye, right: rightEye } };
  }

  function buildPortrait(image, face, personMask) {
    const aspect = image.width / image.height;
    const H = Math.max(360, Math.min(1500, Math.round(W / aspect)));
    const rows = Math.max(72, Math.round(COLS * (H / W) * .60));
    const source = document.createElement('canvas');
    source.width = W; source.height = H;
    const sctx = source.getContext('2d', { willReadFrequently: true });
    sctx.fillStyle = '#000'; sctx.fillRect(0, 0, W, H);
    sctx.drawImage(image, 0, 0, W, H);
    const matte = document.createElement('canvas');
    matte.width = personMask.width; matte.height = personMask.height;
    const mctx = matte.getContext('2d');
    const mattePixels = mctx.createImageData(matte.width, matte.height);
    for (let i = 0; i < personMask.data.length; i++) {
      const alpha = Math.max(0, Math.min(255, Math.round(personMask.data[i] * 255)));
      const p = i * 4;
      mattePixels.data[p] = mattePixels.data[p + 1] = mattePixels.data[p + 2] = 255;
      mattePixels.data[p + 3] = alpha;
    }
    mctx.putImageData(mattePixels, 0, 0);
    sctx.globalCompositeOperation = 'destination-in';
    sctx.drawImage(matte, 0, 0, W, H);
    sctx.globalCompositeOperation = 'source-over';
    const pixels = sctx.getImageData(0, 0, W, H).data;
    const cells = [];
    const cw = W / COLS, ch = H / rows;
    const eyeData = {};
    for (const side of ['left', 'right']) {
      const e = face.eyes[side];
      eyeData[side] = { cx: e.cx, cy: e.cy, rx: e.rx, ry: e.ry };
    }
    const lm = face.landmarks;
    const lowerFace = point(lm, 152), forehead = point(lm, 10), nose = point(lm, 1);
    const faceCenter = { x: nose.x, y: (eyeData.left.cy + eyeData.right.cy + nose.y + lowerFace.y) / 4 };
    const faceWidth = Math.max(.18, Math.hypot(point(lm, 234).x - point(lm, 454).x, point(lm, 234).y - point(lm, 454).y));
    const faceHeight = Math.max(.22, lowerFace.y - forehead.y);
    const eyeLine = (eyeData.left.cy + eyeData.right.cy) * .5;

    for (let row = 0; row < rows; row++) for (let col = 0; col < COLS; col++) {
      const x0 = Math.floor(col * cw), x1 = Math.max(x0 + 1, Math.floor((col + 1) * cw));
      const y0 = Math.floor(row * ch), y1 = Math.max(y0 + 1, Math.floor((row + 1) * ch));
      let sum = 0, sumR = 0, sumG = 0, sumB = 0, alphaSum = 0, samples = 0;
      for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) {
        const p = (y * W + x) * 4;
        const alpha = pixels[p + 3] / 255;
        sum += (pixels[p] * .2126 + pixels[p + 1] * .7152 + pixels[p + 2] * .0722) * alpha;
        sumR += pixels[p] * alpha;
        sumG += pixels[p + 1] * alpha;
        sumB += pixels[p + 2] * alpha;
        alphaSum += alpha;
        samples++;
      }
      const nx = (col + .5) / COLS, ny = (row + .5) / rows;
      const leftUV = relativeInEye({ x: nx, y: ny }, face.eyes.left);
      const rightUV = relativeInEye({ x: nx, y: ny }, face.eyes.right);
      const insideEye = uv => Math.abs(uv.u) < 1 && Math.abs(uv.v) < Math.pow(Math.max(0, 1 - uv.u * uv.u), .70);
      const eyeSide = insideEye(leftUV) ? 'left' : insideEye(rightUV) ? 'right' : null;
      const coverage = alphaSum / Math.max(1, samples);
      if (coverage < .20) continue;
      const lum = Math.round((sum / Math.max(alphaSum, .001)) * (.68 + .32 * Math.min(1, coverage)));
      if (lum < 22 && !eyeSide) continue;
      const red = sumR / Math.max(alphaSum, .001), green = sumG / Math.max(alphaSum, .001), blue = sumB / Math.max(alphaSum, .001);
      const colorR = Math.round(red), colorG = Math.round(green), colorB = Math.round(blue);
      const idx = Math.max(1, Math.min(RAMP.length - 1, Math.round(Math.pow(lum / 255, .92) * (RAMP.length - 1))));
      const insideFace = ((nx - faceCenter.x) / (faceWidth * .68)) ** 2 + ((ny - faceCenter.y) / (faceHeight * .76)) ** 2 < 1;
      const relativeHeadX = (nx - faceCenter.x) / faceWidth;
      const relativeHeadY = (ny - forehead.y) / faceHeight;
      const nearHead = Math.abs(relativeHeadX) < 1.2 && relativeHeadY > -.55 && relativeHeadY < 1.7;
      const hair = lum < 105 && !insideFace && nearHead;
      const region = eyeSide === 'left' ? 3 : eyeSide === 'right' ? 4 : hair ? 1 : 2;
      const uv = eyeSide === 'left' ? leftUV : eyeSide === 'right' ? rightUV : null;
      const hw = region === 1 ? Math.round(64 + Math.random() * 36) : 0;
      const strand = region === 1 ? 1 + Math.floor(Math.random() * 4) : 0;
      const zone = region !== 1 ? 0 : ny < eyeLine ? 0 : relativeHeadY > 1.05 ? (relativeHeadX < 0 ? 3 : 4) : (relativeHeadX < 0 ? 1 : 2);
      const eyeCoord = uv ? Math.max(-100, Math.min(100, Math.round(uv.u * 100))) : (region === 1 && (col === 0 || col === COLS - 1 || row === 0 || row === rows - 1) ? 1 : 0);
      const eyeV = uv ? Math.max(-100, Math.min(100, Math.round(uv.v * 100))) : 0;
      cells.push([col, row, idx, lum, region, hw, strand, zone, eyeCoord, eyeV, colorR, colorG, colorB]);
    }
    return {
      cols: COLS, rows, srcW: W, srcH: H, ramp: RAMP,
      faceCenter: [faceCenter.x, faceCenter.y], eyes: eyeData, cells
    };
  }

  async function useFile(file) {
    if (!file) return;
    const heic = isHeicFile(file);
    if (!file.type.startsWith('image/') && !heic) { error.textContent = 'Choose an image file to begin.'; return; }
    error.textContent = heic ? 'Preparing iPhone photo…' : 'Finding the face and separating the background…';
    let browserImage;
    try { browserImage = await makeBrowserImage(file); }
    catch (_) { error.textContent = 'This HEIC/HEIF photo could not be converted. Try another photo or export it as JPG.'; return; }
    const url = URL.createObjectURL(browserImage);
    const image = new Image();
    image.onload = async () => {
      try {
        error.textContent = 'Finding the face and separating the background…';
        const detector = await getLandmarker();
        const face = validateFace(detector.detect(image));
        const segmenter = await getSegmenter();
        const personMask = getPersonMask(segmenter, image);
        window.PORTRAIT_DATA = buildPortrait(image, face, personMask);
        error.textContent = '';
        canvas.style.opacity = '1';
        welcome.classList.add('is-hidden');
        change.classList.add('visible');
        colorModeControl.classList.add('visible');
        const script = document.createElement('script');
        script.src = 'wallpaper.js';
        script.dataset.wallpaperScript = 'true';
        script.onload = () => {
          window.__WALLPAPER__?.setColorMode(colorSlider.value === '1');
          URL.revokeObjectURL(url);
        };
        script.onerror = () => { error.textContent = 'The portrait animation could not be loaded. Refresh and try again.'; URL.revokeObjectURL(url); };
        document.body.appendChild(script);
      } catch (e) {
        const friendly = [
          'Please choose a photo with one face.',
          'No face was found. Choose a clear, front-facing portrait.',
          'The face could not be checked. Try a clearer front-facing photo.',
          'Move closer: the face needs to be clearly visible.',
          'Turn toward the camera so both eyes are clearly visible.',
          'Choose a photo where the person is looking at the camera.',
          'Choose a photo with both eyes open.',
          'The person mask was not available. Try another photo.'
        ];
        error.textContent = friendly.includes(e.message) ? e.message : 'Face checking or background removal could not load. Connect to the internet and try again.';
        URL.revokeObjectURL(url);
      }
    };
    image.onerror = () => { error.textContent = 'This image could not be opened. Try another one.'; URL.revokeObjectURL(url); };
    image.src = url;
  }

  picker.addEventListener('change', () => useFile(picker.files[0]));
  change.addEventListener('click', () => window.location.reload());
  ['dragenter', 'dragover'].forEach(type => welcome.addEventListener(type, e => { e.preventDefault(); welcome.classList.add('is-dragging'); }));
  ['dragleave', 'drop'].forEach(type => welcome.addEventListener(type, e => { e.preventDefault(); welcome.classList.remove('is-dragging'); }));
  welcome.addEventListener('drop', e => useFile(e.dataTransfer.files[0]));
})();




