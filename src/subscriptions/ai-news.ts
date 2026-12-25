import type { Lists } from "./catalog"
import { parseFeed } from "./sources"

export const aiTitle =
  /人工智能|大模型|多模态|智能体|机器学习|深度学习|神经网络|具身智能|生成式|算力|推理模型|文生图|文生视频|智谱|通义千问|豆包|百川智能|月之暗面|(?<![a-z])ai(?![a-z])|OpenAI|GPT|Codex|Claude|Anthropic|Gemini|DeepSeek|Qwen|MiniMax|Kimi|Llama|Agent|\bLLMs?\b|Transformer|Hugging Face/i

export const aiFeeds = [
  { id: "leiphone", name: "雷峰网", url: "https://www.leiphone.com/feed", filter: aiTitle },
  { id: "infoq", name: "InfoQ 中文站", url: "https://www.infoq.cn/feed", filter: aiTitle },
  { id: "deepmind", name: "Google DeepMind", url: "https://deepmind.google/blog/rss.xml" },
  { id: "huggingface", name: "Hugging Face", url: "https://huggingface.co/blog/feed.xml" },
  { id: "googleAI", name: "Google AI", url: "https://blog.google/innovation-and-ai/technology/ai/rss/" },
]

export async function readAiNews(read: (url: string) => Promise<string>) {
  const lists: Lists = {}
  const results = await Promise.allSettled(
    aiFeeds.map(async (feed) => {
      const articles = parseFeed(await read(feed.url), feed.url, feed.filter)
      if (!articles.length && !feed.filter) throw Error("Empty feed")
      lists[feed.id] = articles.map(({ url, title, date }) => ({ id: url, name: title, version: url, url, date }))
    }),
  )
  return { lists, failed: aiFeeds.filter((_, i) => results[i].status === "rejected").map((feed) => feed.name) }
}
