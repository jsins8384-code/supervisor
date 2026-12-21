import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getLiveWsEndpoint, LIVE_MODEL, liveAi } from '@/lib/gemini-live';

const tokenRequestSchema = z.object({
  systemInstruction: z.string().min(1).max(8000).optional(),
  model: z.string().min(1).max(120).optional(),
});

export async function POST(req: NextRequest) {
  if (!process.env.GEMINI_API_KEY) {
    return NextResponse.json(
      {
        error:
          'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets to start a live session.',
      },
      { status: 503 }
    );
  }

  let body: unknown = {};
  try {
    const rawText = await req.text();
    if (rawText.trim()) {
      body = JSON.parse(rawText);
    }
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = tokenRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid request parameters.', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const requestedModel = parsed.data.model?.trim() || LIVE_MODEL;
  const model =
    requestedModel === 'models/gemini-live-1' || requestedModel === 'gemini-4-live' || requestedModel === 'models/gemini-4-live'
      ? requestedModel
      : LIVE_MODEL;

  const now = Date.now();
  const expireTime = new Date(now + 30 * 60 * 1000).toISOString();
  const newSessionExpireTime = new Date(now + 2 * 60 * 1000).toISOString();

  try {
    const token = await liveAi.authTokens.create({
      config: {
        uses: 1,
        expireTime,
        newSessionExpireTime,
      },
    });

    if (!token?.name) {
      return NextResponse.json(
        { error: 'The Live API did not return an ephemeral session token.' },
        { status: 502 }
      );
    }

    return NextResponse.json({
      token: token.name,
      model,
      wsUrl: getLiveWsEndpoint(),
      expiresAt: expireTime,
    });
  } catch (error) {
    console.error('Failed to mint ephemeral Gemini Live token:', error);
    const message =
      error instanceof Error ? error.message : 'Unable to create ephemeral Live session token.';
    const status = /API_KEY_INVALID|400/i.test(message)
      ? 400
      : /PERMISSION_DENIED|403/i.test(message)
        ? 403
        : /RESOURCE_EXHAUSTED|429/i.test(message)
          ? 429
          : 502;
    return NextResponse.json({ error: message }, { status });
  }
}
