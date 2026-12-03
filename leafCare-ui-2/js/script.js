/* ============================================================================
   AI HOOK — Replace this function with your live backend API call.
   Input : image Blob (JPEG/PNG from camera or gallery)
   Output: { healthy: boolean, label: string, confidence: number (0-100), details: string }
   ============================================================================ */
async function analyzeLeaf(blob) {
  // UI preview only. Replace this block with the real Pl@ntNet backend call.
  await new Promise(resolve => setTimeout(resolve, 900));

  return {
    healthy: true,
    label: 'Preview mode — AI not connected',
    confidence: 0,
    details: 'This is a design preview, not a real identification or disease diagnosis. Connect the Pl@ntNet API before using this scanner with actual leaves.'
  };
}

/* ============================================================================
   DOM ELEMENTS & APPLICATION STATE
   ============================================================================ */
const $ = id => document.getElementById(id);

const video = $('video');
const preview = $('preview');
const canvas = $('canvas');
const fileInput = $('fileInput');

let stream = null;
let statusTimer = null;
let currentURL = null;
let toastTimer = null;

/**
 * Updates the UI view state via the body's data-state attribute.
 * Valid states: 'idle' | 'camera' | 'analyzing' | 'result'
 */
function setState(state) {
  document.body.dataset.state = state;
}

/* ============================================================================
   THEME MANAGEMENT (LIGHT / DARK MODE)
   ============================================================================ */
(function initTheme() {
  let savedTheme = null;
  try {
    savedTheme = localStorage.getItem('leaf-theme');
  } catch (e) {
    // Ignore storage access errors in restricted contexts
  }

  if (!savedTheme) {
    savedTheme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  document.documentElement.dataset.theme = savedTheme;
})();

$('themeBtn').onclick = () => {
  const nextTheme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = nextTheme;

  try {
    localStorage.setItem('leaf-theme', nextTheme);
  } catch (e) {
    // Ignore storage access errors
  }
};

/* ============================================================================
   CAMERA CONTROLS
   ============================================================================ */
async function openCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    return toast('Camera needs HTTPS or localhost. Try uploading a photo instead.');
  }

  try {
    stopCamera();
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } },
      audio: false
    });
    video.srcObject = stream;
    await video.play();
    setState('camera');
  } catch (err) {
    console.error('Camera error:', err);

    let message = 'Could not open the camera. Use HTTPS or localhost and check browser permissions.';
    if (err?.name === 'NotAllowedError') {
      message = 'Camera permission was denied. Allow camera access in your browser settings, or choose a photo from your gallery.';
    } else if (err?.name === 'NotFoundError') {
      message = 'No camera was found on this device. Choose a photo from your gallery.';
    }

    toast(message);
    setState('idle');
  }
}

function stopCamera() {
  stream?.getTracks().forEach(track => track.stop());
  stream = null;
  video.srcObject = null;
}

function capturePhoto() {
  if (!video.videoWidth) {
    toast('Camera is still starting. Try again in a moment.');
    return;
  }

  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  canvas.getContext('2d').drawImage(video, 0, 0);

  stopCamera();
  canvas.toBlob(blob => handleImage(blob), 'image/jpeg', 0.92);
}

/* ============================================================================
   IMAGE ANALYSIS FLOW
   ============================================================================ */

async function handleImage(blob) {
  if (!blob) return;

  // Revoke previous object URL.
  if (currentURL) URL.revokeObjectURL(currentURL);

  currentURL = URL.createObjectURL(blob);
  preview.src = currentURL;

  setState('analyzing');
  cycleStatus();

  try {

    // STEP 1: Check whether the image looks like a plant.
    const validation = await validatePlantImage(blob);

    clearInterval(statusTimer);

    // STEP 2: Reject non-plant images.

    if (validation.status === "not_plant") {
      clearInterval(statusTimer);
      reset();

      showValidationModal(
        "This doesn't appear to be a plant or leaf image. Please upload a picture of a plant.",
        "Invalid Image"
      );

      return;
    }

    // STEP 3: Handle uncertain images
    if (validation.status === "uncertain") {
      clearInterval(statusTimer);
      reset();

      showValidationModal(
        "We couldn't identify the image clearly. Please try uploading a sharper photo of a leaf.",
        "Image Not Clear"
      );

      return;
    }


    // STEP 4: Continue to plant analysis.
    setState('analyzing');
    cycleStatus();

    const [result] = await Promise.all([
      analyzeLeaf(blob),
      new Promise(resolve => setTimeout(resolve, 3000))
    ]);

    clearInterval(statusTimer);
    showResult(result);

  } catch (err) {
    clearInterval(statusTimer);

    console.error("Image validation error:", err);

    toast(
      "Image checking failed. Check your internet connection and try again."
    );

    reset();
  }
}


