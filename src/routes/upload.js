// Add inside your routes (e.g., in src/routes/user.ts or a new file)
import { generateSignature } from "../lib/cloudinary.js";
import { Router } from "express";
const router = Router();
router.get("/upload-signature", (req, res) => {
    const { timestamp, signature } = generateSignature();
    res.json({
        signature,
        timestamp,
        cloudName: process.env.CLOUDINARY_CLOUD_NAME,
        apiKey: process.env.CLOUDINARY_API_KEY,
    });
});
export default router;
//# sourceMappingURL=upload.js.map