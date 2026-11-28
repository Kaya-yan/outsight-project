import { createServerClient } from "@supabase/ssr";
import { NextResponse } from "next/server";
import { cookies } from "next/headers";

/**
 * 登录失败自动注册开关（默认开启，保持既有团队使用方式）。
 * 生产环境如需关闭，在 Vercel 环境变量设 ALLOW_AUTO_REGISTER=false。
 */
const AUTO_REGISTER = process.env.ALLOW_AUTO_REGISTER !== "false";

// 简易内存限流：单实例每 IP+邮箱 10 分钟内最多 8 次失败尝试。
// serverless 下为每实例独立计数，虽非全局精确限流，但可显著抬高暴力尝试成本。
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX = 8;
const failedAttempts = new Map<string, { count: number; firstAt: number }>();

function isRateLimited(key: string): boolean {
  const now = Date.now();
  // 防内存无界增长：超过 500 条时先清掉过期项
  if (failedAttempts.size > 500) {
    for (const [k, v] of failedAttempts) {
      if (now - v.firstAt > RATE_LIMIT_WINDOW_MS) failedAttempts.delete(k);
    }
  }
  const entry = failedAttempts.get(key);
  if (!entry || now - entry.firstAt > RATE_LIMIT_WINDOW_MS) {
    failedAttempts.set(key, { count: 1, firstAt: now });
    return false;
  }
  entry.count += 1;
  return entry.count > RATE_LIMIT_MAX;
}

// 凭据错误统一文案，避免区分"账号不存在/密码错误"造成账号枚举
const GENERIC_CRED_ERROR = "邮箱或密码不正确";

export async function POST(request: Request) {
  const { email, password, username } = await request.json();

  if (!email || !password || !username) {
    return NextResponse.json({ error: "邮箱、密码和用户名都是必填的" }, { status: 400 });
  }

  if (username.trim().length < 2) {
    return NextResponse.json({ error: "用户名至少需要两个字符" }, { status: 400 });
  }

  if (password.length < 6) {
    return NextResponse.json({ error: "密码至少需要六位字符" }, { status: 400 });
  }

  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  const rateKey = `${ip}|${String(email).toLowerCase()}`;
  if (isRateLimited(rateKey)) {
    return NextResponse.json({ error: "尝试次数过多，请 10 分钟后再试" }, { status: 429 });
  }

  const cookieStore = await cookies();

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        },
      },
    },
  );

  // 1. Try sign in with password
  const { data: signInData, error: signInError } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (!signInError) {
    return NextResponse.json({
      success: true,
      user: signInData.user,
      message: "登录成功",
    });
  }

  const canAutoRegister = AUTO_REGISTER && (signInError.status === 400 || signInError.message === "Invalid login credentials");
  if (!canAutoRegister) {
    return NextResponse.json({ error: GENERIC_CRED_ERROR }, { status: 400 });
  }

  // 2. If login fails with credential error, try to auto-register
  const { data: signUpData, error: signUpError } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: { username: username.trim() },
    },
  });

  if (signUpError) {
    if (signUpError.code === "user_already_exists" || signUpError.status === 422) {
      return NextResponse.json({ error: GENERIC_CRED_ERROR }, { status: 400 });
    }
    return NextResponse.json({ error: signUpError.message }, { status: 400 });
  }

  if (signUpData.session) {
    return NextResponse.json({
      success: true,
      user: signUpData.user,
      message: "账号已创建并登录",
    });
  }

  // signUp succeeded but no session — email confirmation likely required
  return NextResponse.json({
    success: true,
    user: signUpData.user,
    message: "账号已创建，请检查邮箱确认链接",
  });
}
