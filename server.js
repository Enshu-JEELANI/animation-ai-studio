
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
      }

      payload.mode = mode;

      const response = await fetch(`${AGNES_BASE_URL}/v1/videos`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${AGNES_API_KEY}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(120000)
      });

      const result = await response.json().catch(() => ({}));

      if (!response.ok) {
        console.error("Agnes create request failed:", response.status);

        return res.status(response.status).json({
          success: false,
          message:
            result.message ||
            result.error?.message ||
            "Agnes could not start video generation.",
          details: result.code || result.error?.code || undefined
        });
      }

      const videoId =
        result.video_id ||
        result.id ||
        result.task_id;

      if (!videoId) {
        console.error("Agnes response did not contain a video ID.");

        return res.status(502).json({
          success: false,
          message: "Agnes did not return a video task ID."
        });
      }

      res.json({
        success: true,
        message: "Video generation started.",
        videoId,
        model: MODEL,
        status: result.status || "processing"
      });
    } catch (error) {
      console.error("Video generation error:", error.message);

      res.status(500).json({
        success: false,
        message: "Unable to start video generation. Please try again."
      });
    }
  }
);

// Check video generation status
app.get("/api/videos/:videoId", async (req, res) => {
  try {
    if (!AGNES_API_KEY) {
      return res.status(503).json({
        success: false,
        message: "Agnes API key is not configured."
      });
    }

    const videoId = String(req.params.videoId || "");

    if (!videoId || videoId.length > 200) {
      return res.status(400).json({
        success: false,
        message: "Invalid video ID."
      });
    }

    const statusURL = new URL(`${AGNES_BASE_URL}/agnesapi`);
    statusURL.searchParams.set("video_id", videoId);
    statusURL.searchParams.set("model_name", MODEL);

    const response = await fetch(statusURL, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${AGNES_API_KEY}`
      },
      signal: AbortSignal.timeout(30000)
    });

    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
      return res.status(response.status).json({
        success: false,
        message:
          result.message ||
          result.error?.message ||
          "Could not check video status."
      });
    }

    res.json({
      success: true,
      status: result.status || "processing",
      videoUrl: result.url || result.video_url || null,
      progress: result.progress ?? null,
      message: result.message || null
    });
  } catch (error) {
    console.error("Video status error:", error.message);

    res.status(500).json({
      success: false,
      message: "Unable to check video status."
    });
  }
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: "Page not found"
  });
});

// Error handler
app.use((err, req, res, next) => {
  console.error("Server error:", err.message);

  if (err instanceof multer.MulterError) {
    return res.status(400).json({
      success: false,
      message:
        err.code === "LIMIT_FILE_SIZE"
          ? "Image size must be 10 MB or less."
          : "File upload error."
    });
  }

  if (err.message === "Only image files are allowed.") {
    return res.status(400).json({
      success: false,
      message: err.message
    });
  }

  res.status(500).json({
    success: false,
    message: "Internal server error."
  });
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`ANIMATION AI STUDIO running on port ${PORT}`);
});
