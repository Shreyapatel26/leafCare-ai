const json = (statusCode, body) => ({
    statusCode,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
});

const SEVERITIES = ["none", "mild", "moderate", "severe"];
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

exports.handler = async (event) => {
    if (event.httpMethod !== "POST") {
        return json(405, { error: "Only POST requests are allowed." });
    }

    try {
        const { image, mimeType, species } = JSON.parse(event.body || "{}");

        if (!image) {
            return json(400, { error: "No image was received." });
        }

        const apiKey = String(process.env.LEAFCARE_GEMINI_KEY || "")
            .trim()
            .replace(/^["']|["']$/g, "");

        if (!apiKey) {
            return json(500, { error: "GEMINI_API_KEY is not set on the server." });
        }

        // Debug line: compare this with your .env key (length 53)
        console.log("Gemini key check -> length:", apiKey.length, "| starts with:", apiKey.slice(0, 3));

        // Tries your chosen model first, then backups if it is busy or missing.
        const models = [
            ...new Set(
                [process.env.GEMINI_MODEL, "gemini-2.5-flash", "gemini-2.5-flash-lite"].filter(Boolean)
            )
        ];

        const prompt = `You are a plant pathology assistant. Look carefully at the leaf in the image.
${species ? `The plant was identified as: ${species}.` : ""}
Judge ONLY what is visibly present: spots, lesions, yellowing, browning, holes, curling, mold, powdery coating.
A leaf that is uniformly green with no visible damage MUST be reported as healthy with severity "none".
Do not invent problems. Do not call a healthy leaf diseased.

Respond with ONLY valid JSON in exactly this shape:
{
  "isLeaf": true,
  "status": "healthy" or "diseased",
  "severity": "none" | "mild" | "moderate" | "severe",
  "severityPercent": number from 0 to 100 (share of leaf visibly affected),
  "issueSummary": "short phrase describing what you see",
  "confidence": number from 0 to 1,
  "conditions": [
    { "scientificName": "...", "commonName": "...", "likelihood": number from 0 to 1 }
  ]
}
Rules: if healthy, conditions must be an empty array. If diseased, give 1 to 3 likely conditions, most likely first.
If the image does not contain a plant leaf, set "isLeaf" to false.`;

        const requestBody = JSON.stringify({
            contents: [
                {
                    parts: [
                        { text: prompt },
                        {
                            inline_data: {
                                mime_type: mimeType || "image/jpeg",
                                data: image
                            }
                        }
                    ]
                }
            ],
            generationConfig: {
                temperature: 0.1,
                responseMimeType: "application/json"
            }
        });

        let response = null;

        for (const model of models) {
            response = await fetch(
                `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
                {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        "x-goog-api-key": apiKey
                    },
                    body: requestBody
                }
            );

            if (response.ok) {
                console.log("Gemini model used:", model);
                break;
            }

            const errText = await response.text();
            console.error("Gemini error on", model, "->", response.status, errText.slice(0, 300));

            // Bad key or bad request: other models will not help.
            if ([400, 401, 403].includes(response.status)) break;
        }

        if (!response || !response.ok) {
            return json(502, {
                error: "The AI health service is unavailable right now. Please try again."
            });
        }

        const data = await response.json();
        const text = (data?.candidates?.[0]?.content?.parts || [])
            .map(part => part.text || "")
            .join("");

        let parsed;
        try {
            parsed = JSON.parse(text.replace(/```json|```/g, "").trim());
        } catch (err) {
            console.error("Could not parse Gemini output:", text);
            return json(502, { error: "The AI returned an unreadable result. Please try again." });
        }

        if (parsed.isLeaf === false) {
            return json(422, { error: "This doesn't look like a plant leaf." });
        }

        const isHealthy = parsed.status !== "diseased";
        let severity = SEVERITIES.includes(parsed.severity) ? parsed.severity : "mild";
        let severityPercent = clamp(Number(parsed.severityPercent) || 0, 0, 100);
        const confidence = clamp(Number(parsed.confidence) || 0.5, 0, 1);

        if (isHealthy) {
            severity = "none";
            severityPercent = 0;
        } else if (severity === "none") {
            severity = "mild";
        }

        const issueSummary = String(
            parsed.issueSummary || (isHealthy ? "Healthy foliage" : "Possible leaf issue")
        );

        let results = [];

        if (!isHealthy) {
            results = (Array.isArray(parsed.conditions) ? parsed.conditions : [])
                .slice(0, 3)
                .map(c => {
                    const sci = String(c.scientificName || "").trim();
                    const common = String(c.commonName || "").trim() || sci || "Possible condition";
                    return {
                        score: clamp(Number(c.likelihood) || confidence, 0, 1),
                        name: common,
                        description: sci ? `${sci} - ${common}` : common
                    };
                });

            // Never return an empty list for a diseased leaf, or the UI would call it healthy.
            if (results.length === 0) {
                results = [{ score: confidence, name: issueSummary, description: issueSummary }];
            }
        }

        return json(200, {
            results,
            assessment: { isHealthy, severity, severityPercent, issueSummary }
        });
    } catch (error) {
        console.error("Disease identification error:", error);
        return json(500, { error: "Disease analysis failed. Please try again." });
    }
};