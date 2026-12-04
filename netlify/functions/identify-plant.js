
exports.handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return {
      statusCode: 405,
      body: JSON.stringify({
        error: "Only POST requests are allowed."
      })
    };
  }

  try {
    const apiKey = process.env.PLANTNET_API_KEY;

    if (!apiKey) {
      throw new Error("PlantNet API key is missing.");
    }

    const { image, mimeType, fileName } =
      JSON.parse(event.body || "{}");

    if (!image) {
      return {
        statusCode: 400,
        body: JSON.stringify({
          error: "No image was received."
        })
      };
    }

    // Convert the received Base64 image into a Blob.
    const imageBuffer = Buffer.from(image, "base64");

    const imageBlob = new Blob(
      [imageBuffer],
      { type: mimeType || "image/jpeg" }
    );

    // Prepare the PlantNet request.
    const formData = new FormData();

    formData.append(
      "images",
      imageBlob,
      fileName || "leaf.jpg"
    );

    formData.append("organs", "leaf");

    const url = new URL(
      "https://my-api.plantnet.org/v2/identify/all"
    );

    url.searchParams.set("api-key", apiKey);
    url.searchParams.set("lang", "en");
    url.searchParams.set("nb-results", "3");

    // Send the image to PlantNet AI.
    const response = await fetch(url, {
      method: "POST",
      body: formData
    });

    const responseText = await response.text();

    if (!response.ok) {
      console.error("PlantNet response:", responseText);

      return {
        statusCode: response.status === 404 ? 422 : 502,
        body: JSON.stringify({
          error:
            response.status === 404
              ? "PlantNet could not identify this plant."
              : "PlantNet identification request failed.",
          plantNetStatus: response.status
        })
      };
    }

    return {
      statusCode: 200,
      headers: {
        "Content-Type": "application/json"
      },
      body: responseText
    };

  } catch (error) {
    console.error("Identification error:", error);

    return {
      statusCode: 500,
      body: JSON.stringify({
        error: error.message || "Server error."
      })
    };
  }
};
