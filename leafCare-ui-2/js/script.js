/* ============================================================================
   AI HOOK — Replace this function with your live backend API call.
   Input : image Blob (JPEG/PNG from camera or gallery)
   Output: { healthy: boolean, label: string, confidence: number (0-100), details: string }
   ============================================================================ */

async function analyzeLeaf(blob) {
  // Convert the image into Base64.
  const base64 = await new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => {
      const dataURL = reader.result;
      resolve(dataURL.split(",")[1]);
    };

    reader.onerror = () => {
      reject(new Error("Could not read the image."));
    };

    reader.readAsDataURL(blob);
  });

  // Send image to our Netlify backend.
  const response = await fetch(
    "/.netlify/functions/identify-plant",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        image: base64,
        mimeType: blob.type,
        fileName: "leaf.jpg"
      })
    }
  );

  const data = await response.json();

  if (!response.ok) {
    throw new Error(
      data.error || "Plant identification failed."
    );
  }

  return data;
}

// Send the same leaf image for disease identification.
async function analyzeDisease(blob) {
  const base64Image = await new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => {
      const base64 = String(reader.result).split(",")[1];
      resolve(base64);
    };

    reader.onerror = () => {
      reject(new Error("Could not read the leaf image."));
    };

    reader.readAsDataURL(blob);
  });

  const response = await fetch(
    "/.netlify/functions/identify-disease",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        image: base64Image,
        mimeType: blob.type || "image/jpeg",
        fileName: blob.name || "leaf.jpg"
      })
    }
  );

  const data = await response.json();

  if (!response.ok) {
    throw new Error(
      data.error || "Disease identification failed."
    );
  }

  return data;
}

// Display the disease identification result.
function showDiseaseResult(result) {
  const section = $("diseaseResult");
  const status = $("diseaseStatus");
  const detail = $("diseaseDetail");
  const confidence = $("diseaseConfidence");

  section.hidden = false;

  const matches = Array.isArray(result.results)
    ? result.results
    : [];

  // No supported disease match was returned.
  if (matches.length === 0) {
    status.textContent = "No disease match found";

    detail.textContent =
      "The AI could not identify a supported disease or pest in this image.";

    confidence.textContent = "";

    return;
  }

  // Show the strongest disease match first.
  const topMatch = matches[0];

  status.textContent = "Possible issue detected";

  const possibleMatches = matches
    .slice(0, 3)
    .map((item, index) => {
      const name =
        item.description || item.name || "Unknown condition";

      return `${index + 1}. ${name}`;
    });

  detail.textContent = possibleMatches.join("\n");

  if (typeof topMatch.score === "number") {
    confidence.textContent =
      "Top match score: " +
      (topMatch.score * 100).toFixed(1) +
      "%";
  } else {
    confidence.textContent = "";
  }
}


// Display an error without incorrectly declaring the plant healthy.
function showDiseaseUnavailable(errorMessage) {
  const section = $("diseaseResult");

  section.hidden = false;

  $("diseaseStatus").textContent = "Health check unavailable";

  $("diseaseDetail").textContent =
    errorMessage ||
    "The disease analysis could not be completed. Please try again.";

  $("diseaseConfidence").textContent = "";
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

  // Hide the previous disease result when starting a new scan.
  $("diseaseResult").hidden = true;

  setState('analyzing');
  cycleStatus();

  try {

    // STEP 1: Check whether the image looks like a plant.
    const validation = await validatePlantImage(blob);

    clearInterval(statusTimer);

    if (validation.status !== "ready") {

      clearInterval(statusTimer);
      reset();

      showValidationModal(
        validation.message || "Please upload a valid image.",
        "Invalid Image"
      );

      return;
    }

    // STEP 2: Identify the plant species.
    setState('analyzing');
    cycleStatus();

    const result = await analyzeLeaf(blob);

    clearInterval(statusTimer);
    showResult(result);

    // STEP 3: Check for possible plant diseases.
    setState('analyzing');
    cycleStatus();

    try {
      const diseaseResult = await analyzeDisease(blob);

      clearInterval(statusTimer);
      showDiseaseResult(diseaseResult);

    } catch (error) {
      clearInterval(statusTimer);

      console.error("Disease analysis error:", error);

      showDiseaseUnavailable(
        error.message || "Disease analysis could not be completed."
      );
    }

    // Keep the plant identification result visible.
    setState('result');

  } catch (err) {
    clearInterval(statusTimer);

    console.error("Plant identification error:", err);
    toast(err.message || "Plant identification failed. Please try again.");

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
  const firstResult = result.results?.[0];

  if (!firstResult || !firstResult.species) {
    throw new Error("No plant identification was returned.");
  }

  const species = firstResult.species;

  const scientificName =
    species.scientificNameWithoutAuthor ||
    species.scientificName ||
    "Unknown species";

  const commonNames = species.commonNames || [];

  const displayName =
    commonNames.length > 0
      ? commonNames[0]
      : scientificName;

  const confidence = Math.round(
    (firstResult.score || 0) * 100
  );

  $("result").dataset.ok = "true";

  $("verdict").textContent = displayName;

  $("tag").textContent = "Plant identified";

  $("detail").textContent =
    `Scientific name: ${scientificName}. ` +
    `Identification confidence: ${confidence}%.`;

  $("confNum").textContent = `${confidence}%`;

  $("confBar").style.width = `${confidence}%`;

  setState("result");
}

// This prevents an old disease result from remaining visible when someone starts another scan
function reset() {
  stopCamera();
  fileInput.value = '';
  $('confBar').style.width = '0';

  $("diseaseResult").hidden = true;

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
