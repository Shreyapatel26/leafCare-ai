// ==========================================
// DOM Helpers & Global State
// ==========================================
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const STORAGE_KEY = 'leafcare-demo-scans-v1';
let selectedFile = null;
let selectedDataUrl = '';
let cameraStream = null;
let toastTimer;

// ==========================================
// UI & Theme Utilities
// ==========================================

// Re-initialize Lucide icons after dynamic DOM updates
function refreshIcons() {
  if (window.lucide) lucide.createIcons();
}

// Display a temporary notification toast at the bottom of the screen
function showToast(message) {
  $('#toastText').textContent = message;
  $('#toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('#toast').classList.remove('show'), 2600);
}

// Apply dark or light theme, update icons, meta theme-color, and persist to localStorage
function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem('leafcare-theme', theme);
  $('#themeBtn').innerHTML = theme === 'dark' ? '<i data-lucide="sun"></i>' : '<i data-lucide="moon"></i>';
  $('#sidebarTheme').innerHTML = theme === 'dark' ? '<i data-lucide="sun"></i>' : '<i data-lucide="moon"></i>';
  document.querySelector('meta[name="theme-color"]').content = theme === 'dark' ? '#101a16' : '#f4f7f1';
  refreshIcons();
}

// Load saved theme from localStorage (defaults to 'dark')
function loadTheme() {
  setTheme(localStorage.getItem('leafcare-theme') || 'dark');
}

// Switch active view/page, update navigation states, breadcrumbs, and URL hash
function navigate(view) {
  const valid = ['home', 'analyzer', 'history', 'guide', 'about'];
  if (!valid.includes(view)) view = 'home';

  $$('.page').forEach(p => p.classList.toggle('active-page', p.dataset.page === view));
  $$('.nav-link').forEach(a => a.classList.toggle('active', a.dataset.view === view));

  const names = {
    home: 'Overview',
    analyzer: 'Leaf analyzer',
    history: 'Scan history',
    guide: 'Plant care guide',
    about: 'About this project'
  };
  $('#crumbCurrent').textContent = names[view];
  $('#sidebar').classList.remove('open');
  window.location.hash = view === 'home' ? 'home' : view;
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// ==========================================
// Local Storage & History Rendering
// ==========================================

// Retrieve saved scans from localStorage safely
function getScans() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
  } catch {
    return [];
  }
}

// Save updated scan list to localStorage and refresh dashboard & history views
function saveScans(scans) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(scans));
  renderDashboard();
  renderHistory();
}

// Sanitize strings before injecting into HTML to prevent XSS
function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));
}

// Update overview statistics and the 3 most recent scans on the dashboard
function renderDashboard() {
  const scans = getScans();
  $('#totalScans').textContent = scans.length;
  $('#healthyScans').textContent = scans.filter(s => s.status === 'healthy').length;
  $('#attentionScans').textContent = scans.filter(s => s.status === 'attention').length;

  const recent = scans.slice(0, 3);
  $('#recentList').innerHTML = recent.length
    ? recent.map(s => `<div class="recent-item"><img class="recent-thumb" src="${s.image}" alt="Leaf scan"><div class="recent-meta"><strong>${escapeHtml(s.name)}</strong><small>${escapeHtml(s.date)}</small></div><span class="history-result ${s.status}">${s.status === 'healthy' ? 'Healthy' : 'Needs attention'}</span></div>`).join('')
    : `<div class="empty-state compact"><div class="empty-icon"><i data-lucide="images"></i></div><strong>No scans yet</strong><p>Your analyzed leaves will show up here.</p><button class="text-btn" data-go="analyzer">Start your first scan <i data-lucide="arrow-right"></i></button></div>`;
  refreshIcons();
}

