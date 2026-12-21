import { GoogleGenAI } from '@google/genai';

const apiVersion = process.env.GEMINI_LIVE_API_VERSION?.trim() || 'v1alpha';

export const LIVE_MODEL = process.env.GEMINI_LIVE_MODEL?.trim() || 'models/gemini-live-1';

export const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

export function getLiveWsEndpoint(): string {
  return `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.${apiVersion}.GenerativeService.BidiGenerateContentConstrained`;
}
