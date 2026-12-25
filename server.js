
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

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, "public")));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024,
    files: 3
  },
  fileFilter(req, file, cb) {
    if (!file.mimetype?.startsWith("image/")) {
      return cb(new Error("Only image files are allowed."));
    }
    cb(null, true);
  }
});

function toDataURI(file) {
  return `data:${file.mimetype};base64,${file.buffer.toString("base64")}`;
}

async function readResponse(response) {
  const text = await response.text();

  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return { raw: text };
  }
}

function getErrorMessage(data, fallback) {
  return (
    data?.error?.message ||
    data?.message ||
    data?.detail ||
    data?.raw ||
    fallback
  );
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
      "Anime Scene",
      "Video Download"
    ]
  });
});

// Create video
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
          message: "Agnes API key is not configured."
        });
      }

      const prompt = String(req.body.prompt || "").trim();
      const modeInput = String(req.body.mode || "text").toLowerCase();
      const duration = Number(req.body.duration || 5);
      const aspectRatio = String(req.body.aspectRatio || "16:9");

      if (!prompt) {
        return res.status(400).json({
          success: false,
          message: "Please enter a prompt."
        });
      }

      if (!Number.isInteger(duration) || duration < 4 || duration > 12) {
        return res.status(400).json({
          success: false,
          message: "Duration must be between 4 and 12 seconds."
        });
      }

      const allowedRatios = [
        "16:9", "9:16", "1:1", "4:3", "3:4", "21:9"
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

      const payload = {
        model: MODEL,
        prompt,
        mode: "text",
        seconds: String(duration),
        size: "720P",
        aspect_ratio: aspectRatio,
        n: 1
      };

      // First frame to last frame
      if (
        modeInput.includes("first") ||
        modeInput.includes("keyframe") ||
        modeInput === "last-frame"
      ) {
        if (!firstFrame && !lastFrame) {
          return res.status(400).json({
            success: false,
            message: "Upload at least one frame."
          });
        }

        payload.mode = "keyframe";

        if (firstFrame) {
          payload.first_frame = toDataURI(firstFrame);
        }

        if (lastFrame) {
          payload.last_frame = toDataURI(lastFrame);
        }

      // Image to video
      } else if (
        modeInput.includes("image") ||
        modeInput === "img2video"
      ) {
        if (!image) {
          return res.status(400).json({
            success: false,
            message: "Please upload an image."
          });
        }

        payload.mode = "img2video";
        payload.first_frame = toDataURI(image);
      }

      const response = await fetch(
        `${AGNES_BASE_URL}/v1/videos`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${AGNES_API_KEY}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(120000)
        }
      );

      const data = await readResponse(response);

      if (!response.ok) {
        console.error("Agnes create error:", response.status, data);

        return res.status(502).json({
          success: false,
          message: getErrorMessage(data, "Agnes video request failed."),
          providerStatus: response.status
        });
      }

      const videoId =
        data.video_id ||
        data.id ||
        data.task_id ||
        data.data?.video_id;

      if (!videoId) {
        console.error("Agnes response missing video ID:", data);

        return res.status(502).json({
          success: false,
          message: "Agnes did not return a video ID."
        });
      }

      res.json({
        success: true,
        videoId: String(videoId),
        status: data.status || "queued",
        message: "Video generation started."
      });

    } catch (error) {
      console.error("Create video error:", error.message);

      res.status(500).json({
        success: false,
        message: error.name === "TimeoutError"
          ? "Agnes request timed out. Please try again."
          : "Video generation request failed."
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

    if (!videoId || videoId.length > 300) {
      return res.status(400).json({
        success: false,
        message: "Invalid video ID."
      });
    }

    const url = new URL(`${AGNES_BASE_URL}/agnesapi`);
    url.searchParams.set("video_id", videoId);
    url.searchParams.set("model_name", MODEL);

    const response = await fetch(url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${AGNES_API_KEY}`
      },
      signal: AbortSignal.timeout(60000)
    });

    const data = await readResponse(response);

    if (!response.ok) {
      console.error("Agnes polling error:", response.status, data);

      return res.status(502).json({
        success: false,
        message: getErrorMessage(data, "Could not check video status."),
        providerStatus: response.status
      });
    }

    const status = String(data.status || "processing").toLowerCase();
    const videoUrl = data.url || data.video_url || null;

    res.json({
      success: true,
      videoId,
      status,
      progress: data.progress ?? null,
      videoUrl,
      message: data.message || status
    });

  } catch (error) {
    console.error("Video status error:", error.message);

    res.status(500).json({
      success: false,
      message: "Could not check video status."
    });
  }
});

// Multer and server errors
app.use((err, req, res, next) => {
  console.error("Server error:", err.message);

  if (err instanceof multer.MulterError) {
    return res.status(400).json({
      success: false,
      message: err.message
    });
  }

  res.status(400).json({
    success: false,
    message: err.message || "Request failed."
  });
});

// 404
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: "Page not found."
  });
});

// Start server
app.listen(PORT, "0.0.0.0", () => {
  console.log(`ANIMATION AI STUDIO running on port ${PORT}`);
});