// Filter and render the full scan history list based on search query and status filter
function renderHistory() {
  const query = ($('#historySearch')?.value || '').toLowerCase();
  const filter = $('#historyFilter')?.value || 'all';
  const scans = getScans().filter(s => (filter === 'all' || s.status === filter) && (`${s.name} ${s.disease} ${s.date}`).toLowerCase().includes(query));

  $('#historyList').innerHTML = scans.length
    ? scans.map(s => `<div class="history-item"><img class="history-thumb" src="${s.image}" alt="Leaf scan"><div class="history-meta"><strong>${escapeHtml(s.name)}</strong><small>${escapeHtml(s.disease)} · ${escapeHtml(s.date)}</small></div><span class="history-result ${s.status}">${s.status === 'healthy' ? 'Healthy' : 'Needs attention'}</span><button class="icon-btn history-delete" data-delete="${s.id}" aria-label="Delete scan" title="Delete scan"><i data-lucide="trash-2"></i></button></div>`).join('')
    : `<div class="history-empty"><i data-lucide="notebook-tabs"></i>${getScans().length ? 'No scans match your search.' : 'No scan history yet. Your scans will appear here.'}</div>`;
  refreshIcons();
}

// ==========================================
// Image Upload & Camera Handling
// ==========================================

// Clear selected image, preview, and analysis results back to initial state
function resetImage() {
  selectedFile = null;
  selectedDataUrl = '';
  $('#fileInput').value = '';
  $('#imagePreview').src = '';
  $('#previewWrap').hidden = true;
  $('#uploadPlaceholder').hidden = false;
  $('#analyzeBtn').disabled = true;
  $('#resultContent').hidden = true;
  $('#resultEmpty').hidden = false;
}

// Validate uploaded/captured image file and render its preview
function handleFile(file) {
  if (!file) return;
  if (!file.type.startsWith('image/')) {
    showToast('Please choose an image file.');
    return;
  }
  if (file.size > 12 * 1024 * 1024) {
    showToast('That image is over 12 MB. Choose a smaller one.');
    return;
  }

  const reader = new FileReader();
  reader.onload = () => {
    selectedFile = file;
    selectedDataUrl = reader.result;
    $('#imagePreview').src = selectedDataUrl;
    $('#uploadPlaceholder').hidden = true;
    $('#previewWrap').hidden = false;
    $('#analyzeBtn').disabled = false;
    $('#resultContent').hidden = true;
    $('#resultEmpty').hidden = false;
    showToast('Leaf photo added. Ready to analyze.');
    refreshIcons();
  };
  reader.onerror = () => showToast('Could not read that image. Try another.');
  reader.readAsDataURL(file);
}

// Request device rear camera stream and display video feed
async function openCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    showToast('Camera access is unavailable. Use image upload instead.');
    return;
  }
  try {
    cameraStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } },
      audio: false
    });
    $('#cameraVideo').srcObject = cameraStream;
    $('#cameraWrap').hidden = false;
    $('#cameraBtn').disabled = true;
  } catch (err) {
    showToast(err.name === 'NotAllowedError' ? 'Camera permission was denied. You can upload a photo instead.' : 'Could not open camera. Try uploading a photo.');
  }
}

// Stop active camera tracks and hide video container
function closeCamera() {
  if (cameraStream) {
    cameraStream.getTracks().forEach(t => t.stop());
    cameraStream = null;
  }
  $('#cameraVideo').srcObject = null;
  $('#cameraWrap').hidden = true;
  $('#cameraBtn').disabled = false;
}

// Draw current video frame onto a canvas and convert to a JPEG File object
function capturePhoto() {
  const video = $('#cameraVideo');
  if (!video.videoWidth) {
    showToast('Camera is still starting. Try again in a moment.');
    return;
  }
  const canvas = document.createElement('canvas');
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  canvas.getContext('2d').drawImage(video, 0, 0);
  canvas.toBlob(blob => {
    if (blob) handleFile(new File([blob], 'leaf-camera.jpg', { type: 'image/jpeg' }));
    closeCamera();
  }, 'image/jpeg', .9);
}

// ==========================================
// Leaf Analysis Simulation & Reporting
// ==========================================

