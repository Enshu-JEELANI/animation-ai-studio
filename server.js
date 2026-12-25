import express from "express";
import helmet from "helmet";
import multer from "multer";
import path from "path";
import { fileURLToPath } from "url";

const app = express();
const PORT = process.env.PORT || 3000;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const AGNES_API_KEY = process.env.AGNES_API_KEY;
const AGNES_BASE_URL = "https://apihub.agnes-ai.com";

const MODEL = "agnes-video-2.5-flash";

app.use(
  helmet({
    contentSecurityPolicy: false
  })
);

app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, "public")));

const storage = multer.memoryStorage();

const upload = multer({
  storage,
  limits: {
    fileSize: 10 * 1024 * 1024,
    files: 3
  },
  fileFilter: (req, file, cb) => {
    if (!file.mimetype || !file.mimetype.startsWith("image/")) {
      return cb(new Error("Only image files are allowed."));
    }
    cb(null, true);
  }
});

function toDataURI(file) {
  return `data:${file.mimetype};base64,${file.buffer.toString("base64")}`;
}

// Health check
app.get("/api/health", (req, res) => {
  res.json({
    success: true,
    name: "ANIMATION AI STUDIO",
    status: "online"
  });
});

// Studio information
app.get("/api/studio", (req, res) => {
  res.json({
    name: "ANIMATION AI STUDIO",
    version: "1.0.0",
    model: MODEL,
    features: [
      "Text to Video",
      "Image to Video",
      "First Frame to Last Frame",
      "Anime Scene"
    ]
  });
});

// Start video generation
app.post(
  "/api/videos",
  upload.fields([
    { name: "image", maxCount: 1 },
    { name: "firstFrame", maxCount: 1 },
    { name: "lastFrame", maxCount: 1 }
  ]),
  async (req, res) => {
    try {
      if (!AGNES_API_KEY) {
        return res.status(503).json({
          success: false,
          message: "Agnes API key is not configured on the server."
        });
      }

      const prompt = String(req.body.prompt || "").trim();
      const modeInput = String(req.body.mode || "text").toLowerCase();
      const duration = Number(req.body.duration || 5);
      const aspectRatio = String(req.body.aspectRatio || "16:9");

      if (!prompt) {
        return res.status(400).json({
          success: false,
          message: "Please enter a video prompt."
        });
      }

      if (!Number.isInteger(duration) || duration < 4 || duration > 12) {
        return res.status(400).json({
          success: false,
          message: "Video duration must be between 4 and 12 seconds."
        });
      }

      const allowedRatios = [
        "16:9",
        "9:16",
        "1:1",
        "4:3",
        "3:4",
        "21:9"
      ];

      if (!allowedRatios.includes(aspectRatio)) {
        return res.status(400).json({
          success: false,
          message: "Unsupported aspect ratio."
        });
      }

      const files = req.files || {};
      const image = files.image?.[0];
      const firstFrame = files.firstFrame?.[0];
      const lastFrame = files.lastFrame?.[0];

      let mode = "text";
      const payload = {
        model: MODEL,
        prompt,
        mode: "text",
        seconds: String(duration),
        size: "720P",
        aspect_ratio: aspectRatio,
        n: 1
      };

      if (
        modeInput.includes("first") ||
        modeInput.includes("keyframe") ||
        modeInput === "last-frame"
      ) {
        mode = "keyframe";

        if (!firstFrame && !lastFrame) {
          return res.status(400).json({
            success: false,
            message: "Upload at least one frame."
          });
        }

        if (firstFrame) {
          payload.first_frame = toDataURI(firstFrame);
        }

        if (lastFrame) {
          payload.last_frame = toDataURI(lastFrame);
        }

        // Keyframe mode does not use aspect_ratio.
        delete payload.aspect_ratio;
      } else if (
        modeInput.includes("image") ||
        modeInput === "img2video"
      ) {
        mode = "img2video";

        if (!image) {
          return res.status(400).json({
            success: false,
            message: "Please upload an image."
          });
        }

        payload.first_frame = toDataURI(image);
