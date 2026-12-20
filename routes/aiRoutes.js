const express = require("express");
const { GoogleGenAI } = require("@google/genai");

const router = express.Router();

const gemini = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
});

router.post("/chat", async (req, res) => {
  //expecting message from user (prompt)
  const { message } = req.body ?? {};

  // 1st  validation for non empty message
  if (!Array.isArray(message) || message.length === 0) {
    return res.status(400).json({ error: "message must be a non-empty array" });
  }

  // extracting any system message
  const systemInstruction = message
    .filter((item) => item.role === "system")
    .map((item) => item.content)
    .join("\n");

  //extracting user message
  const contents = message2
    .filter((item) => ["user", "assistant"].includes(item.role))
    .map((item) => ({
      role: item.role === "assistant" ? "model" : "user",
      parts: [{ text: item.content }],
    }));

  if (contents.length === 0) {
    return res.status(400).json({
      error: "Include at least one user or assistant message",
    });
  }

  let clientDisconnected = false;
  res.on("close", () => {
    clientDisconnected = !res.writableEnded;
  });

  /* 
  Content-Type: text/event-stream tells the client
  "this response is a stream, don't wait for it to finish
  */
  res.set({
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });

  res.flushHeaders();

  try {
    //generateContentStream makes Gemini send its answer in small chunks as it generates them.
    const stream = await gemini.models.generateContentStream({
      model: "gemini-3.5-flash-lite",
      contents,
      ...(systemInstruction ? { config: { systemInstruction } } : {}),
    });

    for await (const chunk of stream) {
      if (clientDisconnected) break;

      if (chunk.text) {
        res.write(`data: ${JSON.stringify({ delta: chunk.text })}\n\n`);
      }
    }

    if (!clientDisconnected) {
      res.write("data: [DONE]\n\n");
      res.end();
    }
  } catch (err) {
    console.error("Gemini chat error:", err.message);

    if (!clientDisconnected) {
      res.write(
        `event: error\ndata: ${JSON.stringify({ error: "Chat stream failed" })}\n\n`,
      );
      res.end();
    }
  }
});

module.exports = router;

// FUTURE ENHANCEMENT
// How a continuous chat actually works with this design:

// The user types a message and hits send.
// The frontend adds it to a message array and POSTs the whole history (that's why your API accepts an array with user / assistant roles).
// The server streams the reply, then closes.
// The frontend appends the assistant's reply to the history.
// The user sends the next message, and the cycle repeats.
