
/* =========================================================
   LEAFCARE — IMAGE FILE VALIDATION
   Checks whether an image can be processed.
   Actual plant identification is handled by Pl@ntNet.
   ========================================================= */

async function validatePlantImage(blob) {

    // Check whether a file was provided
    if (!blob || !(blob instanceof Blob)) {
        return {
            status: "invalid",
            message: "Please select an image first."
        };
    }

    // Only accept formats supported by our backend
    const supportedTypes = ["image/jpeg", "image/png"];

    if (!supportedTypes.includes(blob.type)) {
        return {
            status: "invalid",
            message: "Please upload a JPG or PNG image."
        };
    }

    // Check image size (maximum 10 MB)
    if (blob.size > 10 * 1024 * 1024) {
        return {
            status: "invalid",
            message: "Image is too large. Please choose an image under 10 MB."
        };
    }

    // Check whether the image can actually be opened
    const imageURL = URL.createObjectURL(blob);

    try {
        const image = new Image();

        await new Promise((resolve, reject) => {
            image.onload = resolve;
            image.onerror = () => reject(
                new Error("The image could not be opened.")
            );

            image.src = imageURL;
        });

        // Reject extremely small images
        if (image.naturalWidth < 100 || image.naturalHeight < 100) {
            return {
                status: "invalid",
                message: "Image resolution is too low. Please upload a clearer image."
            };
        }

        // Image is usable. Plant identification happens next.
        return {
            status: "ready",
            width: image.naturalWidth,
            height: image.naturalHeight
        };

    } catch (error) {
        return {
            status: "invalid",
            message: "We couldn't open this image. Please try another one."
        };

    } finally {
        URL.revokeObjectURL(imageURL);
    }
}