// Sample classifications used for demonstration output
const demoPredictions = [
  {
    status: 'healthy',
    name: 'Healthy leaf',
    disease: 'No obvious disease detected',
    confidence: 96,
    summary: 'In this illustrative result, the leaf is classified as appearing healthy. Continue observing new growth and changes over time.',
    advice: [
      'Maintain a watering routine suited to the plant species.',
      'Provide the appropriate amount of light.',
      'Check both sides of leaves periodically.'
    ]
  },
  {
    status: 'attention',
    name: 'Possible early blight',
    disease: 'Possible fungal leaf disease',
    confidence: 89,
    summary: 'This sample result represents a possible early-blight-like pattern. Real identification requires a validated model and often additional context.',
    advice: [
      'Look for expanding brown spots or concentric rings.',
      'Avoid overhead watering where practical.',
      'Remove affected plant material only when identification is reasonably certain.'
    ]
  },
  {
    status: 'attention',
    name: 'Possible leaf spot',
    disease: 'Possible leaf spot condition',
    confidence: 84,
    summary: 'This illustrative result represents a possible leaf-spot pattern. Several unrelated causes can produce similar visible symptoms.',
    advice: [
      'Inspect nearby leaves for similar changes.',
      'Check for pests and recent environmental stress.',
      'Seek species-specific guidance before applying treatments.'
    ]
  }
];

// Simulate analysis delay, pick a random demo prediction, display it, and save to history
function analyzeLeaf() {
  if (!selectedDataUrl) return;
  const btn = $('#analyzeBtn');
  btn.disabled = true;
  btn.innerHTML = '<i data-lucide="loader-circle"></i> Analyzing sample...';
  refreshIcons();

  setTimeout(() => {
    const prediction = demoPredictions[Math.floor(Math.random() * demoPredictions.length)];
    const result = {
      ...prediction,
      id: Date.now(),
      image: selectedDataUrl,
      name: selectedFile?.name || 'Captured leaf',
      date: new Date().toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
    };

    showResult(result);
    const scans = getScans();
    scans.unshift(result);
    try {
      saveScans(scans.slice(0, 30));
    } catch {
      showToast('Result shown, but browser storage is full.');
    }

    btn.disabled = false;
    btn.innerHTML = '<i data-lucide="scan-search"></i> Analyze leaf <i data-lucide="arrow-right"></i>';
    refreshIcons();
  }, 1250);
}

// Render the classification result card and bind action buttons
function showResult(r) {
  $('#resultEmpty').hidden = true;
  $('#resultContent').hidden = false;
  const healthy = r.status === 'healthy';

  $('#resultContent').innerHTML = `<div class="result-status"><div class="status-mark ${r.status}"><i data-lucide="${healthy ? 'check-circle-2' : 'alert-circle'}"></i></div><div class="status-copy"><small>DEMO CLASSIFICATION</small><strong>${escapeHtml(r.name)}</strong></div><div class="confidence">${r.confidence}%</div></div><div class="result-section"><h4>Sample confidence score</h4><div class="confidence-track"><div class="confidence-fill" id="confidenceFill"></div></div><p style="margin-top:7px">Illustrative model confidence · Not a measured prediction</p></div><div class="result-section"><h4>What this result means</h4><p>${escapeHtml(r.summary)}</p></div><div class="result-callout"><strong><i data-lucide="lightbulb"></i> Suggested next steps</strong><p>${r.advice.map(escapeHtml).join('<br>')}</p></div><div class="result-disclaimer"><i data-lucide="alert-triangle"></i> Simulated result only. This is not an AI diagnosis or treatment recommendation.</div><div class="result-actions"><button class="secondary-btn" id="newScanBtn"><i data-lucide="refresh-cw"></i> New scan</button><button class="secondary-btn" id="saveResultBtn"><i data-lucide="download"></i> Export report</button></div>`;
  refreshIcons();

  requestAnimationFrame(() => $('#confidenceFill').style.width = `${r.confidence}%`);
  $('#newScanBtn').addEventListener('click', () => {
    resetImage();
    showToast('Ready for another leaf.');
  });
  $('#saveResultBtn').addEventListener('click', () => exportReport(r));
}

