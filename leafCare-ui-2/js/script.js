/* ============================================================================
   AI HOOK — Plant species, health, and disease analysis functions.
   ============================================================================ */
let lastIdentifiedSpecies = "";

// ============================================================
// HEALTHY vs DISEASED LEAF MODEL — runs inside the browser
// ============================================================

let plantHealthModel = null;
let plantHealthModelPromise = null;

// Load the model once and reuse it for future scans.
async function loadPlantHealthModel() {
  if (!window.tf) {
    throw new Error("TensorFlow.js has not loaded.");
  }

  if (plantHealthModel) {
    return plantHealthModel;
  }

  if (!plantHealthModelPromise) {
    plantHealthModelPromise = tf.loadGraphModel(
      "models/plant-health/model.json"
    ).catch(error => {
      plantHealthModelPromise = null;
      throw error;
    });
  }

  plantHealthModel = await plantHealthModelPromise;
  return plantHealthModel;
}

// Predict whether the leaf looks healthy.
async function analyzeLeafHealth(blob) {
  const model = await loadPlantHealthModel();

  // Decode the uploaded or captured image.
  const image = new Image();
  const imageURL = URL.createObjectURL(blob);

  try {
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(
        new Error("Could not prepare the leaf image for health analysis.")
      );
      image.src = imageURL;
    });

    // Resize to the model's required 96 x 96 pixels.
    const canvas = document.createElement("canvas");
    canvas.width = 96;
    canvas.height = 96;

    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0, 96, 96);

    // Convert RGB pixel values from 0-255 to -1-1.
    const input = tf.browser
      .fromPixels(canvas)
      .toFloat()
      .div(127.5)
      .sub(1)
      .expandDims(0);

    let output;

    try {
      output = model.predict(input);

      const values = await output.data();
      const healthyScore = Number(values[0]);

      if (!Number.isFinite(healthyScore)) {
        throw new Error("The health model returned an invalid result.");
      }

      return {
        healthyScore: Math.max(0, Math.min(1, healthyScore))
      };
    } finally {
      input.dispose();

      if (output) {
        output.dispose();
      }
    }
  } finally {
    URL.revokeObjectURL(imageURL);
  }
}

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
        fileName: blob.name || "leaf.jpg",
        species: lastIdentifiedSpecies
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

// Display the disease identification result with general status and severity.
function showDiseaseResult(result) {
  const section = $("diseaseResult");
  const status = $("diseaseStatus");
  const detail = $("diseaseDetail");
  const confidence = $("diseaseConfidence");

  const matches = Array.isArray(result?.results)
    ? result.results
    : [];

  section.hidden = false;
  section.dataset.severity = "none";
  detail.replaceChildren();
  confidence.replaceChildren();

  const topScore = matches.length > 0 ? Number(matches[0].score) : NaN;
  const validScore = matches.length > 0 && Number.isFinite(topScore);
  const percentage = validScore
    ? Math.max(0, Math.min(100, topScore * 100))
    : null;
  const topMatchLabel =
    matches.length > 0
      ? String(matches[0].description || matches[0].name || "")
      : "";

  const healthCheck =
    result?.assessment
      ? result.assessment
      : typeof evaluateLeafHealth === "function"
        ? evaluateLeafHealth(preview, percentage, topMatchLabel, lastIdentifiedSpecies)
        : {
          isHealthy: matches.length === 0 || (validScore && percentage < 30),
          severity: matches.length === 0 ? "none" : "mild",
          severityPercent: matches.length === 0 ? 0 : 20,
          issueSummary: "Possible leaf issue",
          pixelStats: null
        };

  if (matches.length === 0 || healthCheck.isHealthy) {
    status.textContent = "Healthy leaf";
    status.className = "disease-status healthy";
    section.dataset.severity = "healthy";

    const message = document.createElement("div");
    message.className = "healthy-result-content";

    const heading = document.createElement("strong");
    heading.textContent = "This leaf looks healthy!";

    const description = document.createElement("p");
    description.textContent =
      "Overall leaf appearance looks healthy with no major issues detected.";

    message.append(heading, description);
    detail.appendChild(message);
    confidence.textContent = "";
    return;
  }

  const severity = healthCheck.severity || "mild";
  const severityPercent =
    typeof healthCheck.severityPercent === "number"
      ? healthCheck.severityPercent
      : severity === "severe"
        ? 75
        : severity === "moderate"
          ? 45
          : 20;

  section.dataset.severity = severity;
  let introText = "Possible early or mild issue detected:";

  if (severity === "severe") {
    status.textContent = "High issue / stress detected";
    status.className = "disease-status possible";
    introText = "Strong stress or damage signs were detected. Possible matches:";
  } else if (severity === "moderate") {
    status.textContent = "Moderate issue detected";
    status.className = "disease-status possible";
    introText = "Noticeable issue signs were detected. Possible matches:";
  } else {
    status.textContent = "Mild / possible issue";
    status.className = "disease-status weak";
  }

  const severityNote = document.createElement("p");
  severityNote.className = "disease-severity-line";
  severityNote.textContent = `${healthCheck.issueSummary || "Possible issue"} — Estimated severity: ${severityPercent}%`;
  detail.appendChild(severityNote);

  const intro = document.createElement("p");
  intro.className = "disease-intro";
  intro.textContent = introText;
  detail.appendChild(intro);

  const list = document.createElement("div");
  list.className = "disease-cards";

  matches.slice(0, 3).forEach((match, index) => {
    const rawName = String(
      match.description || match.name || "Possible condition"
    ).trim();

    const parts = rawName.split(/\s+-\s+/);

    const scientificName =
      parts.length > 1 ? parts[0].trim() : "";

    const commonName =
      parts.length > 1
        ? parts.slice(1).join(" - ").trim()
        : rawName;

    const card = document.createElement("article");
    card.className = `disease-card disease-card-${index + 1}`;

    const number = document.createElement("span");
    number.className = "disease-number";
    number.textContent = String(index + 1);

    const content = document.createElement("div");
    content.className = "disease-card-content";

    const name = document.createElement("strong");
    name.className = "disease-common";
    name.textContent = commonName;

    content.appendChild(name);

    if (scientificName) {
      const scientific = document.createElement("span");
      scientific.className = "disease-scientific";
      scientific.textContent = scientificName;
      content.appendChild(scientific);
    }

    card.append(number, content);
    list.appendChild(card);
  });

  detail.appendChild(list);

  if (validScore) {
    const scoreRow = document.createElement("div");
    scoreRow.className = "disease-score-row";

    const scoreLabel = document.createElement("span");
    scoreLabel.textContent = "Match confidence";

    const scoreValue = document.createElement("strong");
    scoreValue.className =
      severity === "mild" ? "score-weak" : "score-value";
    scoreValue.textContent = `${percentage.toFixed(1)}%`;

    scoreRow.append(scoreLabel, scoreValue);
    confidence.appendChild(scoreRow);

    const track = document.createElement("div");
    track.className = "disease-score-track";

    const fill = document.createElement("div");
    fill.className = "disease-score-fill";
    fill.style.width = `${percentage}%`;

    track.appendChild(fill);
    confidence.appendChild(track);

    const explanation = document.createElement("small");
    explanation.className = "disease-score-note";
    explanation.textContent =
      "Preliminary automated assessment based on image analysis.";

    confidence.appendChild(explanation);
  }
}

