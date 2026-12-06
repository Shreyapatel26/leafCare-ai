/**
 * General Leaf Health Analyzer (runs locally in the browser via Canvas).
 * Returns { isHealthy, severity, pixelStats } where severity is
 * "none" | "mild" | "moderate" | "severe".
 */

function createNormalizedCanvas(imgElement, size = 96, targetBrightness = 128) {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;

  const ctx = canvas.getContext("2d");
  ctx.drawImage(imgElement, 0, 0, size, size);

  let imageData;
  try {
    imageData = ctx.getImageData(0, 0, size, size);
  } catch (err) {
    return { canvas: null, imageData: null };
  }

  const { data } = imageData;

  let brightnessSum = 0;
  let count = 0;

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const lum = (data[i] + data[i + 1] + data[i + 2]) / 3;
    if (lum > 235) continue;
    brightnessSum += lum;
    count++;
  }

  if (count === 0) {
    return { canvas, imageData };
  }

  const avgBrightness = brightnessSum / count;
  const rawGain = avgBrightness > 10 ? targetBrightness / avgBrightness : 1;
  const gain = Math.max(0.7, Math.min(1.65, rawGain));
  const contrast = 1.08;

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    for (let c = 0; c < 3; c++) {
      const scaled = data[i + c] * gain;
      const contrasted = (scaled - 128) * contrast + 128;
      data[i + c] = Math.max(0, Math.min(255, contrasted));
    }
  }

  ctx.putImageData(imageData, 0, 0);
  return { canvas, imageData };
}

function analyzeLocalLeafAnomaly(imgElement) {
  if (!imgElement || !imgElement.complete || imgElement.naturalWidth === 0) {
    return {
      spotRatio: 0,
      localContrastScore: 0,
      sampledPixels: 0,
      hasEnoughData: false
    };
  }

  const size = 96;
  const { imageData } = createNormalizedCanvas(imgElement, size, 128);

  if (!imageData) {
    return {
      spotRatio: 0,
      localContrastScore: 0,
      sampledPixels: 0,
      hasEnoughData: false
    };
  }

  const { data } = imageData;

  const margin = Math.floor(size * 0.16);
  const maxBound = size - margin;

  const lumGrid = new Float32Array(size * size);
  const rgShiftGrid = new Float32Array(size * size);
  const lesionColorGrid = new Uint8Array(size * size);
  const validGrid = new Uint8Array(size * size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const a = data[idx + 3];

      const brightness = (r + g + b) / 3;
      const isBackgroundOrWhite =
        a < 128 || brightness > 234 || (r > 218 && g > 218 && b > 218);

      const cellIdx = y * size + x;
      lumGrid[cellIdx] = brightness;
      rgShiftGrid[cellIdx] = r - g;
      validGrid[cellIdx] = isBackgroundOrWhite ? 0 : 1;

      if (isBackgroundOrWhite) {
        lesionColorGrid[cellIdx] = 0;
        continue;
      }

      // Necrotic/lesion pixels: dark brown/black spots or distinct rusty/brownish lesions.
      const isDarkOrBrownLesion =
        (brightness < 48 && r < 105 && g < 100) ||
        (r > 80 && g > 25 && g < r * 0.78 && b < r * 0.8 && brightness < 168);

      lesionColorGrid[cellIdx] = isDarkOrBrownLesion ? 1 : 0;
    }
  }

  let sampledPixels = 0;
  let lesionPixels = 0;
  let totalContrast = 0;

  const offsets = [
    [0, -1],
    [0, 1],
    [-1, 0],
    [1, 0]
  ];

  for (let y = margin; y < maxBound; y++) {
    for (let x = margin; x < maxBound; x++) {
      const centerIdx = y * size + x;
      if (!validGrid[centerIdx]) continue;

      const centerLum = lumGrid[centerIdx];
      const centerRg = rgShiftGrid[centerIdx];

      let neighborCount = 0;
      let lumDiffSum = 0;
      let rgDiffSum = 0;
      let sharpNeighborCount = 0;

      for (let k = 0; k < offsets.length; k++) {
        const nx = x + offsets[k][0];
        const ny = y + offsets[k][1];
        if (nx < 0 || nx >= size || ny < 0 || ny >= size) continue;

        const nIdx = ny * size + nx;
        if (!validGrid[nIdx]) continue;

        const dLum = Math.abs(centerLum - lumGrid[nIdx]);
        const dRg = Math.abs(centerRg - rgShiftGrid[nIdx]);

        lumDiffSum += dLum;
        rgDiffSum += dRg;

        if (dLum >= 34 && dRg >= 18) {
          sharpNeighborCount++;
        }
        neighborCount++;
      }

      if (neighborCount < 2) continue;

      sampledPixels++;

      const avgLumJump = lumDiffSum / neighborCount;
      const avgRgJump = rgDiffSum / neighborCount;
      totalContrast += avgLumJump * 0.7 + avgRgJump * 0.6;

      if (lesionColorGrid[centerIdx] === 1 || sharpNeighborCount >= 2) {
        lesionPixels++;
      }
    }
  }

  if (sampledPixels < 60) {
    return {
      spotRatio: 0,
      localContrastScore: 0,
      sampledPixels,
      hasEnoughData: false
    };
  }

  return {
    spotRatio: lesionPixels / sampledPixels,
    localContrastScore: totalContrast / sampledPixels,
    sampledPixels,
    hasEnoughData: true
  };
}