// Generate and trigger download of a plain-text summary report
function exportReport(r) {
  const content = `LEAFCARE AI — DEMONSTRATION REPORT\n\nImage: ${r.name}\nDate: ${r.date}\nSample result: ${r.name}\nIllustrative confidence: ${r.confidence}%\n\n${r.summary}\n\nSuggested next steps:\n- ${r.advice.join('\n- ')}\n\nIMPORTANT: This report contains simulated demo output. It is not generated by a trained AI model and is not a plant diagnosis.`;
  const blob = new Blob([content], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'leafcare-demo-report.txt';
  a.click();
  URL.revokeObjectURL(url);
  showToast('Demo report exported.');
}

// ==========================================
// Modal & Application Initialization
// ==========================================

// Populate and show the informational modal dialog
function showModal(title, text) {
  $('#modalTitle').textContent = title;
  $('#modalText').textContent = text;
  $('#modalBackdrop').hidden = false;
}

// Initialize theme, UI state, initial route, and all DOM event listeners
function init() {
  loadTheme();
  $('#todayDate').textContent = new Date().toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  renderDashboard();
  renderHistory();
  refreshIcons();

  const initial = location.hash.replace('#', '');
  if (initial) navigate(initial);

  // Theme & mobile sidebar toggles
  $('#themeBtn').addEventListener('click', () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'));
  $('#sidebarTheme').addEventListener('click', () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'));
  $('#menuBtn').addEventListener('click', () => $('#sidebar').classList.toggle('open'));

  // Navigation links & buttons
  $$('[data-view]').forEach(a => a.addEventListener('click', e => {
    e.preventDefault();
    navigate(a.dataset.view);
  }));
  $$('[data-go]').forEach(b => b.addEventListener('click', () => navigate(b.dataset.go)));

  // Help modal controls
  $('#helpBtn').addEventListener('click', () => showModal('How to use LeafCare AI', 'Open Leaf analyzer, choose or capture a leaf photo, then select Analyze leaf. This version uses simulated sample predictions. Camera access requires permission and a secure context such as HTTPS or localhost.'));
  $('#modalClose').addEventListener('click', () => $('#modalBackdrop').hidden = true);
  $('#modalOk').addEventListener('click', () => $('#modalBackdrop').hidden = true);
  $('#modalBackdrop').addEventListener('click', e => {
    if (e.target === $('#modalBackdrop')) $('#modalBackdrop').hidden = true;
  });

  // File input, camera, and analyzer controls
  $('#browseBtn').addEventListener('click', () => $('#fileInput').click());
  $('#galleryBtn').addEventListener('click', () => $('#fileInput').click());
  $('#fileInput').addEventListener('change', e => handleFile(e.target.files[0]));
  $('#removeImage').addEventListener('click', resetImage);
  $('#cameraBtn').addEventListener('click', openCamera);
  $('#closeCamera').addEventListener('click', closeCamera);
  $('#captureBtn').addEventListener('click', capturePhoto);
  $('#analyzeBtn').addEventListener('click', analyzeLeaf);

  // Drag-and-drop zone events
  const dz = $('#dropZone');
  ['dragenter', 'dragover'].forEach(ev => dz.addEventListener(ev, e => {
    e.preventDefault();
    dz.classList.add('dragover');
  }));
  ['dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, e => {
    e.preventDefault();
    dz.classList.remove('dragover');
  }));
  dz.addEventListener('drop', e => handleFile(e.dataTransfer.files[0]));

  // History search, filter, single delete, and clear all
  $('#historySearch').addEventListener('input', renderHistory);
  $('#historyFilter').addEventListener('change', renderHistory);
  $('#historyList').addEventListener('click', e => {
    const btn = e.target.closest('[data-delete]');
    if (!btn) return;
    saveScans(getScans().filter(s => String(s.id) !== btn.dataset.delete));
    showToast('Scan removed from history.');
  });
  $('#clearHistory').addEventListener('click', () => {
    if (!getScans().length) {
      showToast('There is no history to clear.');
      return;
    }
    if (confirm('Clear all saved demo scans from this browser?')) {
      saveScans([]);
      showToast('Scan history cleared.');
    }
  });

  // Browser navigation and cleanup events
  window.addEventListener('hashchange', () => {
    const v = location.hash.slice(1);
    if (v) navigate(v);
  });
  window.addEventListener('beforeunload', closeCamera);
}

document.addEventListener('DOMContentLoaded', init);