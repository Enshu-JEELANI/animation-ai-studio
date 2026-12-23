
import express from "express";
import helmet from "helmet";
import path from "path";
import { fileURLToPath } from "url";

const app = express();
const PORT = process.env.PORT || 3000;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

app.use(
  helmet({
    contentSecurityPolicy: false
  })
);

app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true }));

// Website frontend
app.use(express.static(path.join(__dirname, "public")));

// Health check
app.get("/api/health", (req, res) => {
  res.json({
    success: true,
    name: "ANIMATION AI STUDIO",
    status: "online",
    message: "AI Studio server is running"
  });
});

// Studio information
app.get("/api/studio", (req, res) => {
  res.json({
    name: "ANIMATION AI STUDIO",
    version: "1.0.0",
    features: [
      "Text to Video",
      "Image to Video",
      "First Frame to Last Frame",
      "AI Anime Generator",
      "Character Reference",
      "Multi Scene Generator",
      "AI Voice",
      "Video Download"
    ]
  });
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
  console.error(err.message);

  res.status(500).json({
    success: false,
    message: "Internal server error"
  });
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(
    `ANIMATION AI STUDIO running on port ${PORT}`
  );
});
