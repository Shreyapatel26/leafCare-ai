/**
 * Leaf Health & Severity Check (runs locally via Canvas).
 * Returns { isHealthy, severity, severityPercent, issueSummary, pixelStats }
 * where severity is "none" | "mild" | "moderate" | "severe".
 */

function createNormalizedCanvas(imgElement, size = 128, targetBrightness = 132) {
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
  let lumSum = 0;
  let count = 0;

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const lum = (data[i] + data[i + 1] + data[i + 2]) / 3;
    if (lum > 242) continue;
    lumSum += lum;
    count++;
  }

  if (count === 0) {
    return { canvas, imageData };
  }

  const avgLum = lumSum / count;
  const gain = Math.max(0.8, Math.min(1.4, avgLum > 12 ? targetBrightness / avgLum : 1));

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    for (let c = 0; c < 3; c++) {
      data[i + c] = Math.max(0, Math.min(255, data[i + c] * gain));
    }
  }

  ctx.putImageData(imageData, 0, 0);
  return { canvas, imageData };
}

function analyzeLocalLeafAnomaly(imgElement) {
  const emptyStats = {
    spotRatio: 0,
    yellowRatio: 0,
    greenRatio: 0,
    localContrastScore: 0,
    sampledPixels: 0,
    hasEnoughData: false
  };

  if (!imgElement || !imgElement.complete || imgElement.naturalWidth === 0) {
    return emptyStats;
  }

  const size = 128;
  const { imageData } = createNormalizedCanvas(imgElement, size, 132);

  if (!imageData) {
    return emptyStats;
  }

  const { data } = imageData;
  const margin = Math.floor(size * 0.22);
  const maxBound = size - margin;

  let sampledPixels = 0;
  let greenPixels = 0;
  let yellowPixels = 0;
  let spotPixels = 0;
  let contrastSum = 0;

  for (let y = margin; y < maxBound; y++) {
    for (let x = margin; x < maxBound; x++) {
      const idx = (y * size + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const a = data[idx + 3];

      const brightness = (r + g + b) / 3;
      if (a < 128 || brightness > 238 || brightness < 18) continue;

      sampledPixels++;

      // Yellow / chlorotic tissue
      const isYellowish =
        r >= 145 &&
        g >= 125 &&
        b < Math.min(r, g) * 0.6 &&
        r - b >= 55 &&
        g - b >= 35;

      // Healthy green tissue
      const isGreenish =
        !isYellowish &&
        g >= r - 14 &&
        g >= b - 6 &&
        brightness >= 30 &&
        brightness <= 230;

      // Distinct dark/brown lesions
      const isSpot =
        !isGreenish &&
        !isYellowish &&
        (
          brightness < 68 ||
          (r > 120 && g >= 35 && g < r * 0.68 && b < g * 0.75)
        );

      if (isYellowish) yellowPixels++;
      else if (isGreenish) greenPixels++;
      if (isSpot) spotPixels++;

      if (x + 1 < maxBound) {
        const nIdx = (y * size + (x + 1)) * 4;
        const nLum = (data[nIdx] + data[nIdx + 1] + data[nIdx + 2]) / 3;
        contrastSum += Math.abs(brightness - nLum);
      }
    }
  }

  if (sampledPixels < 60) {
    return emptyStats;
  }

  return {
    spotRatio: spotPixels / sampledPixels,
    yellowRatio: yellowPixels / sampledPixels,
    greenRatio: greenPixels / sampledPixels,
    localContrastScore: contrastSum / sampledPixels,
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
  const spotRatio = pixelStats.hasEnoughData ? pixelStats.spotRatio : 0;
  const yellowRatio = pixelStats.hasEnoughData ? pixelStats.yellowRatio : 0;
  const greenRatio = pixelStats.hasEnoughData ? pixelStats.greenRatio : 0;

  console.log("Leaf stats:", {
    identifiedSpecies,
    greenRatio: Number(greenRatio.toFixed(3)),
    yellowRatio: Number(yellowRatio.toFixed(3)),
    spotRatio: Number(spotRatio.toFixed(3))
  });

  const isUnknownCausalFactor =
    /unknown\s+(non-parasitic|parasitic)?\s*causal factor/i.test(
      String(topMatchLabel)
    );

  // Healthy green leaves where green clearly outweighs yellowing + spots
  if (
    greenRatio >= 0.35 &&
    greenRatio > yellowRatio + spotRatio &&
    yellowRatio < 0.28 &&
    spotRatio < 0.16
  ) {
    return {
      isHealthy: true,
      severity: "none",
      severityPercent: 0,
      issueSummary: "Healthy foliage",
      pixelStats
    };
  }

  const issueScore = yellowRatio * 1.0 + spotRatio * 1.25;

  if (issueScore >= 0.65 || yellowRatio >= 0.55 || spotRatio >= 0.34) {
    return {
      isHealthy: false,
      severity: "severe",
      severityPercent: Math.min(90, Math.max(65, Math.round(issueScore * 100))),
      issueSummary: yellowRatio >= spotRatio
        ? "High stress / noticeable leaf yellowing"
        : "High stress / noticeable leaf damage",
      pixelStats
    };
  }

  if (issueScore >= 0.38 || yellowRatio >= 0.30 || spotRatio >= 0.18) {
    return {
      isHealthy: false,
      severity: "moderate",
      severityPercent: Math.min(58, Math.max(35, Math.round(issueScore * 95))),
      issueSummary: yellowRatio >= spotRatio
        ? "Moderate leaf yellowing / stress"
        : "Moderate leaf discoloration or spots",
      pixelStats
    };
  }

  if (!isUnknownCausalFactor && (issueScore >= 0.22 || yellowRatio >= 0.18 || spotRatio >= 0.10)) {
    return {
      isHealthy: false,
      severity: "mild",
      severityPercent: Math.min(34, Math.max(15, Math.round(issueScore * 90))),
      issueSummary: "Mild leaf stress or discoloration",
      pixelStats
    };
  }

  return {
    isHealthy: true,
    severity: "none",
    severityPercent: 0,
    issueSummary: "Healthy foliage",
    pixelStats
  };
}