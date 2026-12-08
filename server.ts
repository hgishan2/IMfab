import 'dotenv/config';
import http from 'http';
import express, { Request, Response } from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const ALLOWED_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
]);

interface DxfSummaryPayload {
  layers: string[];
  textAnnotations: string[];
  entityCounts: Record<string, number>;
  lineSegmentsSample: { layer: string; lengthMm: number; dx: number; dy: number }[];
  boundingBox?: { width: number; height: number };
}

interface AnalyzeRequestBody {
  sourceType?: 'pdf-page' | 'image' | 'dxf';
  fileName?: string;
  pageNumber?: number;
  imageBase64?: string;
  imageMimeType?: string;
  dxfSummary?: DxfSummaryPayload;
  maxDuctLengthMm?: number;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please add your Gemini API key in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function createServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    const apiKey = process.env.GEMINI_API_KEY;
    const aiConfigured = Boolean(apiKey && apiKey !== 'MY_GEMINI_API_KEY');
    res.json({ ok: true, aiAvailable: aiConfigured });
  });

  app.post('/api/takeoff/analyze', async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as AnalyzeRequestBody;
      const sourceType = body.sourceType;

      if (sourceType !== 'pdf-page' && sourceType !== 'image' && sourceType !== 'dxf') {
        res.status(400).json({ error: 'Invalid sourceType. Expected pdf-page, image, or dxf.' });
        return;
      }

      const fileName = String(body.fileName ?? 'drawing').slice(0, 180);
      const maxLen = Math.max(300, Math.min(5000, Number(body.maxDuctLengthMm) || 1200));

      const parts: Array<
        | { inlineData: { mimeType: string; data: string } }
        | { text: string }
      > = [];

      if (body.imageBase64 && body.imageMimeType) {
        if (!ALLOWED_MIMES.has(body.imageMimeType)) {
          res.status(400).json({ error: 'Unsupported media MIME type.' });
          return;
        }
        if (body.imageBase64.length > 22_000_000) {
          res.status(413).json({ error: 'Uploaded drawing payload exceeds size limit.' });
          return;
        }
        parts.push({
          inlineData: {
            mimeType: body.imageMimeType,
            data: body.imageBase64,
          },
        });
      }

      let dxfContext = '';
      if (sourceType === 'dxf' && body.dxfSummary) {
        const d = body.dxfSummary;
        const layersList = (d.layers ?? []).slice(0, 40).join(', ');
        const textsList = (d.textAnnotations ?? []).slice(0, 200).join('\n');
        const segsList = (d.lineSegmentsSample ?? [])
          .slice(0, 120)
          .map(
            (s) =>
              `[${s.layer}] len=${Math.round(s.lengthMm)} (dx=${Math.round(s.dx)}, dy=${Math.round(s.dy)})`
          )
          .join('; ');
        dxfContext = [
          `PARSED DXF CAD DATA:`,
          `Layers: ${layersList || 'Default'}`,
          `Entity counts: ${JSON.stringify(d.entityCounts ?? {})}`,
          d.boundingBox
            ? `Drawing Extents: ${Math.round(d.boundingBox.width)} x ${Math.round(d.boundingBox.height)} units`
            : '',
          `TEXT / MTEXT ANNOTATIONS:\n${textsList || '(none)'}`,
          `SAMPLE LINE / POLYLINE SEGMENTS:\n${segsList || '(none)'}`,
        ]
          .filter(Boolean)
          .join('\n\n');
      }

      if (parts.length === 0 && !dxfContext) {
        res.status(400).json({ error: 'No drawing image, PDF page, or DXF entity data provided.' });
        return;
      }

      const prompt = [
        `Analyze this HVAC mechanical ductwork drawing (${fileName}${body.pageNumber ? `, page ${body.pageNumber}` : ''}) for sheet-metal fabrication takeoff.`,
        dxfContext,
        `Instructions:`,
        `1. Identify every rectangular and round/spiral ductwork run and fitting visible in the drawing, schedule tables, or DXF annotations (e.g., 600x400, Ø315, lengths in mm, radius/square elbows, square-to-round transitions, concentric/eccentric reducers, offsets, branch shoes/tees/saddles, and end caps).`,
        `2. Convert any imperial dimensions (inches/feet) to millimeters (1 inch = 25.4 mm, rounded to nearest 5 or 10 mm) if the drawing uses imperial units, or preserve metric mm directly.`,
        `3. Report the FULL measured or annotated run length for each Straight Duct or Round Straight run (do NOT pre-split straight runs; the application applies the ${maxLen} mm Max Duct Length rule downstream).`,
        `4. For rectangular transitions/reducers, populate width1 x depth1 (larger inlet) and width2 x depth2 (smaller outlet). For round fittings, set width1 = depth1 = inlet diameter Ø1, and width2 = depth2 = outlet/branch diameter Ø2. For Square-to-Round, set width1 x depth1 (rectangular end) and width2 = depth2 = round diameter Ø2.`,
        `5. Use only these exact fittingType values: "Straight Duct", "Radius Elbow", "Square Elbow", "Square-to-Round", "Concentric Reducer", "Eccentric Reducer", "Offset", "Branch / Shoe", "End Cap", "Round Straight", "Round Elbow", "Round Reducer", "Round Tee / Lateral", "Round Saddle Tap", "Round End Cap".`,
        `6. If a dimension or length is not explicitly labeled on an elbow or transition, provide a realistic HVAC engineering estimate (e.g. throat radius 150-300 mm for elbows, 450-600 mm length for reducers, 1200 mm for unannotated straight segments) and note it in the item's notes field.`,
      ]
        .filter(Boolean)
        .join('\n\n');

      parts.push({ text: prompt });

      const ai = getGeminiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: { parts },
        config: {
          systemInstruction:
            'You are an expert HVAC sheet metal estimator and CAM takeoff engineer. Always return accurate, structured JSON matching the requested schema. Extract real callouts from the provided drawing or DXF entities without inventing unrelated items.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: {
                type: Type.STRING,
                description: 'Concise 1-2 sentence overview of the drawing and HVAC systems found.',
              },
              scaleNote: {
                type: Type.STRING,
                description: 'Detected drawing scale, unit system (mm or inches), or sheet title.',
              },
              items: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    tagSystem: {
                      type: Type.STRING,
                      description: 'System tag such as SA-01, RA-01, EA-02, OA-01.',
                    },
                    fittingType: {
                      type: Type.STRING,
                      description:
                        'One of: Straight Duct, Radius Elbow, Square Elbow, Square-to-Round, Concentric Reducer, Eccentric Reducer, Offset, Branch / Shoe, End Cap, Round Straight, Round Elbow, Round Reducer, Round Tee / Lateral, Round Saddle Tap, Round End Cap.',
                    },
                    width1: { type: Type.INTEGER, description: 'Primary width or round diameter Ø1 in mm.' },
                    depth1: { type: Type.INTEGER, description: 'Primary depth or round diameter Ø1 in mm.' },
                    width2: { type: Type.INTEGER, description: 'Secondary width or round diameter Ø2 in mm.' },
                    depth2: { type: Type.INTEGER, description: 'Secondary depth or round diameter Ø2 in mm.' },
                    lengthOrRadius: {
                      type: Type.INTEGER,
                      description: 'Full run length in mm for ducts/reducers/offsets, or radius in mm for elbows.',
                    },
                    angle: {
                      type: Type.INTEGER,
                      description: 'Angle in degrees (e.g. 45/90 for elbows, 15-60 for offsets/laterals, 0 otherwise).',
                    },
                    quantity: { type: Type.INTEGER, description: 'Count of identical runs or fittings (>= 1).' },
                    confidence: {
                      type: Type.STRING,
                      description: 'High, Medium, or Low.',
                    },
                    notes: {
                      type: Type.STRING,
                      description: 'Source callout text or estimation note.',
                    },
                  },
                  required: [
                    'tagSystem',
                    'fittingType',
                    'width1',
                    'depth1',
                    'width2',
                    'depth2',
                    'lengthOrRadius',
                    'angle',
                    'quantity',
                  ],
                },
              },
            },
            required: ['summary', 'items'],
          },
        },
      });

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        res.status(502).json({ error: 'Gemini API returned an empty response.' });
        return;
      }

      const parsed = JSON.parse(rawText);
      res.json(parsed);
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Unexpected server error during drawing analysis.';
      console.error('[/api/takeoff/analyze] Error:', message);
      res.status(500).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`IMfab server listening on http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start IMfab server:', err);
  process.exit(1);
});
