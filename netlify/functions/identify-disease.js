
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

        // Convert Base64 image into a Blob.
        const imageBuffer = Buffer.from(image, "base64");

        const imageBlob = new Blob(
            [imageBuffer],
            { type: mimeType || "image/jpeg" }
        );

        // Prepare the disease identification request.
        const formData = new FormData();

        formData.append(
            "images",
            imageBlob,
            fileName || "leaf.jpg"
        );

        formData.append("organs", "leaf");

        const url = new URL(
            "https://my-api.plantnet.org/v2/diseases/identify"
        );

        url.searchParams.set("api-key", apiKey);
        url.searchParams.set("lang", "en");
        url.searchParams.set("nb-results", "3");

        // Send image to PlantNet disease AI.
        const response = await fetch(url, {
            method: "POST",
            body: formData
        });

        const responseText = await response.text();

        if (!response.ok) {
            console.error("PlantNet disease HTTP status:", response.status);
            console.error("PlantNet disease response:", responseText);

            return {
                statusCode: response.status,
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    error: `Pl@ntNet returned HTTP ${response.status}: ${responseText}`,
                    plantNetStatus: response.status,
                    plantNetResponse: responseText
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
        console.error("Disease identification error:", error);

        return {
            statusCode: 500,
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                error: error.message || "Server error."
            })
        };
    }
};