function evaluateLeafHealth(
  imgElement,
  topMatchPercent,
  topMatchLabel = "",
  identifiedSpecies = ""
) {
  const pixelStats = analyzeLocalLeafAnomaly(imgElement);
  const hasScore =
    typeof topMatchPercent === "number" && Number.isFinite(topMatchPercent);
  const spotRatio = pixelStats.hasEnoughData ? pixelStats.spotRatio : 0;

  const isUnknownCausalFactor =
    /unknown\s+(non-parasitic|parasitic)?\s*causal factor/i.test(
      String(topMatchLabel)
    );

  console.log("Health debug:", {
    identifiedSpecies,
    topMatchPercent,
    topMatchLabel,
    spotRatio: Number(spotRatio.toFixed(3)),
    localContrastScore: Number(pixelStats.localContrastScore.toFixed(1)),
    sampledPixels: pixelStats.sampledPixels
  });

  // Low-confidence "Unknown causal factor" stays healthy unless spots are heavy.
  if (isUnknownCausalFactor && (!hasScore || topMatchPercent < 35)) {
    if (pixelStats.hasEnoughData && spotRatio >= 0.25) {
      return { isHealthy: false, severity: "severe", pixelStats };
    }
    if (pixelStats.hasEnoughData && spotRatio >= 0.17) {
      return { isHealthy: false, severity: "moderate", pixelStats };
    }
    return { isHealthy: true, severity: "none", pixelStats };
  }

  const score = hasScore ? topMatchPercent : 0;

  const isSevere =
    score >= 48 ||
    (score >= 25 && spotRatio >= 0.16) ||
    (pixelStats.hasEnoughData && spotRatio >= 0.26);

  const isModerate =
    !isSevere &&
    ((score >= 30 && spotRatio >= 0.06) ||
      (score >= 18 && spotRatio >= 0.11) ||
      (pixelStats.hasEnoughData && spotRatio >= 0.18));

  const isMild =
    !isSevere &&
    !isModerate &&
    ((score >= 28) ||
      (score >= 15 && spotRatio >= 0.07) ||
      (pixelStats.hasEnoughData && spotRatio >= 0.14));

  if (isSevere) {
    return { isHealthy: false, severity: "severe", pixelStats };
  }
  if (isModerate) {
    return { isHealthy: false, severity: "moderate", pixelStats };
  }
  if (isMild) {
    return { isHealthy: false, severity: "mild", pixelStats };
  }

  return {
    isHealthy: true,
    severity: "none",
    pixelStats
  };
}