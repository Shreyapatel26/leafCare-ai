
/* =========================================================
   LEAFCARE — PLANT IMAGE VALIDATION
   Uses TensorFlow.js + MobileNet.
   This is a preliminary image filter, not a leaf detector.
   ========================================================= */

let plantModel = null;

// Load MobileNet only once.
async function loadPlantModel() {
  if (plantModel) return plantModel;

  if (!window.tf || !window.mobilenet) {
    throw new Error("Image recognition libraries failed to load.");
  }

  plantModel = await mobilenet.load({
    version: 2,
    alpha: 1.0
  });

  return plantModel;
}

// ImageNet labels that may indicate plants or plant material.
const plantKeywords = [
  "leaf", "leaves", "plant", "flower", "tree",
  "daisy", "rose", "sunflower", "tulip", "orchid",
  "dandelion", "fern", "cactus", "succulent",
  "vine", "mushroom", "moss", "corn", "maize",
  "broccoli", "cabbage", "cauliflower", "cucumber",
  "artichoke", "acorn", "pine", "strawberry",
  "banana", "orange", "lemon", "pineapple",
  "fig", "jackfruit", "potted plant"
];

function isPlantPrediction(label) {
  const text = label.toLowerCase();

  return plantKeywords.some(keyword =>
    text.includes(keyword)
  );
}

// Main validation function.
async function validatePlantImage(blob) {

  const model = await loadPlantModel();

  // Convert uploaded/captured image into an image element.
  const imageURL = URL.createObjectURL(blob);
  const image = new Image();

  try {
    image.src = imageURL;
    await image.decode();

    // Get the top 5 predictions.
    const predictions = await model.classify(image, 5);

    if (!predictions || predictions.length === 0) {
      return { status: "uncertain" };
    }

    console.log("Image predictions:", predictions);

    // Check whether any prediction looks plant-related.
    const plantMatch = predictions.find(prediction =>
      isPlantPrediction(prediction.className) &&
      prediction.probability >= 0.12
    );

    if (plantMatch) {
      return {
        status: "plant",
        label: plantMatch.className,
        confidence: plantMatch.probability
      };
    }

    // If the model is confident about a non-plant class,
    // reject the image.
    const bestPrediction = predictions[0];

    if (
      bestPrediction.probability >= 0.45 &&
      !isPlantPrediction(bestPrediction.className)
    ) {
      return {
        status: "not_plant",
        label: bestPrediction.className
      };
    }

    // Avoid making a decision when the result is unclear.
    return {
      status: "uncertain",
      label: bestPrediction.className
    };

  } finally {
    URL.revokeObjectURL(imageURL);
  }
}
