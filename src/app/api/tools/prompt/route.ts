import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { callLLMStream } from "@/lib/ai/llm-client";

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "未登录" }, { status: 401 });

  const { systemPrompt, userInput } = await request.json();
  if (!systemPrompt || !userInput) {
    return NextResponse.json({ error: "请提供 Prompt 和输入文本" }, { status: 400 });
  }

  const result = await callLLMStream(systemPrompt, userInput, {
    maxTokens: 512,
    timeoutMs: 30000,
  });

  if (!result.text) {
    return NextResponse.json({ error: `AI 请求失败: ${result.error ?? "无返回"}` }, { status: 500 });
  }

  return NextResponse.json({ success: true, result: result.text });
}