function cycleStatus() {
  const messages = [
    'Analyzing leaf',
    'Reading texture and colour',
    'Looking for spots and damage',
    'Almost there'
  ];

  let index = 0;
  $('statusText').textContent = messages[0];

  statusTimer = setInterval(() => {
    index = (index + 1) % messages.length;
    $('statusText').textContent = messages[index];
  }, 900);
}

/* ============================================================================
   RESULTS & RESET
   ============================================================================ */
function showResult(result) {
  const isHealthy = !!result.healthy;

  $('result').dataset.ok = isHealthy;
  $('verdict').textContent = result.label || (isHealthy ? 'Healthy leaf' : 'Issue detected');
  $('tag').textContent = isHealthy ? 'Healthy' : 'Needs attention';
  $('detail').textContent = result.details || '';

  setState('result');

  // Animate confidence bar & numerical counter
  const targetConfidence = Math.max(0, Math.min(100, Number(result.confidence) || 0));
  $('confBar').style.width = '0';

  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      $('confBar').style.width = targetConfidence + '%';
    });
  });

  const startTime = performance.now();
  const duration = 1200;

  (function tick(now) {
    const progress = Math.min(1, (now - startTime) / duration);
    const easedValue = targetConfidence * (1 - Math.pow(1 - progress, 3));
    $('confNum').textContent = easedValue.toFixed(1) + '%';

    if (progress < 1) {
      requestAnimationFrame(tick);
    }
  })(startTime);
}

function reset() {
  stopCamera();
  fileInput.value = '';
  $('confBar').style.width = '0';
  setState('idle');
}

/* ============================================================================
   NOTIFICATIONS (TOAST)
   ============================================================================ */
function toast(message) {
  const toastEl = $('toast');
  toastEl.textContent = message;
  toastEl.classList.add('show');

  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.remove('show');
  }, 3500);
}

/* ============================================================================
   EVENT LISTENERS
   ============================================================================ */
$('scanBtn').onclick = openCamera;

$('uploadBtn').onclick = () => {
  fileInput.value = '';
  fileInput.click();
};

fileInput.onchange = event => {
  const file = event.target.files?.[0];
  if (file) handleImage(file);
};

$('captureBtn').onclick = capturePhoto;
$('cancelBtn').onclick = reset;
$('againBtn').onclick = reset;


// ===== IMAGE VALIDATION MODAL =====

const validationModal = document.getElementById("validationModal");
const validationMessage = document.getElementById("validationMessage");
const validationTitle = document.getElementById("validationTitle");

const closeValidationModal = document.getElementById("closeValidationModal");
const retryImageBtn = document.getElementById("retryImageBtn");

function showValidationModal(message, title = "Invalid Image") {
  validationTitle.textContent = title;
  validationMessage.textContent = message;
  validationModal.hidden = false;
}

function hideValidationModal() {
  validationModal.hidden = true;
}

// Close using X
closeValidationModal.addEventListener("click", hideValidationModal);

// Close by clicking outside the popup
validationModal.addEventListener("click", (event) => {
  if (event.target === validationModal) {
    hideValidationModal();
  }
});

// Close using Escape key
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !validationModal.hidden) {
    hideValidationModal();
  }
});

// Choose another image
retryImageBtn.addEventListener("click", () => {
  hideValidationModal();
  fileInput.click();
});
