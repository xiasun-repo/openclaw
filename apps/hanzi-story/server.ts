import Anthropic from "@anthropic-ai/sdk";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 3838);

const client = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

const HTML = readFileSync(join(__dirname, "index.html"), "utf-8");

interface StoryRequest {
  characters: string;
}

interface StoryResponse {
  story: string;
  pinyin: string;
  english: string;
  breakdown: Array<{ char: string; pinyin: string; meaning: string }>;
}

async function generateStory(characters: string): Promise<StoryResponse> {
  const stream = client.messages.stream({
    model: "claude-opus-4-6",
    max_tokens: 2048,
    thinking: { type: "adaptive" },
    system: `你是一位儿童汉语老师，专门帮助5-10岁正在学习汉字的小朋友。
当小朋友给你几个汉字时，你要：
1. 用这些汉字编一个简短有趣的故事（3-5句话）
2. 给出拼音标注
3. 提供英文翻译
4. 对每个输入的汉字做简单解释

故事要简单、有趣、温馨，适合小朋友阅读。`,
    messages: [
      {
        role: "user",
        content: `请用这些汉字编一个小故事：${characters}

请用以下JSON格式回复（只返回JSON，不要其他内容）：
{
  "story": "中文故事",
  "pinyin": "故事的拼音（每个词用空格分开）",
  "english": "English translation of the story",
  "breakdown": [
    {"char": "汉字", "pinyin": "hàn zì", "meaning": "Chinese character"}
  ]
}`,
      },
    ],
  });

  const response = await stream.finalMessage();

  // Extract text from response (skip thinking blocks)
  const textBlock = response.content.find((b) => b.type === "text");
  if (!textBlock || textBlock.type !== "text") {
    throw new Error("No text in response");
  }

  // Strip markdown code fences if present
  const raw = textBlock.text
    .replace(/^```(?:json)?\s*/m, "")
    .replace(/\s*```\s*$/m, "")
    .trim();

  return JSON.parse(raw) as StoryResponse;
}

const server = Bun.serve({
  port: PORT,
  async fetch(req) {
    const url = new URL(req.url);

    // Serve frontend
    if (req.method === "GET" && url.pathname === "/") {
      return new Response(HTML, {
        headers: { "Content-Type": "text/html; charset=utf-8" },
      });
    }

    // Story generation endpoint
    if (req.method === "POST" && url.pathname === "/api/story") {
      try {
        const body = (await req.json()) as StoryRequest;
        const { characters } = body;

        if (!characters || characters.trim().length === 0) {
          return Response.json(
            { error: "请输入汉字 / Please enter characters" },
            { status: 400 },
          );
        }

        // Keep only actual CJK characters
        const hanzi = characters.replace(/[^\u4e00-\u9fff]/g, "").slice(0, 8);
        if (hanzi.length === 0) {
          return Response.json(
            { error: "请输入汉字 / Please enter Chinese characters" },
            { status: 400 },
          );
        }

        const result = await generateStory(hanzi);
        return Response.json(result);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error("Story generation error:", message);
        return Response.json({ error: message }, { status: 500 });
      }
    }

    return new Response("Not found", { status: 404 });
  },
});

console.log(`🐉 汉字故事生成器 / Hanzi Story Generator`);
console.log(`✨ Running at http://localhost:${server.port}`);