// Display an error without incorrectly declaring the plant healthy.
function showDiseaseUnavailable(errorMessage) {
  const section = $("diseaseResult");

  section.hidden = false;
  section.dataset.severity = "none";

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

// Shrinks big phone photos so they fit Netlify's 6MB request limit.
async function resizeImageForUpload(blob, maxSide = 1280, quality = 0.85) {
  try {
    const tempURL = URL.createObjectURL(blob);
    const img = new Image();

    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = reject;
      img.src = tempURL;
    });

    URL.revokeObjectURL(tempURL);

    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * scale);
    const h = Math.round(img.naturalHeight * scale);

    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    c.getContext("2d").drawImage(img, 0, 0, w, h);

    const resized = await new Promise(resolve => c.toBlob(resolve, "image/jpeg", quality));
    return resized || blob;
  } catch (e) {
    console.warn("Resize skipped:", e);
    return blob;
  }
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

    // Shrink the photo before uploading it.
    blob = await resizeImageForUpload(blob);

    // STEP 2: Identify the plant species.
    setState('analyzing');
    cycleStatus();

    const result = await analyzeLeaf(blob);

    clearInterval(statusTimer);
    showResult(result);

    // STEP 3: Optional browser model check (non-blocking if unavailable).
    setState('analyzing');
    cycleStatus();

    try {
      const healthResult = await analyzeLeafHealth(blob);
      console.log("Healthy-leaf model result:", healthResult);
    } catch (error) {
      console.warn("Healthy-leaf model skipped:", error.message || error);
    }

    // STEP 4: Identify possible plant diseases and run local health check.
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

    reset();

    if (
      err.message === "PlantNet could not identify this plant." ||
      err.message === "No plant identification was returned."
    ) {
      showValidationModal(
        "This doesn't appear to be a plant or leaf. Please upload a clear picture of a plant leaf.",
        "Invalid Image"
      );
    } else {
      toast(err.message || "Plant identification failed. Please try again.");
    }
  }
}

function cycleStatus() {
  const messages = [
    'Analyzing leaf',
    'Reading texture and colour',
    'Checking leaf condition',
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

  lastIdentifiedSpecies = `${displayName} ${scientificName}`.trim();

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

// This prevents an old disease result from remaining visible when someone starts another scan.
function reset() {
  lastIdentifiedSpecies = "";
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